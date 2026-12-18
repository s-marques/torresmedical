import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  montarResumoVouchers,
  VOUCHER_SEM_CONTRATO,
  VOUCHER_SEM_SALDO,
  type ExtratoVoucher,
  type ResumoVouchers,
  type UsoVoucher,
} from '@torres/shared';
import type { Prisma } from '../../../generated/prisma/client';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { diaAtual as hojeNaClinica } from './competencia-cobranca';

const diaISO = (data: Date) => data.toISOString().slice(0, 10);

type ContratoDePermuta = Prisma.ContratoSalaGetPayload<{
  select: {
    id: true;
    numero: true;
    vouchersMensais: true;
    valorVoucher: true;
    vouchersAnteriores: true;
    dataInicio: true;
    dataFim: true;
  };
}>;

const SELECT_CONTRATO = {
  id: true,
  numero: true,
  vouchersMensais: true,
  valorVoucher: true,
  vouchersAnteriores: true,
  dataInicio: true,
  dataFim: true,
} as const;

function toUso(uso: Prisma.ContratoSalaVoucherUsoGetPayload<object>): UsoVoucher {
  return {
    id: uso.id,
    contratoId: uso.contratoSalaId,
    agendamentoId: uso.agendamentoId,
    numero: uso.numero,
    valor: Number(uso.valor),
    usadoEm: uso.usadoEm.toISOString(),
  };
}

/**
 * Vouchers da permuta (issue #388), dono: gestao-profissionais. Controle gerencial dos
 * atendimentos pagos por voucher: não gera conta a receber, baixa nem caixa. O agendamento
 * (comercial-atendimento) chama este service para lançar e estornar.
 */
@Injectable()
export class ContratosSalaVoucherService {
  constructor(private readonly txHost: TransactionHost<PrismaAdapter>) {}

  /** Resumo (total, usados, saldo) de um contrato; `null` se não for de permuta com vouchers. */
  async resumoDoContrato(contratoId: string): Promise<ResumoVouchers | null> {
    const contrato = await this.txHost.tx.contratoSala.findFirst({
      where: { id: contratoId, deletedAt: null, permuta: true, vouchersMensais: { not: null } },
      select: SELECT_CONTRATO,
    });
    return contrato ? this.resumir(contrato) : null;
  }

  /**
   * Contrato de permuta vigente da profissional (ativo, com vouchers e no período de vigência),
   * com o saldo. `null` quando não há. Havendo mais de um, vale o mais recente.
   */
  async resumoDaProfissional(profissionalId: string): Promise<ResumoVouchers | null> {
    const contrato = await this.contratoVigente(profissionalId);
    return contrato ? this.resumir(contrato) : null;
  }

  /** Extrato do contrato (#397): todos os usos, ativos e estornados, do mais recente ao mais antigo. */
  async extratoDoContrato(contratoId: string): Promise<ExtratoVoucher[]> {
    const usos = await this.txHost.tx.contratoSalaVoucherUso.findMany({
      where: { contratoSalaId: contratoId },
      orderBy: [{ usadoEm: 'desc' }, { numero: 'desc' }],
      select: {
        id: true,
        numero: true,
        valor: true,
        usadoEm: true,
        estornadoEm: true,
        agendamento: { select: { numero: true } },
      },
    });
    return usos.map((uso) => ({
      id: uso.id,
      numero: uso.numero,
      valor: Number(uso.valor),
      usadoEm: uso.usadoEm.toISOString(),
      estornadoEm: uso.estornadoEm ? uso.estornadoEm.toISOString() : null,
      agendamentoNumero: uso.agendamento.numero,
    }));
  }

  /** Voucher ativo (não estornado) do agendamento, se houver. */
  async usoDoAgendamento(agendamentoId: string): Promise<UsoVoucher | null> {
    const uso = await this.txHost.tx.contratoSalaVoucherUso.findFirst({
      where: { agendamentoId, estornadoEm: null },
    });
    return uso ? toUso(uso) : null;
  }

