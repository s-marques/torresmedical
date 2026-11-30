import { dataDaClinica, diaDaClinica } from './datas';

describe('datas dos testes no fuso da clínica', () => {
  // 02h50 UTC de 30/11 é 23h50 de 29/11 em São Paulo: o dia em UTC e o da clínica divergem.
  const MADRUGADA_UTC = new Date('2026-11-30T02:50:00.000Z');

  it('usa o dia de São Paulo, não o de UTC', () => {
    expect(diaDaClinica(0, MADRUGADA_UTC)).toBe('2026-11-29');
    expect(MADRUGADA_UTC.toISOString().slice(0, 10)).toBe('2026-11-30');
  });

  it('soma e subtrai dias atravessando mês e ano', () => {
    expect(diaDaClinica(10, MADRUGADA_UTC)).toBe('2026-12-09');
    expect(diaDaClinica(-29, MADRUGADA_UTC)).toBe('2026-10-31');
    expect(diaDaClinica(33, MADRUGADA_UTC)).toBe('2027-01-01');
  });

  it('no meio do dia os dois fusos concordam', () => {
    expect(diaDaClinica(0, new Date('2026-11-30T15:00:00.000Z'))).toBe('2026-11-30');
  });

  it('dataDaClinica é a meia-noite UTC desse dia', () => {
    expect(dataDaClinica(1, MADRUGADA_UTC).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });
});
