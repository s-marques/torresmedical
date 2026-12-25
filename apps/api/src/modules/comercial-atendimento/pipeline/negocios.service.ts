import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  mensagemObrigatoria,
  ORIGEM_INDICACAO,
  ORIGEM_PROSPECCAO_ATIVA,
  situacaoProximaAcao,
  type AtividadeNegocio,
  type AtividadeNegocioInput,
  type ColunaQuadro,
  type MarcoEstagio,
  type MoverNegocioInput,
  type Negocio,
  type NegocioInput,
  type NegocioTelaInput,
  type LeadDia,
  type LeadPeriodo,
  type PerderNegocioInput,
  type Quadro,
  type QuadroQuery,
  type RegrasFichaLead,
  type Responsavel,
  type ItemBusca,
} from '@torres/shared';
import { Prisma } from '../../../generated/prisma/client';
import type { EstagioPipeline } from '../../../generated/prisma/client';
import { CancelamentosService } from '../../../common/cancelamentos/cancelamentos.service';
import { AuditService } from '../../../common/audit/audit.service';
import { isUuid } from '../../../common/auth/tokens';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { inicioDoDia } from '../../../common/relatorios/periodo';
import { UsuariosService } from '../../configuracoes-gestao/usuarios/usuarios.service';
import { EspecialidadesService } from '../../gestao-profissionais/especialidades/especialidades.service';
import {
  ProfissionaisService,
  type FichaProfissional,
} from '../../gestao-profissionais/profissionais/profissionais.service';
import { somarDias } from '../confirmacoes/envio-confirmacao.service';
import { OrigensClienteService } from '../origens-cliente/origens-cliente.service';
import { PacientesService } from '../pacientes/pacientes.service';
import { hojeNaClinica } from '../pacotes/pacotes.service';
import { CrmConfigService } from './crm-config.service';

export const NAO_EXCLUIDOS = { deletedAt: null } as const;
const MINUTO_MS = 60_000;

/** Follow-up da prospecção ativa: no dia seguinte à visita (issue #406). */
export const HORA_FOLLOW_UP_VISITA = '09:00';
export const TITULO_FOLLOW_UP_VISITA = 'Follow-up da visita';

export const INCLUDE = {
  estagio: { select: { nome: true } },
  origemCliente: { select: { nome: true } },
  motivoPerda: { select: { nome: true } },
  atividades: {
    where: { status: 'PENDENTE', deletedAt: null },
    orderBy: [{ dataHora: 'asc' }, { id: 'asc' }],
    // A segunda só indica se a primeira é a última pendente (exigeProximaAcao).
    take: 2,
  },
} satisfies Prisma.NegocioInclude;
export type NegocioCompleto = Prisma.NegocioGetPayload<{ include: typeof INCLUDE }>;
type AtividadeRow = Prisma.AtividadeNegocioGetPayload<object>;

/** Coluna do negócio onde fica a data de cada marco do dashboard. */
const COLUNA_MARCO = {
  PRIMEIRO_CONTATO: 'marcoPrimeiroContatoEm',
  VISITA: 'marcoVisitaEm',
  PROPOSTA: 'marcoPropostaEm',
  CONTRATO: 'marcoContratoEm',
} as const satisfies Record<MarcoEstagio, keyof Prisma.NegocioUncheckedCreateInput>;

/** Nomes resolvidos fora do model (contatos e responsáveis são de outros módulos, sem FK). */
export interface Nomes {
  pacientes: ReadonlyMap<string, string>;
  profissionais: ReadonlyMap<string, string>;
  usuarios: ReadonlyMap<string, string>;
  /** Cadastro dos profissionais que são contato (ficha do lead). */
  fichas?: ReadonlyMap<string, FichaProfissional>;
  /** Especialidades gravadas na ficha do lead. */
  especialidades?: ReadonlyMap<string, string>;
}

/** Instante da atividade a partir do dia e da hora ("HH:MM") no fuso da clínica. */
export function instanteDaAtividade(data: string, hora: string): Date {
  const [h = 0, m = 0] = hora.split(':').map(Number);
  return new Date(inicioDoDia(data).getTime() + (h * 60 + m) * MINUTO_MS);
}

