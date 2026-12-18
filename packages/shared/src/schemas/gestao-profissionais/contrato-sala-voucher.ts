import { z } from 'zod';

/**
 * Vouchers da permuta (issue #388): o contrato de sala em permuta prevê N atendimentos por mês,
 * cada um com valor fixo e número próprio, e o saldo acumula até o fim do contrato. É um controle
 * GERENCIAL: não gera conta a receber, baixa nem movimento de caixa.
 */
export const VOUCHERS_MENSAIS_MAX = 999;

/** Máximo de vouchers já usados antes do sistema, informados no contrato (#398). */
export const VOUCHERS_ANTERIORES_MAX = 99_999;

/** Código do 422 ao lançar voucher sem saldo. */
export const VOUCHER_SEM_SALDO = 'VOUCHER_SEM_SALDO';
/** Código do 422 ao lançar voucher quando a profissional não tem contrato de permuta vigente. */
export const VOUCHER_SEM_CONTRATO = 'VOUCHER_SEM_CONTRATO';
/** Código do 422 ao lançar voucher em atendimento que já usou um. */
export const VOUCHER_JA_LANCADO = 'VOUCHER_JA_LANCADO';
/** Código do 422 ao estornar um atendimento que não usou voucher. */
export const VOUCHER_NAO_LANCADO = 'VOUCHER_NAO_LANCADO';

function partes(data: string): { ano: number; mes: number; dia: number } {
  const [ano = 0, mes = 0, dia = 0] = data.split('-').map(Number);
  return { ano, mes, dia };
}

/**
 * Meses de vigência para o saldo. Com data de fim: meses completos entre o início e o fim
 * (inclusive), no mínimo 1 (`2026-01-01` a `2026-08-31` = 8). Sem data de fim: os meses iniciados
 * até `hoje`, ou seja, o saldo cresce a cada mês. Datas `AAAA-MM-DD`.
 */
export function mesesDeVigencia(dataInicio: string, dataFim: string | null, hoje: string): number {
  const inicio = partes(dataInicio);
  if (dataFim === null) {
    const atual = partes(hoje);
    const iniciados = (atual.ano - inicio.ano) * 12 + (atual.mes - inicio.mes) + 1;
    return Math.max(iniciados, 1);
  }
  // Fim exclusivo = dia seguinte ao fim: 31/08 vira 01/09, e 14/09 (início dia 15) vira 15/09.
  const fim = new Date(
    Date.UTC(partes(dataFim).ano, partes(dataFim).mes - 1, partes(dataFim).dia + 1),
  );
  const dias = fim.getUTCDate() >= inicio.dia ? 0 : 1;
  const meses =
    (fim.getUTCFullYear() - inicio.ano) * 12 + (fim.getUTCMonth() + 1 - inicio.mes) - dias;
  return Math.max(meses, 1);
}

/** Total de vouchers do contrato: vouchers por mês × meses de vigência. */
export function totalVouchersContrato(
  vouchersMensais: number,
  dataInicio: string,
  dataFim: string | null,
  hoje: string,
): number {
  return vouchersMensais * mesesDeVigencia(dataInicio, dataFim, hoje);
}

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/** Resumo gerencial dos vouchers de um contrato (contrato, Indicadores, Painel e aba Pagamento). */
export const resumoVouchersSchema = z.object({
  contratoId: z.uuid(),
  contratoNumero: z.number().int(),
  vouchersMensais: z.number().int(),
  valorVoucher: z.number(),
  /** Vouchers do contrato até hoje (mensais × meses de vigência). */
  total: z.number().int(),
  usados: z.number().int(),
  /** Usados antes do sistema (#398): abatem o saldo, mas não entram no valor consumido. */
  anteriores: z.number().int(),
  saldo: z.number().int(),
  /** Valor equivalente: total × valor do voucher. */
  valorTotal: z.number(),
  /** Valor equivalente já consumido: usados × valor do voucher. */
  valorConsumido: z.number(),
});
export type ResumoVouchers = z.infer<typeof resumoVouchersSchema>;

/** Monta o resumo a partir das contagens (sem acesso a banco, para testar a regra). */
export function montarResumoVouchers(entrada: {
  contratoId: string;
  contratoNumero: number;
  vouchersMensais: number;
  valorVoucher: number;
  dataInicio: string;
  dataFim: string | null;
  hoje: string;
  usados: number;
  /** Vouchers usados antes do sistema (#398); padrão 0. */
  anteriores?: number;
}): ResumoVouchers {
  const anteriores = entrada.anteriores ?? 0;
  const total = totalVouchersContrato(
    entrada.vouchersMensais,
    entrada.dataInicio,
    entrada.dataFim,
    entrada.hoje,
  );
  return {
    contratoId: entrada.contratoId,
    contratoNumero: entrada.contratoNumero,
    vouchersMensais: entrada.vouchersMensais,
    valorVoucher: entrada.valorVoucher,
    total,
    usados: entrada.usados,
    anteriores,
    saldo: Math.max(total - entrada.usados - anteriores, 0),
    valorTotal: arredondar(total * entrada.valorVoucher),
    valorConsumido: arredondar(entrada.usados * entrada.valorVoucher),
  };
}

/** Voucher consumido por um atendimento. */
export const usoVoucherSchema = z.object({
  id: z.uuid(),
  contratoId: z.uuid(),
  agendamentoId: z.uuid(),
  numero: z.number().int().positive(),
  valor: z.number(),
  usadoEm: z.iso.datetime(),
});
export type UsoVoucher = z.infer<typeof usoVoucherSchema>;

/**
 * Parte "voucher" de `GET .../atendimento-medico/:agendamentoId/pagamento`: a forma Voucher, o
 * voucher que o atendimento já usou e o saldo do contrato de permuta da profissional.
 */
export const pagamentoVoucherSchema = z.object({
  /** Forma de pagamento "Voucher" (tipo de sistema); `null` se não existir nesta base. */
  formaId: z.uuid().nullable(),
  /** Voucher usado por este atendimento (`null` se ainda não lançou). */
  uso: usoVoucherSchema.nullable(),
  /** Contrato de permuta vigente da profissional, com o saldo; `null` quando não há. */
  resumo: resumoVouchersSchema.nullable(),
});
export type PagamentoVoucher = z.infer<typeof pagamentoVoucherSchema>;

/** Linha do extrato de vouchers do contrato (#397): ativo ou estornado, sem dados do paciente. */
export const extratoVoucherSchema = z.object({
  id: z.uuid(),
  numero: z.number().int().positive(),
  valor: z.number(),
  usadoEm: z.iso.datetime(),
  /** Preenchido quando o voucher foi estornado e voltou ao saldo. */
  estornadoEm: z.iso.datetime().nullable(),
  /** Número do agendamento ("Agendamento #1224") que usou o voucher. */
  agendamentoNumero: z.number().int(),
});
export type ExtratoVoucher = z.infer<typeof extratoVoucherSchema>;

/** `GET /api/gestao-profissionais/contratos-sala/:id/vouchers`: resumo e extrato do contrato. */
export const resumoVouchersContratoSchema = z.object({
  resumo: resumoVouchersSchema.nullable(),
  /** Do mais recente ao mais antigo; vazio fora da permuta. */
  extrato: z.array(extratoVoucherSchema),
});
export type ResumoVouchersContrato = z.infer<typeof resumoVouchersContratoSchema>;
