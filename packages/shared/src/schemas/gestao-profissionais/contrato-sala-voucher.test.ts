import { describe, expect, it } from 'vitest';
import {
  mesesDeVigencia,
  montarResumoVouchers,
  totalVouchersContrato,
} from './contrato-sala-voucher';

describe('mesesDeVigencia', () => {
  it('conta os meses inteiros entre início e fim, inclusive', () => {
    expect(mesesDeVigencia('2026-01-01', '2026-08-31', '2026-03-10')).toBe(8);
    expect(mesesDeVigencia('2026-01-15', '2026-09-14', '2026-03-10')).toBe(8);
    expect(mesesDeVigencia('2026-01-01', '2026-08-30', '2026-03-10')).toBe(7);
    expect(mesesDeVigencia('2026-01-31', '2026-03-30', '2026-03-10')).toBe(2);
  });

  it('no mínimo 1 mês, mesmo em contrato curto', () => {
    expect(mesesDeVigencia('2026-05-10', '2026-05-20', '2026-05-12')).toBe(1);
  });

  it('sem data de fim, conta os meses iniciados até hoje', () => {
    expect(mesesDeVigencia('2026-01-20', null, '2026-01-25')).toBe(1);
    expect(mesesDeVigencia('2026-01-20', null, '2026-03-01')).toBe(3);
    expect(mesesDeVigencia('2025-11-05', null, '2026-02-10')).toBe(4);
    // Início no futuro não zera: o mínimo é 1.
    expect(mesesDeVigencia('2027-01-01', null, '2026-12-01')).toBe(1);
  });
});

describe('totalVouchersContrato', () => {
  it('26 vouchers por mês em 8 meses são 208', () => {
    expect(totalVouchersContrato(26, '2026-01-01', '2026-08-31', '2026-03-10')).toBe(208);
  });
});

describe('montarResumoVouchers', () => {
  const base = {
    contratoId: 'c1',
    contratoNumero: 7,
    vouchersMensais: 26,
    valorVoucher: 250,
    dataInicio: '2026-01-01',
    dataFim: '2026-08-31' as string | null,
    hoje: '2026-03-10',
  };

  it('calcula total, saldo e valores equivalentes (cláusula: 26 × R$ 250,00)', () => {
    expect(montarResumoVouchers({ ...base, usados: 8 })).toEqual({
      contratoId: 'c1',
      contratoNumero: 7,
      vouchersMensais: 26,
      valorVoucher: 250,
      total: 208,
      usados: 8,
      anteriores: 0,
      saldo: 200,
      valorTotal: 52000,
      valorConsumido: 2000,
    });
  });

  it('o saldo nunca fica negativo', () => {
    expect(montarResumoVouchers({ ...base, dataFim: '2026-01-31', usados: 40 }).saldo).toBe(0);
  });

  it('arredonda os valores em centavos', () => {
    const resumo = montarResumoVouchers({ ...base, valorVoucher: 33.33, usados: 3 });
    expect(resumo.valorConsumido).toBe(99.99);
    expect(resumo.valorTotal).toBe(6932.64);
  });
});

describe('montarResumoVouchers: vouchers anteriores ao sistema (#398)', () => {
  const base = {
    contratoId: 'c1',
    contratoNumero: 7,
    vouchersMensais: 26,
    valorVoucher: 250,
    dataInicio: '2026-01-01',
    dataFim: '2026-08-31',
    hoje: '2026-03-10',
  };

  it('abatem o saldo, mas não entram no valor consumido', () => {
    const resumo = montarResumoVouchers({ ...base, usados: 2, anteriores: 10 });
    expect(resumo).toMatchObject({
      total: 208,
      usados: 2,
      anteriores: 10,
      saldo: 196,
      valorConsumido: 500,
    });
  });

  it('sem informar, valem 0 e o resultado não muda', () => {
    expect(montarResumoVouchers({ ...base, usados: 2 })).toMatchObject({
      anteriores: 0,
      saldo: 206,
    });
  });

  it('o saldo nunca fica negativo', () => {
    expect(montarResumoVouchers({ ...base, usados: 5, anteriores: 500 }).saldo).toBe(0);
  });
});
