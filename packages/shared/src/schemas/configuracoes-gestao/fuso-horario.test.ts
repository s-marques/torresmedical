import { describe, expect, it } from 'vitest';
import { empresaInputSchema } from './empresa';
import {
  chaveFusoHorario,
  FUSO_HORARIO_PADRAO,
  fusoHorarioSchema,
  fusoHorarioValido,
  FUSOS_HORARIOS,
} from './fuso-horario';

const EMPRESA_MINIMA = { nome: 'Clínica Teste', documento: '11222333000181' };

describe('fuso horário da clínica', () => {
  it('o padrão está na lista aceita', () => {
    expect(FUSOS_HORARIOS).toContain(FUSO_HORARIO_PADRAO);
  });

  it('aceita os fusos do Brasil e recusa o resto', () => {
    expect(fusoHorarioSchema.safeParse('America/Cuiaba').success).toBe(true);
    expect(fusoHorarioSchema.safeParse('America/Sao_Paulo').success).toBe(true);
    expect(fusoHorarioSchema.safeParse('Europe/Lisbon').success).toBe(false);
    expect(fusoHorarioSchema.safeParse('').success).toBe(false);
    expect(fusoHorarioValido('America/Manaus')).toBe(true);
    expect(fusoHorarioValido('UTC')).toBe(false);
    expect(fusoHorarioValido(undefined)).toBe(false);
  });

  it('cada fuso da lista é reconhecido pelo Intl', () => {
    for (const fuso of FUSOS_HORARIOS) {
      expect(() => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso })).not.toThrow();
    }
  });

  it('a chave de tradução troca a barra', () => {
    expect(chaveFusoHorario('America/Sao_Paulo')).toBe('America_Sao_Paulo');
  });

  it('a empresa aceita o fuso e, sem ele, mantém o atual (campo opcional)', () => {
    const com = empresaInputSchema.parse({ ...EMPRESA_MINIMA, fusoHorario: 'America/Cuiaba' });
    expect(com.fusoHorario).toBe('America/Cuiaba');
    const sem = empresaInputSchema.parse(EMPRESA_MINIMA);
    expect(sem.fusoHorario).toBeUndefined();
  });

  it('a empresa recusa fuso fora da lista, com mensagem em português', () => {
    const resultado = empresaInputSchema.safeParse({ ...EMPRESA_MINIMA, fusoHorario: 'Mars/Base' });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]?.message).toBe('Fuso horário inválido');
  });
});
