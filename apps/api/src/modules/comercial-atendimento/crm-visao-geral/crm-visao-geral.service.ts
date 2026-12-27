import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  CRM_ATIVIDADE_RECENTE_MAX,
  type CrmEvento,
  type CrmEventoTipo,
  type CrmVisaoGeral,
  type CrmVisaoGeralQuery,
} from '@torres/shared';
import { Prisma } from '../../../generated/prisma/client';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { inicioDoDia } from '../../../common/relatorios/periodo';
import { somarDias } from '../confirmacoes/envio-confirmacao.service';
import { hojeNaClinica } from '../pacotes/pacotes.service';
import { NAO_EXCLUIDOS } from '../pipeline/negocios.service';

/** Colunas de data do negócio que viram evento na atividade recente. */
const MARCOS = [
  ['marcoPrimeiroContatoEm', 'PRIMEIRO_CONTATO'],
  ['marcoVisitaEm', 'VISITA'],
  ['marcoPropostaEm', 'PROPOSTA'],
  ['marcoContratoEm', 'CONTRATO'],
] as const;

@Injectable()
export class CrmVisaoGeralService {
  constructor(private readonly txHost: TransactionHost<PrismaAdapter>) {}

  async resumo({ dias }: CrmVisaoGeralQuery): Promise<CrmVisaoGeral> {
    // O período inclui hoje e começa à meia-noite da clínica.
    const desde = inicioDoDia(somarDias(hojeNaClinica(), 1 - dias));
    const negocio = this.txHost.tx.negocio;
    const [leads, abertos, fechados, atividadeRecente] = await Promise.all([
      negocio.count({ where: { ...NAO_EXCLUIDOS, createdAt: { gte: desde } } }),
      negocio.aggregate({
        where: { ...NAO_EXCLUIDOS, status: 'ABERTO' },
        _count: { _all: true },
        _sum: { valor: true },
      }),
      negocio.count({ where: { ...NAO_EXCLUIDOS, status: 'GANHO', fechadoEm: { gte: desde } } }),
      this.atividadeRecente(desde),
    ]);
    return {
      leads,
      emNegociacao: abertos._count._all,
      valorNoFunil: (abertos._sum.valor ?? new Prisma.Decimal(0)).toFixed(2),
      fechados,
      atividadeRecente,
    };
  }

  private async atividadeRecente(desde: Date): Promise<CrmEvento[]> {
    const take = CRM_ATIVIDADE_RECENTE_MAX;
    const recentes = { gte: desde };
    // Cada fonte traz os seus mais recentes; a mistura é cortada no mesmo limite.
    const doNegocio = async (
      coluna: (typeof MARCOS)[number][0] | 'fechadoEm',
      tipo: (status: string) => CrmEventoTipo,
    ): Promise<CrmEvento[]> => {
      const linhas = await this.txHost.tx.negocio.findMany({
        where: { ...NAO_EXCLUIDOS, [coluna]: recentes },
        orderBy: { [coluna]: 'desc' },
        take,
      });
      return linhas.map((n) => ({
        id: `${coluna}:${n.id}`,
        tipo: tipo(n.status),
        titulo: n.titulo,
        ocorridoEm: (n[coluna] as Date).toISOString(),
      }));
    };
    const atividades = await this.txHost.tx.atividadeNegocio.findMany({
      where: { ...NAO_EXCLUIDOS, status: 'CONCLUIDA', concluidaEm: recentes },
      orderBy: { concluidaEm: 'desc' },
      take,
    });
    const eventos = await Promise.all([
      ...MARCOS.map(([coluna, tipo]) => doNegocio(coluna, () => tipo)),
      // Negócio reaberto perde a data de fechamento, então o status é GANHO ou PERDIDO.
      doNegocio('fechadoEm', (status) => (status === 'GANHO' ? 'GANHO' : 'PERDIDO')),
    ]);
    return [
      ...atividades.map((a) => ({
        id: `atividade:${a.id}`,
        tipo: 'ATIVIDADE' as const,
        titulo: a.titulo,
        ocorridoEm: (a.concluidaEm as Date).toISOString(),
      })),
      ...eventos.flat(),
    ]
      .sort((a, b) => b.ocorridoEm.localeCompare(a.ocorridoEm) || a.id.localeCompare(b.id))
      .slice(0, take);
  }
}