const deData = (valor: Date | null): string | null => valor?.toISOString().slice(0, 10) ?? null;
const paraData = (valor: string | null): Date | null =>
  valor ? new Date(`${valor}T00:00:00Z`) : null;

/** Atividade no contrato da API; o nome do responsável vem do mapa de usuários. */
export function toAtividadeNegocio(
  a: AtividadeRow,
  usuarios: ReadonlyMap<string, string>,
  exigeProximaAcao: boolean,
): AtividadeNegocio {
  return {
    id: a.id,
    negocioId: a.negocioId,
    tipo: a.tipo,
    titulo: a.titulo,
    descricao: a.descricao,
    dataHora: a.dataHora.toISOString(),
    responsavelId: a.responsavelId,
    responsavel: a.responsavelId ? (usuarios.get(a.responsavelId) ?? null) : null,
    status: a.status,
    exigeProximaAcao,
  };
}

function marcosDe(n: NegocioCompleto): Negocio['marcos'] {
  const marcos: Negocio['marcos'] = {};
  for (const [marco, coluna] of Object.entries(COLUNA_MARCO) as [MarcoEstagio, keyof typeof n][]) {
    const valor = n[coluna];
    if (valor instanceof Date) marcos[marco] = valor.toISOString();
  }
  return marcos;
}

/** Especialidade e telefone de contato profissional vêm do cadastro dele, não do negócio. */
function fichaDe(n: NegocioCompleto, nomes: Nomes) {
  const profissional =
    n.contatoTipo === 'PROFISSIONAL' && n.contatoId ? nomes.fichas?.get(n.contatoId) : undefined;
  const propria = {
    especialidadeId: n.especialidadeId,
    especialidade: n.especialidadeId
      ? (nomes.especialidades?.get(n.especialidadeId) ?? null)
      : null,
    telefone: n.telefone,
  };
  return {
    leadNome: n.leadNome,
    ...(profissional ?? propria),
    cidade: n.cidade,
    instagram: n.instagram,
    ondeAtende: n.ondeAtende,
    necessidade: n.necessidade,
    frequencia: n.frequencia,
    dias: (n.dias ?? []) as LeadDia[],
    periodos: (n.periodos ?? []) as LeadPeriodo[],
    objecao: n.objecao,
    interesse: n.interesse,
    dataVisita: n.marcoVisitaEm ? hojeNaClinica(n.marcoVisitaEm) : null,
  };
}

