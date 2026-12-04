import {
  diaSeguinte,
  diasOcupadosPorSala,
  metricaConta,
  metricaSala,
  normalizarNome,
  periodoValido,
  somar,
  vigenteNoPeriodo,
} from './medidas';

describe('medidas da conferência', () => {
  it('valida o período', () => {
    expect(periodoValido({ de: '2026-06-01', ate: '2026-06-30' })).toBe(true);
    expect(periodoValido({ de: '2026-06-01', ate: '2026-06-01' })).toBe(true);
    expect(periodoValido({ de: '2026-07-01', ate: '2026-06-30' })).toBe(false);
    expect(periodoValido({ de: '01/06/2026', ate: '2026-06-30' })).toBe(false);
    expect(periodoValido({ de: '2026-13-01', ate: '2026-13-02' })).toBe(false);
  });

  it('soma em centavos', () => {
    expect(somar([0.1, 0.2])).toBe(0.3);
    expect(somar([])).toBe(0);
    expect(somar([10, -2.5])).toBe(7.5);
  });

  it('normaliza nomes e monta as métricas de conta e sala', () => {
    expect(normalizarNome('  Sala   Azul ')).toBe('sala azul');
    expect(metricaConta('receita', '1.01', 'valor')).toBe('receita 1.01: valor');
    expect(metricaConta('despesa', ' ', 'lançamentos')).toBe('despesa (sem conta): lançamentos');
    expect(metricaSala('Consultório 3')).toBe('sala consultório 3: dias ocupados');
  });

  it('avança o dia, inclusive na virada do mês e do ano', () => {
    expect(diaSeguinte('2026-06-30')).toBe('2026-07-01');
    expect(diaSeguinte('2026-12-31')).toBe('2027-01-01');
  });

  it('confere a vigência do contrato no período', () => {
    const periodo = { de: '2026-06-01', ate: '2026-06-30' };
    expect(vigenteNoPeriodo({ dataInicio: '2026-01-01', dataFim: null }, periodo)).toBe(true);
    expect(vigenteNoPeriodo({ dataInicio: '2026-06-30', dataFim: null }, periodo)).toBe(true);
    expect(vigenteNoPeriodo({ dataInicio: '2026-01-01', dataFim: '2026-06-01' }, periodo)).toBe(
      true,
    );
    expect(vigenteNoPeriodo({ dataInicio: '2026-07-01', dataFim: null }, periodo)).toBe(false);
    expect(vigenteNoPeriodo({ dataInicio: '2026-01-01', dataFim: '2026-05-31' }, periodo)).toBe(
      false,
    );
  });

  it('conta os dias ocupados por sala sem repetir o dia de dois contratos', () => {
    const dias = diasOcupadosPorSala(
      [
        { sala: 'Sala 1', dataInicio: '2026-06-01', dataFim: null },
        { sala: 'sala 1', dataInicio: '2026-06-01', dataFim: '2026-06-02' },
        { sala: 'Sala 2', dataInicio: '2026-06-03', dataFim: '2026-06-04' },
      ],
      { de: '2026-06-01', ate: '2026-06-05' },
    );
    expect(dias).toEqual(
      new Map([
        ['sala 1', 5],
        ['sala 2', 2],
      ]),
    );
  });
});
