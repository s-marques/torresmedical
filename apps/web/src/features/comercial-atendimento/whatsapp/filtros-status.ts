import type { ContadoresConversasWhatsapp, ConversaWhatsappStatus } from '@torres/shared';
import type { TomStatus } from '@/components/shared/StatusBadge';

/**
 * Chips de status da lista. "Alertas" (#176) lista as conversas que aguardam a recepção além
 * do limite configurado (`semResposta`), seja qual for o status.
 */
export const FILTROS_STATUS = [
  { valor: 'bot', rotulo: 'Bot', contador: 'BOT' },
  { valor: 'aguardando', rotulo: 'Aguardando', contador: 'AGUARDANDO' },
  { valor: 'em-atendimento', rotulo: 'Em Atendimento', contador: 'EM_ATENDIMENTO' },
  { valor: 'alertas', rotulo: 'Alertas', contador: 'semResposta' },
  { valor: 'finalizada', rotulo: 'Finalizada', contador: 'FINALIZADA' },
] as const satisfies readonly {
  valor: string;
  rotulo: string;
  contador: keyof ContadoresConversasWhatsapp | null;
}[];

export type FiltroStatusConversa = (typeof FILTROS_STATUS)[number]['valor'];

/** Chip que lista as conversas do status. */
export function filtroDoStatus(status: ConversaWhatsappStatus): FiltroStatusConversa {
  return FILTROS_STATUS.find(({ contador }) => contador === status)?.valor ?? 'aguardando';
}

/** Cor da badge de status da conversa (lista e cabeçalho do painel). */
export const TOM_STATUS: Readonly<Record<ConversaWhatsappStatus, TomStatus>> = {
  BOT: 'destaque',
  AGUARDANDO: 'alerta',
  EM_ATENDIMENTO: 'info',
  FINALIZADA: 'neutro',
};
