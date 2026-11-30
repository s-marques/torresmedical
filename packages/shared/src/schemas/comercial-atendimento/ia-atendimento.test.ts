import { describe, expect, it } from 'vitest';
import { INTENCOES_DE_AGENDA, INTENCOES_IA, respostaIaSchema } from './ia-atendimento';

describe('respostaIaSchema', () => {
  it('aceita a resposta completa e normaliza vazios para null', () => {
    const resposta = respostaIaSchema.parse({
      intencao: 'VALORES',
      resposta: '  O valor está na tabela.  ',
      sabeResponder: true,
      servico: '',
    });
    expect(resposta).toEqual({
      intencao: 'VALORES',
      resposta: 'O valor está na tabela.',
      sabeResponder: true,
      risco: false,
      profissionalDesejado: null,
      servico: null,
    });
  });

  it('rejeita intenção desconhecida, campo extra e resposta grande demais', () => {
    const base = { intencao: 'OUTRO', resposta: 'ok', sabeResponder: true };
    expect(respostaIaSchema.safeParse({ ...base, intencao: 'DIAGNOSTICAR' }).success).toBe(false);
    expect(respostaIaSchema.safeParse({ ...base, receita: 'x' }).success).toBe(false);
    expect(respostaIaSchema.safeParse({ ...base, resposta: 'a'.repeat(1001) }).success).toBe(false);
    expect(respostaIaSchema.safeParse({ ...base, sabeResponder: 'sim' }).success).toBe(false);
  });

  it('as intenções de agenda existem na lista de intenções', () => {
    for (const intencao of INTENCOES_DE_AGENDA) expect(INTENCOES_IA).toContain(intencao);
  });
});
