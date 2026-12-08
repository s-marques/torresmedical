import type { AgendamentoStatus } from '@torres/shared';

/**
 * Cores do status na etiqueta do cartão, no detalhe e na legenda: Agendado azul, Confirmado verde,
 * Check-in roxo, Cancelado vermelho, Reagendar laranja. O fundo do cartão é a cor do profissional.
 */
export const COR_STATUS: Record<AgendamentoStatus, { ponto: string; pilula: string }> = {
  AGENDADO: { ponto: 'bg-blue-500', pilula: 'bg-blue-500 text-white' },
  CONFIRMADO: { ponto: 'bg-emerald-500', pilula: 'bg-emerald-500 text-white' },
  CHECK_IN: { ponto: 'bg-purple-500', pilula: 'bg-purple-500 text-white' },
  CANCELADO: { ponto: 'bg-red-500', pilula: 'bg-red-500 text-white' },
  REAGENDAR: { ponto: 'bg-orange-500', pilula: 'bg-orange-500 text-white' },
  ATENDIDO: { ponto: 'bg-slate-500', pilula: 'bg-slate-500 text-white' },
  FALTOU: { ponto: 'bg-amber-500', pilula: 'bg-amber-500 text-white' },
  // Status da tela Atendimento Médico (#38).
  AGUARDANDO: { ponto: 'bg-cyan-500', pilula: 'bg-cyan-500 text-white' },
  EM_ATENDIMENTO: { ponto: 'bg-indigo-500', pilula: 'bg-indigo-500 text-white' },
};