  /**
   * Consome um voucher do contrato de permuta vigente da profissional, com o menor número livre.
   * 422 sem contrato de permuta ou sem saldo. O contrato fica bloqueado (`FOR UPDATE`) até o fim
   * da transação, para que dois lançamentos não peguem o mesmo número.
   */
  async usar(
    agendamentoId: string,
    profissionalId: string,
    usuarioId: string | null,
  ): Promise<{ uso: UsoVoucher; resumo: ResumoVouchers }> {
    const contrato = await this.contratoVigente(profissionalId);
    if (!contrato) {
      throw new BusinessException(
        VOUCHER_SEM_CONTRATO,
        'A profissional não tem contrato de permuta vigente com vouchers.',
        { status: 422 },
      );
    }
    await this.txHost.tx
      .$queryRaw`SELECT id FROM contratos_sala WHERE id = ${contrato.id}::uuid FOR UPDATE`;
    const usados = await this.txHost.tx.contratoSalaVoucherUso.findMany({
      where: { contratoSalaId: contrato.id, estornadoEm: null },
      select: { numero: true },
    });
    const resumo = this.resumirComUsados(contrato, usados.length);
    if (resumo.saldo <= 0) {
      throw new BusinessException(
        VOUCHER_SEM_SALDO,
        'O contrato de permuta não tem mais vouchers disponíveis.',
        { status: 422 },
      );
    }
    const ocupados = new Set(usados.map((u) => u.numero));
    // A numeração continua depois dos vouchers usados antes do sistema (#398).
    let numero = contrato.vouchersAnteriores + 1;
    while (ocupados.has(numero)) numero++;
    const criado = await this.txHost.tx.contratoSalaVoucherUso.create({
      data: {
        contratoSalaId: contrato.id,
        agendamentoId,
        numero,
        valor: contrato.valorVoucher ?? 0,
        usuarioId,
      },
    });
    return { uso: toUso(criado), resumo: this.resumirComUsados(contrato, usados.length + 1) };
  }

  /** Devolve ao saldo o voucher ativo do agendamento. `null` se o atendimento não usou voucher. */
  async estornar(agendamentoId: string): Promise<UsoVoucher | null> {
    const ativo = await this.txHost.tx.contratoSalaVoucherUso.findFirst({
      where: { agendamentoId, estornadoEm: null },
    });
    if (!ativo) return null;
    const estornado = await this.txHost.tx.contratoSalaVoucherUso.update({
      where: { id: ativo.id },
      data: { estornadoEm: new Date() },
    });
    return toUso(estornado);
  }

  /**
   * Valor (R$) dos vouchers usados no período, não estornados: base dos indicadores de permuta
   * (Indicadores e Painel). Intervalo `[de, ate)`.
   */
  async valorConsumidoNoPeriodo(de: Date, ate: Date): Promise<number> {
    const soma = await this.txHost.tx.contratoSalaVoucherUso.aggregate({
      where: { estornadoEm: null, usadoEm: { gte: de, lt: ate } },
      _sum: { valor: true },
    });
    return Math.round(Number(soma._sum.valor ?? 0) * 100) / 100;
  }

  /** Soma dos totais de todos os contratos de permuta ativos, para o indicador "permutas geradas". */
  async resumoGeral(): Promise<{ usados: number; saldo: number; valorConsumido: number }> {
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: { deletedAt: null, status: 'ATIVO', permuta: true, vouchersMensais: { not: null } },
      select: SELECT_CONTRATO,
    });
    let usados = 0;
    let saldo = 0;
    let valorConsumido = 0;
    for (const contrato of contratos) {
      const resumo = await this.resumir(contrato);
      usados += resumo.usados;
      saldo += resumo.saldo;
      valorConsumido += resumo.valorConsumido;
    }
    return { usados, saldo, valorConsumido: Math.round(valorConsumido * 100) / 100 };
  }

  private async contratoVigente(profissionalId: string): Promise<ContratoDePermuta | null> {
    const hoje = new Date(`${hojeNaClinica()}T00:00:00.000Z`);
    return this.txHost.tx.contratoSala.findFirst({
      where: {
        profissionalId,
        deletedAt: null,
        status: 'ATIVO',
        permuta: true,
        vouchersMensais: { not: null },
        valorVoucher: { not: null },
        dataInicio: { lte: hoje },
        OR: [{ dataFim: null }, { dataFim: { gte: hoje } }],
      },
      orderBy: [{ dataInicio: 'desc' }, { numero: 'desc' }],
      select: SELECT_CONTRATO,
    });
  }

  private async resumir(contrato: ContratoDePermuta): Promise<ResumoVouchers> {
    const usados = await this.txHost.tx.contratoSalaVoucherUso.count({
      where: { contratoSalaId: contrato.id, estornadoEm: null },
    });
    return this.resumirComUsados(contrato, usados);
  }

  private resumirComUsados(contrato: ContratoDePermuta, usados: number): ResumoVouchers {
    return montarResumoVouchers({
      contratoId: contrato.id,
      contratoNumero: contrato.numero,
      vouchersMensais: contrato.vouchersMensais ?? 0,
      valorVoucher: Number(contrato.valorVoucher ?? 0),
      dataInicio: diaISO(contrato.dataInicio),
      dataFim: contrato.dataFim ? diaISO(contrato.dataFim) : null,
      hoje: hojeNaClinica(),
      usados,
      anteriores: contrato.vouchersAnteriores,
    });
  }
}
