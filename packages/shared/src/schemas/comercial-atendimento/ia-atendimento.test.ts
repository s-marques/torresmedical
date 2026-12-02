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
      agenda: null,
    });
  });

  it('agenda (#175): lê o pedido e descarta o que vier fora do formato, sem invalidar a resposta', () => {
    const base = { intencao: 'AGENDAR', resposta: '', sabeResponder: true };
    expect(
      respostaIaSchema.parse({
        ...base,
        agenda: { profissional: ' P1 ', tipo: 'T2', data: '2026-12-10', periodo: 'TARDE' },
      }).agenda,
    ).toEqual({
      profissional: 'P1',
      tipo: 'T2',
      data: '2026-12-10',
      periodo: 'TARDE',
      opcao: null,
      respostaAOferta: null,
    });
    expect(
      respostaIaSchema.parse({
        ...base,
        agenda: { data: 'amanhã', periodo: 'MADRUGADA', opcao: 0, respostaAOferta: 'TALVEZ' },
      }).agenda,
    ).toMatchObject({ data: null, periodo: null, opcao: null, respostaAOferta: null });
    expect(
      respostaIaSchema.parse({ ...base, agenda: { opcao: 2, respostaAOferta: 'ACEITA' } }).agenda,
    ).toMatchObject({ opcao: 2, respostaAOferta: 'ACEITA' });
    // Campo inventado dentro da agenda invalida a resposta (vai para a recepção).
    expect(respostaIaSchema.safeParse({ ...base, agenda: { horario: '09:00' } }).success).toBe(
      false,
    );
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
