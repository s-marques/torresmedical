import type { ConversaAssistente } from '@torres/shared';
import { describe, expect, it } from 'vitest';
import { agruparConversas } from './agrupar-conversas';

const AGORA = new Date(2026, 10, 29, 10, 0);

function conversa(id: string, atualizadaEm: Date): ConversaAssistente {
  const iso = atualizadaEm.toISOString();
  return { id, titulo: id, criadaEm: iso, atualizadaEm: iso };
}

describe('agruparConversas', () => {
  it('separa em hoje, ontem e anteriores, mantendo a ordem e omitindo grupos vazios', () => {
    const grupos = agruparConversas(
      [
        conversa('a', new Date(2026, 10, 29, 9, 0)),
        conversa('b', new Date(2026, 10, 29, 1, 0)),
        conversa('c', new Date(2026, 10, 28, 23, 0)),
        conversa('d', new Date(2026, 10, 20, 12, 0)),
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
