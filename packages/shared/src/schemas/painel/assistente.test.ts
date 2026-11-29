import { describe, expect, it } from 'vitest';
import {
  perguntarAssistenteSchema,
  PERGUNTA_ASSISTENTE_MAXIMO,
  TITULO_CONVERSA_MAXIMO,
  tituloDaConversa,
} from './assistente';

describe('tituloDaConversa', () => {
  it('usa a pergunta, sem quebras de linha nem espaços repetidos', () => {
    expect(tituloDaConversa('  Quantos   agendamentos\nhoje? ')).toBe('Quantos agendamentos hoje?');
  });

  it('corta no tamanho máximo com reticências', () => {
    const titulo = tituloDaConversa('a'.repeat(200));
    expect(titulo).toHaveLength(TITULO_CONVERSA_MAXIMO);
    expect(titulo.endsWith('…')).toBe(true);
  });
});

describe('perguntarAssistenteSchema', () => {
  it('aceita pergunta com ou sem conversa', () => {
    expect(perguntarAssistenteSchema.safeParse({ pergunta: ' Oi ' }).data).toEqual({
      pergunta: 'Oi',
    });
    const conversaId = '00000000-0000-4000-8000-000000000001';
    expect(perguntarAssistenteSchema.safeParse({ conversaId, pergunta: 'Oi' }).success).toBe(true);
  });

  it('rejeita vazia, longa demais, conversa inválida e campo extra', () => {
    expect(perguntarAssistenteSchema.safeParse({ pergunta: '  ' }).error?.issues[0]?.message).toBe(
      'Pergunta é obrigatória.',
    );
    expect(
      perguntarAssistenteSchema.safeParse({ pergunta: 'x'.repeat(PERGUNTA_ASSISTENTE_MAXIMO + 1) })
        .success,
    ).toBe(false);
    expect(perguntarAssistenteSchema.safeParse({ conversaId: 'abc', pergunta: 'Oi' }).success).toBe(
      false,
    );
    expect(perguntarAssistenteSchema.safeParse({ pergunta: 'Oi', extra: 1 }).success).toBe(false);
  });
});
