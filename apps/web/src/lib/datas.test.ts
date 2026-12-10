import { afterEach, describe, expect, it } from 'vitest';
import {
  fimDoMesISO,
  hojeISO,
  inicioDoMesISO,
  mesAtualISO,
  somarDiasISO,
  somarMesesISO,
} from './datas';
import { definirFusoClinica } from './fuso-clinica';

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

describe('datas no fuso da clínica', () => {
  it('hoje e o mês atual seguem o fuso da clínica', () => {
    const instante = new Date('2026-12-01T02:30:00Z'); // 23:30 de 30/11 em Brasília
    expect(hojeISO(instante)).toBe('2026-11-30');
    expect(mesAtualISO(instante)).toBe('2026-11');
    definirFusoClinica('America/Noronha'); // UTC-2: 00:30 de 01/12
    expect(hojeISO(instante)).toBe('2026-12-01');
    expect(mesAtualISO(instante)).toBe('2026-12');
  });

  it('soma dias e meses sem depender do fuso do navegador', () => {
    expect(somarDiasISO('2026-03-15', -30)).toBe('2026-02-13');
    expect(somarDiasISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(somarMesesISO('2026-01', -1)).toBe('2025-12');
    expect(somarMesesISO('2026-11', 3)).toBe('2027-02');
  });

  it('primeiro e último dia do mês', () => {
    expect(inicioDoMesISO('2026-02-17')).toBe('2026-02-01');
    expect(fimDoMesISO('2026-02-17')).toBe('2026-02-28');
    expect(fimDoMesISO('2028-02-10')).toBe('2028-02-29');
    expect(fimDoMesISO('2026-12-05')).toBe('2026-12-31');
  });
});
