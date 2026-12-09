import { afterEach, describe, expect, it } from 'vitest';
import { hojeISO } from './datas';
import { definirFusoClinica, fusoClinica, partesNaClinica } from './fuso-clinica';

/** 11:00 em Brasília (UTC-3) = 14:00Z = 10:00 em Cuiabá (UTC-4). */
const INSTANTE = '2026-12-10T14:00:00.000Z';

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

describe('fuso da clínica no front', () => {
  it('o padrão é America/Sao_Paulo', () => {
    expect(fusoClinica()).toBe('America/Sao_Paulo');
  });

  it('lê o instante no relógio da clínica, não no do navegador', () => {
    expect(partesNaClinica(INSTANTE)).toEqual({ dia: '2026-12-10', hora: 11, minuto: 0 });
    definirFusoClinica('America/Cuiaba');
    expect(partesNaClinica(INSTANTE)).toEqual({ dia: '2026-12-10', hora: 10, minuto: 0 });
  });

  it('a meia-noite é 00 (e não 24) e o dia vira junto', () => {
    expect(partesNaClinica('2026-12-10T03:00:00.000Z')).toEqual({
      dia: '2026-12-10',
      hora: 0,
      minuto: 0,
    });
    expect(partesNaClinica('2026-12-10T02:59:00.000Z')).toEqual({
      dia: '2026-12-09',
      hora: 23,
      minuto: 59,
    });
  });

  it('ignora fuso fora da lista aceita', () => {
    definirFusoClinica('Mars/Base');
    expect(fusoClinica()).toBe('America/Sao_Paulo');
  });

  it('"hoje" é o dia da clínica: perto da meia-noite pode diferir do dia em UTC', () => {
    const duasDaManhaUtc = new Date('2026-12-10T02:30:00.000Z');
    expect(hojeISO(duasDaManhaUtc)).toBe('2026-12-09');
    definirFusoClinica('America/Noronha'); // UTC-2: 00:30 do dia 10
    expect(hojeISO(duasDaManhaUtc)).toBe('2026-12-10');
  });
});
