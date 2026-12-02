import { describe, expect, it } from 'vitest';
import {
  agenteCondicaoSchema,
  avaliarCondicaoAgente,
  operadoresDoCampo,
  type AgenteCondicao,
} from './agente-regra-condicao';

function condicao(operador: 'AND' | 'OR', ...regras: AgenteCondicao['regras']): AgenteCondicao {
  return { operador, regras };
}

describe('schema da condição', () => {
  it('aceita o formato do legado', () => {
    const r = agenteCondicaoSchema.safeParse(
      condicao(
        'AND',
        { campo: 'resposta_contem', op: 'regex', valor: '\\b(\\d{1,2}h)\\b' },
        { campo: 'tool_name', op: '!=', valor: 'consultar_horarios' },
        { campo: 'nome_paciente', op: 'is_null', valor: null },
        { campo: 'hora_agendamento', op: '>=', valor: 18 },
      ),
    );
    expect(r.success).toBe(true);
  });

  it.each([
    [{ campo: 'inexistente', op: 'contains', valor: 'x' }, 'campo'],
    [{ campo: 'resposta_contem', op: '==', valor: 'x' }, 'op'],
    [{ campo: 'resposta_contem', op: '<', valor: 1 }, 'op'],
    [{ campo: 'dia_semana', op: 'contains', valor: 'x' }, 'op'],
    [{ campo: 'resposta_contem', op: 'contains', valor: '' }, 'valor'],
    [{ campo: 'resposta_contem', op: 'regex', valor: '(' }, 'valor'],
    [{ campo: 'resposta_tamanho', op: '>', valor: '600' }, 'valor'],
    [{ campo: 'tool_name', op: 'is_null', valor: 'x' }, 'valor'],
  ])('rejeita regra inválida %j', (regra, caminho) => {
    const r = agenteCondicaoSchema.safeParse({ operador: 'AND', regras: [regra] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path.at(-1)).toBe(caminho);
  });

  it('rejeita operador desconhecido e condição sem regras', () => {
    expect(agenteCondicaoSchema.safeParse({ operador: 'XOR', regras: [] }).success).toBe(false);
    expect(agenteCondicaoSchema.safeParse({ operador: 'OR', regras: [] }).success).toBe(false);
  });

  it('operadores por tipo de campo', () => {
    expect(operadoresDoCampo('tool_name')).toContain('is_null');
    expect(operadoresDoCampo('dia_semana')).toEqual(['<', '>', '>=']);
  });
});

describe('avaliarCondicaoAgente', () => {
  it('AND exige todas as regras (nao_inventar_horarios)', () => {
    const c = condicao(
      'AND',
      { campo: 'resposta_contem', op: 'regex', valor: '\\b(\\d{1,2}h|\\d{1,2}:\\d{2})\\b' },
      { campo: 'tool_name', op: '!=', valor: 'consultar_horarios' },
    );
    expect(avaliarCondicaoAgente(c, { respostaContem: 'Tenho 14:30', toolName: null })).toBe(true);
    expect(
      avaliarCondicaoAgente(c, { respostaContem: 'Tenho 14:30', toolName: 'consultar_horarios' }),
    ).toBe(false);
    expect(avaliarCondicaoAgente(c, { respostaContem: 'Olá', toolName: null })).toBe(false);
  });

  it('OR basta uma regra (horário de funcionamento)', () => {
    const c = condicao(
      'OR',
      { campo: 'hora_agendamento', op: '<', valor: 8 },
      { campo: 'hora_agendamento', op: '>=', valor: 18 },
    );
    expect(avaliarCondicaoAgente(c, { horaAgendamento: 7 })).toBe(true);
    expect(avaliarCondicaoAgente(c, { horaAgendamento: 18 })).toBe(true);
    expect(avaliarCondicaoAgente(c, { horaAgendamento: 10 })).toBe(false);
    expect(avaliarCondicaoAgente(c, {})).toBe(false);
  });

  it('is_null, contains e not_contains', () => {
    const semFerramenta = condicao(
      'AND',
      { campo: 'resposta_contem', op: 'contains', valor: 'CPF' },
      { campo: 'tool_name', op: 'is_null', valor: null },
    );
    expect(avaliarCondicaoAgente(semFerramenta, { respostaContem: 'Informe o CPF' })).toBe(true);
    expect(
      avaliarCondicaoAgente(semFerramenta, { respostaContem: 'Informe o CPF', toolName: 'x' }),
    ).toBe(false);
    const semConfirmacao = condicao('AND', {
      campo: 'resposta_contem',
      op: 'not_contains',
      valor: 'sim',
    });
    expect(avaliarCondicaoAgente(semConfirmacao, { respostaContem: 'talvez' })).toBe(true);
    expect(avaliarCondicaoAgente(semConfirmacao, { respostaContem: 'sim' })).toBe(false);
    expect(avaliarCondicaoAgente(semConfirmacao, {})).toBe(false);
  });

  it('comparações numéricas e condição vazia', () => {
    const longa = condicao('AND', { campo: 'resposta_tamanho', op: '>', valor: 600 });
    expect(avaliarCondicaoAgente(longa, { respostaTamanho: 601 })).toBe(true);
    expect(avaliarCondicaoAgente(longa, { respostaTamanho: 600 })).toBe(false);
    expect(avaliarCondicaoAgente({ operador: 'AND', regras: [] }, {})).toBe(false);
  });
});
