import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  intervaloDoPeriodo,
  type IaMonitoramento,
  type IaMonitoramentoQuery,
  type MotivoTransferenciaIa,
  type OptOutContato,
} from '@torres/shared';
import {
  EscopoDadosService,
  type FiltroProfissional,
} from '../../../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import { Prisma } from '../../../../generated/prisma/client';
import { ContatoLgpdService } from './contato-lgpd.service';

const DIA_MS = 86_400_000;
/** Sem período informado, vale os últimos 30 dias. */
export const MONITORAMENTO_DIAS_PADRAO = 30;

/**
 * Monitoramento da IA de primeiro atendimento (issue #177): conversas, resolvidas pela IA,
 * transferências por motivo, agendamentos, leads, tempo de primeira resposta e conversas sem
 * resposta, por número (canal) e profissional, mais os números de LGPD (avisos, opt-out). Respeita
 * o escopo de dados por profissional (#153): o canal do profissional fora do escopo não aparece.
 */
@Injectable()
export class IaMonitoramentoService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly escopo: EscopoDadosService,
    private readonly lgpd: ContatoLgpdService,
  ) {}

  async indicadores(query: IaMonitoramentoQuery, agora = new Date()): Promise<IaMonitoramento> {
    const { inicio, fim } = this.periodo(query, agora);
    const profissional = this.escopo.filtroProfissional(query.profissionalId);
    const canal: Prisma.CanalWhatsappWhereInput = {
      ...(query.canalId ? { id: query.canalId } : {}),
      ...(profissional === undefined ? {} : { profissionalId: profissional }),
    };
    const noPeriodo = { gte: inicio, lt: fim };
    const tx = this.txHost.tx;

    const [conversas, decisoes, resolvidas, semResposta, tempo, avisos, optOutsAtivos, auditoria] =
      await Promise.all([
        tx.conversaWhatsapp.count({
          where: {
            canal,
            mensagens: { some: { direcao: 'RECEBIDA', enviadaEm: noPeriodo } },
          },
        }),
        tx.decisaoIaWhatsapp.groupBy({
          by: ['decisao', 'motivoTransferencia'],
          where: { createdAt: noPeriodo, conversa: { canal } },
          _count: { _all: true },
        }),
        tx.conversaWhatsapp.count({
          where: {
            canal,
            mensagens: { some: { direcao: 'RECEBIDA', enviadaEm: noPeriodo } },
            decisoesIa: {
              some: { createdAt: noPeriodo },
              none: { createdAt: noPeriodo, decisao: { in: ['TRANSFERIU', 'RISCO'] } },
            },
          },
        }),
        tx.conversaWhatsapp.count({ where: { canal, alertaSemRespostaEm: noPeriodo } }),
        this.tempoPrimeiraResposta(inicio, fim, query.canalId, profissional),
        tx.contatoWhatsapp.count({
          where: { avisoIaEm: noPeriodo, conversas: { some: { canal } } },
        }),
        tx.contatoWhatsapp.count({
          where: { optOutEm: { not: null }, conversas: { some: { canal } } },
        }),
        this.eventosOptOut(inicio, fim, query.canalId, profissional),
      ]);

    const total = (decisao: string) =>
      decisoes.filter((d) => d.decisao === decisao).reduce((s, d) => s + d._count._all, 0);
    const transferencias = decisoes.filter(
      (d) => d.decisao === 'TRANSFERIU' || d.decisao === 'RISCO',
    );
    const porMotivo = new Map<MotivoTransferenciaIa | null, number>();
    for (const d of transferencias) {
      porMotivo.set(
        d.motivoTransferencia,
        (porMotivo.get(d.motivoTransferencia) ?? 0) + d._count._all,
      );
    }
    const conversoesLead = await tx.decisaoIaWhatsapp.count({
      where: { createdAt: noPeriodo, negocioId: { not: null }, conversa: { canal } },
    });

    return {
      periodo: { de: inicio.toISOString(), ate: fim.toISOString() },
      conversas,
      resolvidasPelaIa: resolvidas,
      transferidas: transferencias.reduce((s, d) => s + d._count._all, 0),
      transferidasPorMotivo: [...porMotivo.entries()]
        .map(([motivo, quantidade]) => ({ motivo, total: quantidade }))
        .sort((a, b) => b.total - a.total),
      agendamentos: total('AGENDOU') + total('REAGENDOU'),
      conversoesLead,
      tempoPrimeiraRespostaSegundos: tempo,
      semResposta,
      lgpd: {
        avisosEnviados: avisos,
        optOuts: auditoria.optOuts,
        optIns: auditoria.optIns,
        contatosEmOptOut: optOutsAtivos,
      },
    };
  }

  /** A recepção marca ou desfaz o opt-out de um contato (pedido por telefone, balcão etc.). */
  @Transactional()
  async definirOptOut(contatoId: string, ativo: boolean): Promise<OptOutContato> {
    if (ativo) await this.lgpd.registrarOptOut(contatoId, 'RECEPCAO');
    else await this.lgpd.registrarOptIn(contatoId, 'RECEPCAO');
    const contato = await this.txHost.tx.contatoWhatsapp.findUniqueOrThrow({
      where: { id: contatoId },
      select: { id: true, optOutEm: true },
    });
    return { contatoId: contato.id, optOutEm: contato.optOutEm?.toISOString() ?? null };
  }

  private periodo(query: IaMonitoramentoQuery, agora: Date): { inicio: Date; fim: Date } {
    const { inicio, fim } = intervaloDoPeriodo(query.de, query.ate);
    const fimFinal = fim ?? agora;
    return {
      inicio: inicio ?? new Date(fimFinal.getTime() - MONITORAMENTO_DIAS_PADRAO * DIA_MS),
      fim: fimFinal,
    };
  }

  /** Condição SQL do número e do profissional (`k` = canais_whatsapp). */
  private filtroCanal(canalId: string | undefined, profissional: FiltroProfissional): Prisma.Sql {
    const partes: Prisma.Sql[] = [];
    if (canalId) partes.push(Prisma.sql`k.id = ${canalId}::uuid`);
    if (typeof profissional === 'string') {
      partes.push(Prisma.sql`k.profissional_id = ${profissional}::uuid`);
    } else if (profissional) {
      partes.push(
        profissional.in.length === 0
          ? Prisma.sql`FALSE`
          : Prisma.sql`k.profissional_id IN (${Prisma.join(profissional.in.map((id) => Prisma.sql`${id}::uuid`))})`,
      );
    }
    return partes.length > 0 ? Prisma.sql`AND ${Prisma.join(partes, ' AND ')}` : Prisma.empty;
  }

  /**
   * Média, em segundos, entre a primeira mensagem recebida do período em cada conversa e a
   * primeira resposta depois dela (IA, atendente ou celular da clínica). Sem resposta, a conversa
   * fica de fora (aparece em "sem resposta").
   */
  private async tempoPrimeiraResposta(
    inicio: Date,
    fim: Date,
    canalId: string | undefined,
    profissional: FiltroProfissional,
  ): Promise<number | null> {
    const linhas = await this.txHost.tx.$queryRaw<{ segundos: number | null }[]>`
      WITH primeiras AS (
        SELECT m.conversa_id, MIN(m.enviada_em) AS recebida
        FROM mensagens_whatsapp m
        JOIN conversas_whatsapp c ON c.id = m.conversa_id
        JOIN canais_whatsapp k ON k.id = c.canal_id
        WHERE m.direcao = 'RECEBIDA' AND m.enviada_em >= ${inicio} AND m.enviada_em < ${fim}
          ${this.filtroCanal(canalId, profissional)}
        GROUP BY m.conversa_id
      )
      SELECT AVG(EXTRACT(EPOCH FROM (r.respondida - p.recebida)))::float8 AS segundos
      FROM primeiras p
      JOIN LATERAL (
        SELECT MIN(m2.enviada_em) AS respondida
        FROM mensagens_whatsapp m2
        WHERE m2.conversa_id = p.conversa_id
          AND m2.direcao = 'ENVIADA'
          AND m2.autor IN ('ASSISTENTE_VIRTUAL', 'ATENDENTE', 'CELULAR')
          AND m2.enviada_em > p.recebida
      ) r ON r.respondida IS NOT NULL`;
    const media = linhas[0]?.segundos;
    return media == null ? null : Math.round(media);
  }

  /** Opt-outs e opt-ins do período, lidos do `audit_log` (a trilha de auditoria do card). */
  private async eventosOptOut(
    inicio: Date,
    fim: Date,
    canalId: string | undefined,
    profissional: FiltroProfissional,
  ): Promise<{ optOuts: number; optIns: number }> {
    const linhas = await this.txHost.tx.$queryRaw<{ ativo: boolean; total: bigint }[]>`
      SELECT (a.after ->> 'optOut')::boolean AS ativo, COUNT(*) AS total
      FROM audit_log a
      WHERE a.entity = 'ContatoWhatsapp'
        AND a.action = 'UPDATE'
        AND a.after ? 'optOut'
        AND a.occurred_at >= ${inicio} AND a.occurred_at < ${fim}
        AND EXISTS (
          SELECT 1
          FROM conversas_whatsapp c
          JOIN canais_whatsapp k ON k.id = c.canal_id
          WHERE c.contato_id::text = a.entity_id
            ${this.filtroCanal(canalId, profissional)}
        )
      GROUP BY 1`;
    const quantos = (ativo: boolean) => Number(linhas.find((l) => l.ativo === ativo)?.total ?? 0);
    return { optOuts: quantos(true), optIns: quantos(false) };
  }
}
