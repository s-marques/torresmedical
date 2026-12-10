import type { ConversaAssistente } from '@torres/shared';
import { describe, expect, it } from 'vitest';
import { agruparConversas } from './agrupar-conversas';

// Brasília (UTC-3): 10:00 de 29/11/2026.

const AGORA = new Date('2026-11-29T13:00:00Z');

function conversa(id: string, iso: string): ConversaAssistente {
  return { id, titulo: id, criadaEm: iso, atualizadaEm: iso };
}

describe('agruparConversas', () => {
  it('separa em hoje, ontem e anteriores, mantendo a ordem e omitindo grupos vazios', () => {
    const grupos = agruparConversas(
      [
        conversa('a', '2026-11-29T12:00:00Z'),
        conversa('b', '2026-11-29T04:00:00Z'),
        conversa('c', '2026-11-29T02:00:00Z'),
        conversa('d', '2026-11-20T15:00:00Z'),
      ],
      AGORA,
    );

    expect(grupos.map((g) => [g.grupo, g.conversas.map((c) => c.id)])).toEqual([
      ['hoje', ['a', 'b']],
      ['ontem', ['c']],
      ['anteriores', ['d']],
    ]);
  });

  it('lista vazia não gera grupos', () => {
    expect(agruparConversas([], AGORA)).toEqual([]);
  });
});
