import type { ConversaAssistente } from '@torres/shared';
import { partesNaClinica } from '@/lib/fuso-clinica';

export type GrupoConversas = 'hoje' | 'ontem' | 'anteriores';

export interface ConversasDoGrupo {
  grupo: GrupoConversas;
  conversas: ConversaAssistente[];
}

const ORDEM: readonly GrupoConversas[] = ['hoje', 'ontem', 'anteriores'];

/** Dia da clínica (não o do navegador) como número de dias. */
const diaDaClinica = (data: Date) =>
  Date.parse(`${partesNaClinica(data).dia}T00:00:00Z`) / 86_400_000;

function grupoDaConversa(atualizadaEm: string, agora: Date): GrupoConversas {
  const dias = diaDaClinica(agora) - diaDaClinica(new Date(atualizadaEm));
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
