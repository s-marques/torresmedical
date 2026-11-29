import type { ConversaAssistente } from '@torres/shared';

export type GrupoConversas = 'hoje' | 'ontem' | 'anteriores';

export interface ConversasDoGrupo {
  grupo: GrupoConversas;
  conversas: ConversaAssistente[];
}

const ORDEM: readonly GrupoConversas[] = ['hoje', 'ontem', 'anteriores'];

/** Dia local (meia-noite) de uma data. */
const inicioDoDia = (data: Date) => new Date(data.getFullYear(), data.getMonth(), data.getDate());

function grupoDaConversa(atualizadaEm: string, agora: Date): GrupoConversas {
  const dias = Math.round(
    (inicioDoDia(agora).getTime() - inicioDoDia(new Date(atualizadaEm)).getTime()) / 86_400_000,
  );
  if (dias <= 0) return 'hoje';
  return dias === 1 ? 'ontem' : 'anteriores';
}

/** Agrupa a lista lateral por dia da última mensagem, mantendo a ordem recebida. */
export function agruparConversas(
  conversas: readonly ConversaAssistente[],
  agora = new Date(),
): ConversasDoGrupo[] {
  return ORDEM.map((grupo) => ({
    grupo,
    conversas: conversas.filter((c) => grupoDaConversa(c.atualizadaEm, agora) === grupo),
  })).filter((g) => g.conversas.length > 0);
}
