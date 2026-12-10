import { afterEach, describe, expect, it } from 'vitest';
import { definirFusoClinica } from './fuso-clinica';
import { formatarData, formatarDataHora, formatarHora } from './formatar';

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

/** 11:00 em Brasília (UTC-3) = 14:00Z = 10:00 em Cuiabá (UTC-4). */
const INSTANTE = '2026-12-10T14:00:00.000Z';

describe('formatar', () => {
  it('formata a data do calendário sem mudar o dia', () => {
    expect(formatarData('2026-10-31')).toBe('31/10/2026');
  });

  it('formata data/hora ISO no fuso da clínica', () => {
    expect(formatarDataHora('2026-10-31T17:03:00.000Z')).toBe('31/10/2026, 14:03');
  });

  it('data/hora e hora seguem o fuso da clínica, não o do navegador', () => {
    expect(formatarDataHora(INSTANTE)).toBe('10/12/2026, 11:00');
    expect(formatarHora(INSTANTE)).toBe('11:00');
    definirFusoClinica('America/Cuiaba');
    expect(formatarDataHora(INSTANTE)).toBe('10/12/2026, 10:00');
    expect(formatarHora(INSTANTE)).toBe('10:00');
  });

  it('o dia vira junto com o fuso da clínica', () => {
    // 02:30Z = 23:30 de 09/12 em Brasília; já é 00:30 de 10/12 em Noronha (UTC-2).
    expect(formatarDataHora('2026-12-10T02:30:00.000Z')).toBe('09/12/2026, 23:30');
    expect(formatarData('2026-12-10T02:30:00.000Z')).toBe('09/12/2026');
    definirFusoClinica('America/Noronha');
    expect(formatarData('2026-12-10T02:30:00.000Z')).toBe('10/12/2026');
  });

  it('dia do calendário não se desloca em nenhum fuso', () => {
    for (const fuso of [
      'America/Sao_Paulo',
      'America/Noronha',
      'America/Rio_Branco',
      'America/Cuiaba',
    ]) {
      definirFusoClinica(fuso);
      expect(formatarData('2026-12-10')).toBe('10/12/2026');
      // Coluna só-dia serializada como meia-noite UTC também é dia de calendário.
      expect(formatarData('2026-12-10T00:00:00.000Z')).toBe('10/12/2026');
    }
  });

  it('usa "-" para vazio ou inválido', () => {
    expect(formatarData(null)).toBe('-');
    expect(formatarDataHora('x')).toBe('-');
    expect(formatarHora(undefined)).toBe('-');
    expect(formatarData('x')).toBe('-');
  });
});
