import { afterEach, describe, expect, it } from 'vitest';
import { definirFusoClinica } from '@/lib/fuso-clinica';
import { partesDataHora } from './partes-data-hora';

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

describe('partesDataHora (#367)', () => {
  it('lê data e hora no relógio da clínica, não no do navegador', () => {
    // 02:30Z = 23:30 de 19/11 em Brasília.
    expect(partesDataHora('2026-11-20T02:30:00.000Z')).toEqual({
      data: '2026-11-19',
      hora: '23:30',
    });
    definirFusoClinica('America/Noronha'); // UTC-2
    expect(partesDataHora('2026-11-20T02:30:00.000Z')).toEqual({
      data: '2026-11-20',
      hora: '00:30',
    });
    definirFusoClinica('America/Rio_Branco'); // UTC-5
    expect(partesDataHora('2026-11-20T02:30:00.000Z')).toEqual({
      data: '2026-11-19',
      hora: '21:30',
    });
  });
});
