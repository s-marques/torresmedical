import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  NPS_PERIODO_PADRAO_DIAS,
  calcularScoreNps,
  classificarNota,
  lerNotaNps,
  NPS_MENSAGEM_RECEPCAO,
  percentual,
  type ListPesquisasNpsQuery,
  type PesquisaNps,
  type PeriodoNps,
  type ResumoNps,
} from '@torres/shared';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import { BusinessException } from '../../../common/errors/api.exception';
import { paginate, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { agoraNaClinica } from '../campanhas/relogio-clinica';
import { intervaloDoDia, somarDias } from '../confirmacoes/envio-confirmacao.service';
import { MensagensSaidaWhatsappService } from '../whatsapp/mensagens-saida-whatsapp.service';
import { variantesTelefoneWhatsapp } from '../whatsapp/telefone-whatsapp';

const INCLUDE = {
  paciente: { select: { nome: true } },
  profissional: { select: { nome: true } },
} satisfies Prisma.PesquisaNpsInclude;
type PesquisaLinha = Prisma.PesquisaNpsGetPayload<{ include: typeof INCLUDE }>;

type Ordenacao = ListPesquisasNpsQuery['sort'];

/** Usuário do audit_log no que chega pelo provedor (sem request HTTP). */
const USUARIO_SISTEMA = 'system';

export interface MensagemDoPaciente {
  canalId: string;
  telefone: string;
  texto: string;
}

/** Soma as quantidades de cada nota em promotores, neutros e detratores. */
function contarNotas(porNota: ReadonlyArray<readonly [number | null, number]>) {
  const contagem = { promotores: 0, neutros: 0, detratores: 0 };
  const chave = { PROMOTOR: 'promotores', NEUTRO: 'neutros', DETRATOR: 'detratores' } as const;
  for (const [nota, quantidade] of porNota) {
    if (nota !== null) contagem[chave[classificarNota(nota)]] += quantidade;
  }
  return contagem;
}

/** Faixa de notas de cada classificação (9–10, 7–8 e 0–6). */
const NOTAS_DA_CLASSIFICACAO = {
  PROMOTOR: { gte: 9 },
  NEUTRO: { gte: 7, lte: 8 },
  DETRATOR: { lte: 6 },
} as const satisfies Record<string, Prisma.IntNullableFilter>;

export function toPesquisaNps(p: PesquisaLinha): PesquisaNps {
  return {
    id: p.id,
    paciente: p.paciente?.nome ?? null,
    profissional: p.profissional?.nome ?? null,
    status: p.status,
    nota: p.nota,
    classificacao: p.nota === null ? null : classificarNota(p.nota),
    notaRecepcao: p.notaRecepcao,
    comentario: p.comentario,
    enviadaEm: p.enviadaEm.toISOString(),
    respondidaEm: p.respondidaEm?.toISOString() ?? null,
  };
}

function orderByDe(sort: Ordenacao): Prisma.PesquisaNpsOrderByWithRelationInput[] {
  const d = sort.direction;
  const campos: Record<Ordenacao['field'], Prisma.PesquisaNpsOrderByWithRelationInput> = {
    enviadaEm: { enviadaEm: d },
    respondidaEm: { respondidaEm: { sort: d, nulls: 'last' } },
    paciente: { paciente: { nome: d } },
    profissional: { profissional: { nome: d } },
    nota: { nota: { sort: d, nulls: 'last' } },
  };
  return [campos[sort.field], { enviadaEm: 'desc' }, { id: 'asc' }];
}

/**
 * Tela Pesquisa NPS (`/pesquisa-satisfacao`). O período De/Até filtra sempre pela data de envio da
 * pesquisa, nos cartões e na lista: é o mesmo recorte nas duas abas (falha C3 do legado, em que o
 * NPS de um mês abria as respostas de outro).
 */
@Injectable()
export class PesquisaNpsService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly audit: AuditService,
    private readonly whatsapp: MensagensSaidaWhatsappService,
    private readonly escopo: EscopoDadosService,
  ) {}

  /** Período com os padrões: Até = hoje e De = Até menos 30 dias (dias da clínica). */
  periodo(periodo: PeriodoNps): { de: string; ate: string } {
    const ate = periodo.ate ?? agoraNaClinica().dia;
    const de = periodo.de ?? somarDias(ate, -NPS_PERIODO_PADRAO_DIAS);
    if (de > ate) {
      throw new BusinessException(
        'PERIODO_INVALIDO',
        'A data inicial deve ser anterior ou igual à data final',
        { status: 400, details: [{ field: 'de', message: 'Maior que a data final' }] },
      );
    }
    return { de, ate };
  }

  private whereDoPeriodo(periodo: PeriodoNps): Prisma.PesquisaNpsWhereInput {
    const { de, ate } = this.periodo(periodo);
    return {
      enviadaEm: { gte: intervaloDoDia(de).gte, lt: intervaloDoDia(ate).lt },
      // Perfil restrito só vê as pesquisas dos profissionais vinculados (cartões e lista).
      profissionalId: this.escopo.filtroProfissional(),
    };
  }

  // ---------- Aba Dashboard ----------

  async resumo(query: PeriodoNps): Promise<ResumoNps> {
    const { de, ate } = this.periodo(query);
    const where = this.whereDoPeriodo({ de, ate });
    const tx = this.txHost.tx;
    const [enviadas, porNota] = await Promise.all([
      // Falha de envio (sem canal ou telefone) não é pesquisa enviada.
      tx.pesquisaNps.count({ where: { ...where, status: { not: 'FALHA' } } }),
      tx.pesquisaNps.groupBy({
        by: ['nota'],
        where: { ...where, status: 'RESPONDIDA', nota: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const contagem = contarNotas(porNota.map((n) => [n.nota, n._count._all]));
    const avaliacoes = contagem.promotores + contagem.neutros + contagem.detratores;
    return {
      de,
      ate,
      score: calcularScoreNps(contagem),
      enviadas,
      respondidas: avaliacoes,
      taxaResposta: percentual(avaliacoes, enviadas),
      avaliacoes,
      ...contagem,
      percentualPromotores: percentual(contagem.promotores, avaliacoes),
      percentualNeutros: percentual(contagem.neutros, avaliacoes),
      percentualDetratores: percentual(contagem.detratores, avaliacoes),
    };
  }

  // ---------- Aba Respostas ----------

  async list(query: ListPesquisasNpsQuery): Promise<Page<PesquisaNps>> {
    const where: Prisma.PesquisaNpsWhereInput = {
      ...this.whereDoPeriodo(query),
      ...(query.classificacao
        ? { status: 'RESPONDIDA', nota: NOTAS_DA_CLASSIFICACAO[query.classificacao] }
        : {}),
      ...(query.search
        ? {
            OR: [
              { paciente: { nome: { contains: query.search, mode: 'insensitive' } } },
              { profissional: { nome: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const pagina = await paginate(query, {
      findMany: (p) =>
        this.txHost.tx.pesquisaNps.findMany({
          where,
          orderBy: orderByDe(query.sort),
          include: INCLUDE,
          ...p,
        }),
      count: () => this.txHost.tx.pesquisaNps.count({ where }),
    });
    return { ...pagina, data: pagina.data.map(toPesquisaNps) };
  }

  // ---------- Recepção e secretaria (issue #410) ----------

  /** Score da segunda pergunta no período, pela data de envio da pesquisa. */
  async resumoRecepcao(query: PeriodoNps): Promise<{ score: number; avaliacoes: number }> {
    const porNota = await this.txHost.tx.pesquisaNps.groupBy({
      by: ['notaRecepcao'],
      where: { ...this.whereDoPeriodo(query), notaRecepcao: { not: null } },
      _count: { _all: true },
    });
    const contagem = contarNotas(porNota.map((n) => [n.notaRecepcao, n._count._all]));
    const avaliacoes = contagem.promotores + contagem.neutros + contagem.detratores;
    return { score: calcularScoreNps(contagem), avaliacoes };
  }

  // ---------- Resposta do paciente ----------

  /**
   * Nota mandada pelo WhatsApp. Só conta como resposta quando a última mensagem que a clínica
   * mandou ao contato no canal é uma das perguntas da pesquisa: um "2" no meio de outra conversa
   * segue o fluxo normal do atendimento. Sem request HTTP, por isso grava o `audit_log` aqui.
   * Depois da primeira nota, faz a pergunta sobre a recepção e secretaria.
   * Devolve `false` quando a mensagem não respondeu pesquisa nenhuma.
   */
  async responderPeloWhatsapp({ canalId, telefone, texto }: MensagemDoPaciente): Promise<boolean> {
    const nota = lerNotaNps(texto);
    if (nota === null) return false;
    const pergunta = await this.txHost.tx.mensagemWhatsapp.findFirst({
      where: {
        direcao: 'ENVIADA',
        conversa: { canalId, contato: { telefone: { in: variantesTelefoneWhatsapp(telefone) } } },
      },
      orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
      select: { id: true, conversaId: true },
    });
    if (!pergunta) return false;
    const pesquisa = await this.txHost.tx.pesquisaNps.findFirst({
      where: {
        OR: [
          { mensagemWhatsappId: pergunta.id, status: 'ENVIADA' },
          { mensagemRecepcaoId: pergunta.id, notaRecepcao: null },
        ],
      },
    });
    if (!pesquisa) return false;
    if (pesquisa.mensagemRecepcaoId === pergunta.id) {
      return this.gravarNotaRecepcao(pesquisa.id, nota);
    }
    return this.gravarNota(pesquisa.id, nota, pergunta.conversaId);
  }

  private async gravarNota(id: string, nota: number, conversaId: string): Promise<boolean> {
    const tx = this.txHost.tx;
    const respondidaEm = new Date();
    // Só a primeira resposta vale: a condição de status protege contra duas mensagens juntas.
    const { count } = await tx.pesquisaNps.updateMany({
      where: { id, status: 'ENVIADA' },
      data: { status: 'RESPONDIDA', nota, respondidaEm },
    });
    if (count === 0) return false;
    const recepcaoEnviadaEm = await this.perguntarRecepcao(id, conversaId);
    await this.audit.record({
      action: 'UPDATE',
      entity: 'PesquisaNps',
      entityId: id,
      before: { status: 'ENVIADA', nota: null },
      after: { status: 'RESPONDIDA', nota, recepcaoEnviadaEm },
      userId: USUARIO_SISTEMA,
    });
    return true;
  }

  /** Devolve quando perguntou, ou `null` se o contato não recebe mensagens (opt-out). */
  private async perguntarRecepcao(id: string, conversaId: string): Promise<Date | null> {
    const mensagemRecepcaoId = await this.whatsapp.registrarNaConversa(
      conversaId,
      NPS_MENSAGEM_RECEPCAO,
    );
    if (!mensagemRecepcaoId) return null;
    const recepcaoEnviadaEm = new Date();
    await this.txHost.tx.pesquisaNps.update({
      where: { id },
      data: { mensagemRecepcaoId, recepcaoEnviadaEm },
    });
    return recepcaoEnviadaEm;
  }

  private async gravarNotaRecepcao(id: string, notaRecepcao: number): Promise<boolean> {
    const { count } = await this.txHost.tx.pesquisaNps.updateMany({
      where: { id, notaRecepcao: null },
      data: { notaRecepcao, recepcaoRespondidaEm: new Date() },
    });
    if (count === 0) return false;
    await this.audit.record({
      action: 'UPDATE',
      entity: 'PesquisaNps',
      entityId: id,
      before: { notaRecepcao: null },
      after: { notaRecepcao },
      userId: USUARIO_SISTEMA,
    });
    return true;
  }
}