export function toNegocio(n: NegocioCompleto, nomes: Nomes, agora = new Date()): Negocio {
  const aberto = n.status === 'ABERTO';
  const proxima = n.atividades[0]
    ? toAtividadeNegocio(n.atividades[0], nomes.usuarios, aberto && n.atividades.length === 1)
    : null;
  let contato: string | null = null;
  if (n.contatoId && n.contatoTipo === 'PACIENTE')
    contato = nomes.pacientes.get(n.contatoId) ?? null;
  if (n.contatoId && n.contatoTipo === 'PROFISSIONAL') {
    contato = nomes.profissionais.get(n.contatoId) ?? null;
  }
  return {
    id: n.id,
    pipelineId: n.pipelineId,
    estagioId: n.estagioId,
    titulo: n.titulo,
    estagio: n.estagio.nome,
    valor: n.valor?.toString() ?? null,
    contatoTipo: n.contatoTipo,
    contatoId: n.contatoId,
    contato,
    responsavelId: n.responsavelId,
    responsavel: n.responsavelId ? (nomes.usuarios.get(n.responsavelId) ?? null) : null,
    previsaoFechamento: deData(n.previsaoFechamento),
    origemClienteId: n.origemClienteId,
    origem: n.origemCliente?.nome ?? null,
    indicadoPor: n.indicadoPor,
    ...fichaDe(n, nomes),
    status: n.status,
    motivoPerdaId: n.motivoPerdaId,
    motivoPerda: n.motivoPerda?.nome ?? null,
    observacoes: n.observacoes,
    fechadoEm: n.fechadoEm?.toISOString() ?? null,
    marcos: marcosDe(n),
    proximaAtividade: proxima,
    situacaoAcao: aberto ? situacaoProximaAcao(proxima, agora) : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export const somar = (valores: readonly (Prisma.Decimal | null)[]): string =>
  valores
    .reduce<Prisma.Decimal>((total, v) => (v ? total.plus(v) : total), new Prisma.Decimal(0))
    .toFixed(2);

/** Campos da ficha enviados. Com contato profissional, especialidade e telefone são do cadastro. */
function dadosFicha(input: Omit<NegocioInput, 'estagioId'>) {
  const doCadastro = input.contatoTipo === 'PROFISSIONAL' && Boolean(input.contatoId);
  const campos = {
    leadNome: input.leadNome,
    especialidadeId: doCadastro ? undefined : input.especialidadeId,
    telefone: doCadastro ? undefined : input.telefone,
    cidade: input.cidade,
    instagram: input.instagram,
    ondeAtende: input.ondeAtende,
    necessidade: input.necessidade,
    frequencia: input.frequencia,
    dias: input.dias,
    periodos: input.periodos,
    objecao: input.objecao,
    interesse: input.interesse,
  };
  return Object.fromEntries(
    Object.entries(campos).filter(([, valor]) => valor !== undefined),
  ) as Partial<typeof campos>;
}

/** Negócios do CRM: quadro do Pipeline (`/crm`), Novo Negócio, mover, ganho/perdido e follow-up. */
@Injectable()
export class NegociosService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly config: CrmConfigService,
    private readonly pacientes: PacientesService,
    private readonly profissionais: ProfissionaisService,
    private readonly usuarios: UsuariosService,
    private readonly origens: OrigensClienteService,
    private readonly cancelamentos: CancelamentosService,
    private readonly especialidades: EspecialidadesService,
    private readonly audit: AuditService,
  ) {}

  /** Colunas do pipeline com os negócios abertos (filtrados pela busca) e o resumo por status. */
  async quadro(query: QuadroQuery): Promise<Quadro> {
    const pipeline = await this.config.findPipeline(query.pipelineId);
    const busca = await this.whereBusca(query.search);
    const abertos = await this.txHost.tx.negocio.findMany({
      where: { pipelineId: pipeline.id, status: 'ABERTO', ...NAO_EXCLUIDOS, ...busca },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: INCLUDE,
    });
    const nomes = await this.nomes(abertos);
    const agora = new Date();

    const colunas = pipeline.estagios.map((e): ColunaQuadro => {
      const daColuna = abertos.filter((n) => n.estagioId === e.id);
      return {
        estagioId: e.id,
        nome: e.nome,
        cor: e.cor,
        quantidade: daColuna.length,
        total: somar(daColuna.map((n) => n.valor)),
        negocios: daColuna.map((n) => toNegocio(n, nomes, agora)),
      };
    });

    const grupos = await this.txHost.tx.negocio.groupBy({
      by: ['status'],
      where: { pipelineId: pipeline.id, ...NAO_EXCLUIDOS },
      _count: { _all: true },
      _sum: { valor: true },
    });
    const resumoDe = (status: 'ABERTO' | 'GANHO' | 'PERDIDO') => {
      const grupo = grupos.find((g) => g.status === status);
      return {
        quantidade: grupo?._count._all ?? 0,
        total: (grupo?._sum.valor ?? new Prisma.Decimal(0)).toFixed(2),
      };
    };

    return {
      pipelineId: pipeline.id,
      colunas,
      resumo: {
        abertos: resumoDe('ABERTO'),
        ganhos: resumoDe('GANHO'),
        perdidos: resumoDe('PERDIDO'),
      },
    };
  }

  async findById(id: string): Promise<Negocio> {
    return this.toDto(await this.buscar(id));
  }

  /**
   * Modal "Novo Negócio": o pipeline vem do estágio escolhido. `acaoAutomatica` é a próxima ação
   * dos leads criados pela IA, que pode não ter responsável (#407).
   */
  async create(input: NegocioInput, acaoAutomatica?: AtividadeNegocioInput): Promise<Negocio> {
    const estagio = await this.config.buscarEstagio(input.estagioId);
    const origem = await this.validarReferencias(input, null);
    const agora = new Date();
    const visita = this.visitaDe(input, origem, null);
    const criado = await this.txHost.tx.negocio.create({
      data: {
        ...this.dados(input),
        pipelineId: estagio.pipelineId,
        estagioId: estagio.id,
        ...this.marcoAoCriar(estagio, agora),
        ...visita.dados,
      },
      include: INCLUDE,
    });
    const comVisita = await this.agendarFollowUpDaVisita(criado, visita);
    return this.toDto(
      await this.garantirProximaAcao(comVisita, input.proximaAcao ?? acaoAutomatica),
    );
  }

  /** Modal "Novo Negócio" da tela Negócios: pipeline e status escolhidos no formulário. */
  async createDaTela(input: NegocioTelaInput): Promise<Negocio> {
    const estagio = await this.estagioDaTela(input, null);
    const origem = await this.validarReferencias(input, null);
    const agora = new Date();
    const visita = this.visitaDe(input, origem, null);
    const criado = await this.txHost.tx.negocio.create({
      data: {
        ...this.dados(input),
        pipelineId: estagio.pipelineId,
        estagioId: estagio.id,
        ...(await this.dadosStatus(input, null, agora)),
        ...this.marcoAoCriar(estagio, agora),
        ...this.marcoContratoAoGanhar(input.status, null, agora),
        ...visita.dados,
      },
      include: INCLUDE,
    });
    const comVisita = await this.agendarFollowUpDaVisita(criado, visita);
    return this.toDto(await this.garantirProximaAcao(comVisita, input.proximaAcao));
  }

  /** "Editar Negócio" da tela Negócios: pode trocar de pipeline, estágio e status. */
  async updateDaTela(id: string, input: NegocioTelaInput): Promise<Negocio> {
    const atual = await this.buscar(id);
    const estagio = await this.estagioDaTela(input, atual);
    const origem = await this.validarReferencias(input, atual);
    const agora = new Date();
    const visita = this.visitaDe(input, origem, atual);
    await this.registrarPerdaDaEdicao(id, input, atual);
    const alterado = await this.txHost.tx.negocio.update({
      where: { id },
      data: {
        ...this.dados(input),
        pipelineId: estagio.pipelineId,
        estagioId: estagio.id,
        ...(await this.dadosStatus(input, atual, agora)),
        ...this.marcoAoEntrar(estagio, atual, agora),
        ...this.marcoContratoAoGanhar(input.status, atual, agora),
        ...visita.dados,
      },
      include: INCLUDE,
    });
    const comVisita = await this.agendarFollowUpDaVisita(alterado, visita);
    if (atual.status === 'ABERTO') return this.toDto(comVisita);
    // Reabertura: exige a próxima ação.
    return this.toDto(await this.garantirProximaAcao(comVisita, input.proximaAcao));
  }

  /**
   * Ao marcar como perdido pela edição, o motivo da lista é obrigatório (issue #162) e a perda
   * entra no histórico de cancelamentos. Já perdido, nada muda.
   */
  private async registrarPerdaDaEdicao(
    id: string,
    input: NegocioTelaInput,
    atual: NegocioCompleto,
  ): Promise<void> {
    if (input.status !== 'PERDIDO' || atual.status === 'PERDIDO') return;
    if (!input.motivoPerdaId) {
      const message = mensagemObrigatoria('Motivo da perda');
      throw new BusinessException(ErrorCode.VALIDATION_ERROR, message, {
        status: 400,
        details: [{ field: 'motivoPerdaId', message }],
      });
    }
    const motivo = await this.config.buscarMotivoPerda(input.motivoPerdaId);
    await this.cancelamentos.registrarNegocioPerdido(id, motivo.nome, atual.profissionalId);
  }

  /**
   * Estágio escolhido no modal. Sem estágio, vale o primeiro do pipeline escolhido; sem pipeline,
   * o atual (edição) ou o primeiro do primeiro pipeline (criação).
   */
  private async estagioDaTela(
    input: NegocioTelaInput,
    atual: NegocioCompleto | null,
  ): Promise<EstagioPipeline> {
    if (input.estagioId) {
      const estagio = await this.config.buscarEstagio(input.estagioId);
      const pipelineId = input.pipelineId ?? atual?.pipelineId;
      if (pipelineId && estagio.pipelineId !== pipelineId) {
        throw new BusinessException(
          'ESTAGIO_DE_OUTRO_PIPELINE',
          'O estágio escolhido é de outro pipeline.',
        );
      }
      return estagio;
    }
    if (atual && (!input.pipelineId || input.pipelineId === atual.pipelineId)) {
      return this.config.buscarEstagio(atual.estagioId);
    }
    return this.config.primeiroEstagio(input.pipelineId ?? undefined);
  }

  /** Status, data de fechamento e motivo de perda coerentes com o status escolhido. */
  private async dadosStatus(input: NegocioTelaInput, atual: NegocioCompleto | null, agora: Date) {
    if (input.status === 'ABERTO')
      return { status: input.status, fechadoEm: null, motivoPerdaId: null };
    if (input.status === 'PERDIDO' && input.motivoPerdaId) {
      await this.config.buscarMotivoPerda(input.motivoPerdaId);
    }
    return {
      status: input.status,
      fechadoEm: atual?.status === input.status ? atual.fechadoEm : agora,
      motivoPerdaId: input.status === 'PERDIDO' ? input.motivoPerdaId : null,
    };
  }

  /** "Editar": o estágio pode mudar, mas só para outro do mesmo pipeline. */
  async update(id: string, input: NegocioInput): Promise<Negocio> {
    const atual = await this.buscar(id);
    const estagio = await this.estagioDoPipeline(input.estagioId, atual.pipelineId);
    const origem = await this.validarReferencias(input, atual);
    const visita = this.visitaDe(input, origem, atual);
    const alterado = await this.txHost.tx.negocio.update({
      where: { id },
      data: {
        ...this.dados(input),
        estagioId: estagio.id,
        ...this.marcoAoEntrar(estagio, atual, new Date()),
        ...visita.dados,
      },
      include: INCLUDE,
    });
    return this.toDto(await this.agendarFollowUpDaVisita(alterado, visita));
  }

  /** "Mover → <estágio>" e arrastar o cartão: só negócio aberto, dentro do mesmo pipeline. */
  async mover(id: string, { estagioId }: MoverNegocioInput): Promise<Negocio> {
    const atual = await this.buscarAberto(id);
    const estagio = await this.estagioDoPipeline(estagioId, atual.pipelineId);
    const movido = await this.txHost.tx.negocio.update({
      where: { id },
      data: { estagioId: estagio.id, ...this.marcoAoEntrar(estagio, atual, new Date()) },
      include: INCLUDE,
    });
    return this.toDto(movido);
  }

  /** "Ganho": sai do quadro e entra no total de ganhos. */
  async ganhar(id: string): Promise<Negocio> {
    const atual = await this.buscarAberto(id);
    const agora = new Date();
    const ganho = await this.txHost.tx.negocio.update({
      where: { id },
      data: {
        status: 'GANHO',
        fechadoEm: agora,
        motivoPerdaId: null,
        ...this.marcoContratoAoGanhar('GANHO', atual, agora),
      },
      include: INCLUDE,
    });
    return this.toDto(ganho);
  }

  /** "Perdido": exige o motivo de perda; sai do quadro e entra no total de perdidos. */
  async perder(id: string, input: PerderNegocioInput): Promise<Negocio> {
    const atual = await this.buscarAberto(id);
    const motivo = await this.config.buscarMotivoPerda(input.motivoPerdaId);
    await this.cancelamentos.registrarNegocioPerdido(id, motivo.nome, atual.profissionalId);
    const perdido = await this.txHost.tx.negocio.update({
      where: { id },
      data: { status: 'PERDIDO', fechadoEm: new Date(), motivoPerdaId: input.motivoPerdaId },
      include: INCLUDE,
    });
    return this.toDto(perdido);
  }

  /** Exclusão lógica: histórico comercial. */
  async remove(id: string): Promise<Negocio> {
    await this.buscar(id);
    const excluido = await this.txHost.tx.negocio.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: INCLUDE,
    });
    return this.toDto(excluido);
  }

  /** Combobox "Responsavel": usuários ativos. */
  responsaveis(): Promise<Responsavel[]> {
    return this.usuarios.responsaveis();
  }

  /** Ids das origens que mudam o formulário (Indicação e Prospecção ativa). */
  async regrasFicha(): Promise<RegrasFichaLead> {
    const origens = await this.txHost.tx.origemCliente.findMany({
      where: { codigo: { in: [ORIGEM_INDICACAO, ORIGEM_PROSPECCAO_ATIVA] }, deletedAt: null },
      select: { id: true, codigo: true },
    });
    const idDe = (codigo: string) => origens.find((o) => o.codigo === codigo)?.id ?? null;
    return {
      origemIndicacaoId: idDe(ORIGEM_INDICACAO),
      origemProspeccaoId: idDe(ORIGEM_PROSPECCAO_ATIVA),
    };
  }

  // ---------- Apoio ----------

  /**
   * Data da visita da prospecção ativa: é o marco de visita do funil. Só muda quando a data
   * enviada difere da gravada; `followUp` é o dia da visita quando há follow-up a garantir.
   */
  private visitaDe(
    input: Pick<NegocioInput, 'dataVisita'>,
    origem: string | null,
    atual: NegocioCompleto | null,
  ) {
    if (origem !== ORIGEM_PROSPECCAO_ATIVA || input.dataVisita === undefined) {
      return { dados: {}, followUp: null, mudou: false };
    }
    const anterior = atual?.marcoVisitaEm ? hojeNaClinica(atual.marcoVisitaEm) : null;
    const mudou = input.dataVisita !== anterior;
    const instante = input.dataVisita ? inicioDoDia(input.dataVisita) : null;
    return {
      dados: mudou ? { marcoVisitaEm: instante } : {},
      followUp: input.dataVisita,
      mudou,
    };
  }

  /**
   * Cria o follow-up a partir da data da visita. Se a data mudar, remarca o que ainda está
   * pendente; concluído ou cancelado, uma nova visita gera outro.
   */
  private async agendarFollowUpDaVisita(
    negocio: NegocioCompleto,
    visita: { followUp: string | null; mudou: boolean },
  ): Promise<NegocioCompleto> {
    if (!visita.followUp || negocio.status !== 'ABERTO') return negocio;
    if (negocio.followUpVisitaId && !visita.mudou) return negocio;
    const dataHora = instanteDaAtividade(somarDias(visita.followUp, 1), HORA_FOLLOW_UP_VISITA);
    const pendente = negocio.followUpVisitaId
      ? await this.txHost.tx.atividadeNegocio.findFirst({
          where: { id: negocio.followUpVisitaId, status: 'PENDENTE', deletedAt: null },
        })
      : null;
    if (pendente) {
      const remarcada = await this.txHost.tx.atividadeNegocio.update({
        where: { id: pendente.id },
        data: { dataHora },
      });
      await this.audit.record({
        action: 'UPDATE',
        entity: 'AtividadeNegocio',
        entityId: pendente.id,
        before: pendente,
        after: remarcada,
      });
    } else {
      const criada = await this.txHost.tx.atividadeNegocio.create({
        data: {
          negocioId: negocio.id,
          tipo: 'FOLLOW_UP',
          titulo: TITULO_FOLLOW_UP_VISITA,
          dataHora,
          responsavelId: negocio.responsavelId,
        },
      });
      await this.audit.record({
        action: 'CREATE',
        entity: 'AtividadeNegocio',
        entityId: criada.id,
        after: criada,
      });
      await this.txHost.tx.negocio.update({
        where: { id: negocio.id },
        data: { followUpVisitaId: criada.id },
      });
    }
    return this.buscar(negocio.id);
  }

  /**
   * Negócio aberto não fica sem próxima ação, data e responsável (requisito R §23, #407). Grava a
   * ação informada; sem ela, a pendente mais próxima precisa ter responsável. O erro desfaz a
   * transação do endpoint, inclusive o negócio recém-gravado.
   */
  private async garantirProximaAcao(
    negocio: NegocioCompleto,
    acao: AtividadeNegocioInput | undefined,
  ): Promise<NegocioCompleto> {
    if (negocio.status !== 'ABERTO') return negocio;
    if (!acao) {
      if (negocio.atividades[0]?.responsavelId) return negocio;
      const message = 'Informe a próxima ação, com data e responsável, para o negócio aberto.';
      throw new BusinessException('NEGOCIO_SEM_PROXIMA_ACAO', message, {
        status: 400,
        details: [{ field: 'proximaAcao', message }],
      });
    }
    if (acao.responsavelId) await this.usuarios.garantirAtivo(acao.responsavelId, 'Responsável');
    const criada = await this.txHost.tx.atividadeNegocio.create({
      data: {
        negocioId: negocio.id,
        tipo: acao.tipo,
        titulo: acao.titulo,
        dataHora: instanteDaAtividade(acao.data, acao.hora),
        responsavelId: acao.responsavelId ?? negocio.responsavelId,
      },
    });
    await this.audit.record({
      action: 'CREATE',
      entity: 'AtividadeNegocio',
      entityId: criada.id,
      after: criada,
    });
    return this.buscar(negocio.id);
  }

  private async buscar(id: string): Promise<NegocioCompleto> {
    const negocio = isUuid(id)
      ? await this.txHost.tx.negocio.findFirst({
          where: { id, ...NAO_EXCLUIDOS },
          include: INCLUDE,
        })
      : null;
    if (!negocio) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Negócio não encontrado', { status: 404 });
    }
    return negocio;
  }

  /** Negócio não excluído e aberto (404 / 422 `NEGOCIO_FECHADO`). */
  async buscarAberto(id: string): Promise<NegocioCompleto> {
    const negocio = await this.buscar(id);
    if (negocio.status !== 'ABERTO') {
      throw new BusinessException(
        'NEGOCIO_FECHADO',
        `O negócio já foi marcado como ${negocio.status === 'GANHO' ? 'ganho' : 'perdido'}.`,
      );
    }
    return negocio;
  }

  private async estagioDoPipeline(estagioId: string, pipelineId: string): Promise<EstagioPipeline> {
    const estagio = await this.config.buscarEstagio(estagioId);
    if (estagio.pipelineId !== pipelineId) {
      throw new BusinessException(
        'ESTAGIO_DE_OUTRO_PIPELINE',
        'O estágio escolhido é de outro pipeline.',
      );
    }
    return estagio;
  }

  /**
   * Paridade com a trigger do legado (`trg_negocios_datas_funil`): todo negócio novo grava o
   * primeiro contato, e o marco do estágio inicial, se houver, entra junto.
   */
  private marcoAoCriar(
    estagio: EstagioPipeline,
    agora: Date,
  ): Partial<Record<(typeof COLUNA_MARCO)[MarcoEstagio], Date>> {
    return { marcoPrimeiroContatoEm: agora, ...this.marcoAoEntrar(estagio, null, agora) };
  }

  /** Ao virar ganho, grava o marco de contrato se estiver vazio (trigger do legado). */
  private marcoContratoAoGanhar(
    status: NegocioTelaInput['status'],
    atual: NegocioCompleto | null,
    agora: Date,
  ): { marcoContratoEm?: Date } {
    return status === 'GANHO' && !atual?.marcoContratoEm ? { marcoContratoEm: agora } : {};
  }

  /** Grava a data do marco na primeira entrada num estágio com marco. */
  private marcoAoEntrar(
    estagio: EstagioPipeline,
    atual: NegocioCompleto | null,
    agora: Date,
  ): Partial<Record<(typeof COLUNA_MARCO)[MarcoEstagio], Date>> {
    if (!estagio.marco) return {};
    const coluna = COLUNA_MARCO[estagio.marco];
    return atual?.[coluna] ? {} : { [coluna]: agora };
  }

  private dados(input: Omit<NegocioInput, 'estagioId'>) {
    return {
      titulo: input.titulo,
      valor: input.valor,
      contatoTipo: input.contatoId ? input.contatoTipo : null,
      contatoId: input.contatoId,
      responsavelId: input.responsavelId,
      previsaoFechamento: paraData(input.previsaoFechamento),
      origemClienteId: input.origemClienteId,
      ...(input.observacoes === undefined ? {} : { observacoes: input.observacoes }),
      ...(input.indicadoPor === undefined ? {} : { indicadoPor: input.indicadoPor }),
      ...dadosFicha(input),
    };
  }

  /** Confere as referências e a regra da indicação; devolve o código da origem escolhida. */
  private async validarReferencias(
    input: Omit<NegocioInput, 'estagioId'>,
    atual: NegocioCompleto | null,
  ): Promise<string | null> {
    if (input.contatoId && input.contatoTipo === 'PACIENTE') {
      await this.pacientes.findById(input.contatoId);
    }
    if (input.contatoId && input.contatoTipo === 'PROFISSIONAL') {
      await this.profissionais.garantirExiste(input.contatoId);
    }
    if (input.responsavelId) await this.usuarios.garantirAtivo(input.responsavelId, 'Responsável');
    if (input.especialidadeId) await this.garantirEspecialidade(input.especialidadeId, atual);
    if (!input.origemClienteId) return null;
    const { codigo } = await this.origens.findById(input.origemClienteId);
    const indicadoPor = input.indicadoPor === undefined ? atual?.indicadoPor : input.indicadoPor;
    if (codigo === ORIGEM_INDICACAO && !indicadoPor) {
      const message = 'Informe quem indicou.';
      throw new BusinessException('INDICADO_POR_OBRIGATORIO', message, {
        status: 400,
        details: [{ field: 'indicadoPor', message }],
      });
    }
    return codigo;
  }

  /** A especialidade já gravada continua valendo, mesmo que tenha sido excluída depois. */
  private async garantirEspecialidade(id: string, atual: NegocioCompleto | null): Promise<void> {
    if (id === atual?.especialidadeId) return;
    const nomes = await this.especialidades.nomesPorIds([id]);
    if (nomes.has(id)) return;
    throw new BusinessException('ESPECIALIDADE_INVALIDA', 'Especialidade inválida', {
      status: 400,
      details: [{ field: 'especialidadeId', message: 'Especialidade inexistente' }],
    });
  }

  /**
   * Busca global do ⌘K (issue #159): negócios em aberto (leads) pelo título ou pelo contato
   * (nome, CPF, telefone, CRM). Não aplica o escopo: quem chama já o aplicou.
   */
  async buscaGlobal(termo: string, limite: number): Promise<ItemBusca[]> {
    const negocios = await this.txHost.tx.negocio.findMany({
      where: { ...NAO_EXCLUIDOS, status: 'ABERTO', ...(await this.whereBusca(termo)) },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limite,
      select: { id: true, titulo: true },
    });
    return negocios.map((n) => ({
      id: n.id,
      titulo: n.titulo,
      descricao: null,
      rota: `/negocios?search=${encodeURIComponent(termo)}`,
    }));
  }

  /** "Buscar cliente (nome, tel, CPF, CNPJ)": título do negócio ou contato (paciente/profissional). */
  async whereBusca(search: string | undefined): Promise<Prisma.NegocioWhereInput> {
    if (!search) return {};
    const [pacientes, profissionais] = await Promise.all([
      this.pacientes.idsPorBusca(search),
      this.profissionais.idsPorBusca(search),
    ]);
    return {
      OR: [
        { titulo: { contains: search, mode: 'insensitive' } },
        { indicadoPor: { contains: search, mode: 'insensitive' } },
        { leadNome: { contains: search, mode: 'insensitive' } },
        ...(pacientes.length > 0
          ? [{ contatoTipo: 'PACIENTE' as const, contatoId: { in: pacientes } }]
          : []),
        ...(profissionais.length > 0
          ? [{ contatoTipo: 'PROFISSIONAL' as const, contatoId: { in: profissionais } }]
          : []),
      ],
    };
  }

  async nomes(negocios: readonly NegocioCompleto[]): Promise<Nomes> {
    const ids = (tipo: 'PACIENTE' | 'PROFISSIONAL') =>
      negocios.flatMap((n) => (n.contatoTipo === tipo && n.contatoId ? [n.contatoId] : []));
    const usuarios = negocios.flatMap((n) => [
      ...(n.responsavelId ? [n.responsavelId] : []),
      ...n.atividades.flatMap((a) => (a.responsavelId ? [a.responsavelId] : [])),
    ]);
    const [pacientes, profissionais, nomesUsuarios, fichas, especialidades] = await Promise.all([
      this.pacientes.nomesPorIds(ids('PACIENTE')),
      this.profissionais.nomesPorIds(ids('PROFISSIONAL')),
      this.usuarios.nomesPorIds(usuarios),
      this.profissionais.fichasPorIds(ids('PROFISSIONAL')),
      this.especialidades.nomesPorIds(
        negocios.flatMap((n) => (n.especialidadeId ? [n.especialidadeId] : [])),
      ),
    ]);
    return { pacientes, profissionais, usuarios: nomesUsuarios, fichas, especialidades };
  }

  private async toDto(negocio: NegocioCompleto): Promise<Negocio> {
    return toNegocio(negocio, await this.nomes([negocio]));
  }
}
