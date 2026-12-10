import { MENSAGEM_WHATSAPP_ROTULO_AUTOR, type MensagemWhatsappAutor } from '@torres/shared';
import { hojeISO, somarDiasISO } from '@/lib/datas';
import { formatoDataClinica } from '@/lib/formatar';
import { partesNaClinica } from '@/lib/fuso-clinica';

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** Dia da clínica (não o do navegador) como número de dias, para diferenças entre datas. */
function diaDaClinica(data: Date): number {
  return Date.parse(`${partesNaClinica(data).dia}T00:00:00Z`) / UM_DIA_MS;
}

/** `AAAA-MM-DD` do dia da clínica de um instante (chave para agrupar mensagens por dia). */
export function chaveDoDia(valor: Date | string): string {
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? '' : partesNaClinica(data).dia;
}

/**
 * Hora da conversa na lista, como no sistema atual: `18:29` (hoje), `Ontem`, `sex.` (até
 * 6 dias atrás) e `07/10` (mais antiga). Tudo no dia e no fuso da clínica.
 */
export function quandoDaConversa(data: Date, agora: Date = new Date()): string {
  const dias = diaDaClinica(agora) - diaDaClinica(data);
  if (dias <= 0) return horaDaMensagem(data);
  if (dias === 1) return 'Ontem';
  if (dias < 7) return formatoDataClinica({ weekday: 'short' }).format(data);
  return formatoDataClinica({ day: '2-digit', month: '2-digit' }).format(data);
}

/** Iniciais do avatar: `Maria Souza` → `MS`; sem nome, `?`. */
export function iniciais(nome: string | null): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  const [primeira, ...resto] = partes;
  if (!primeira) return '?';
  const ultima = resto.at(-1);
  return `${primeira.charAt(0)}${ultima?.charAt(0) ?? ''}`.toUpperCase();
}

/** Badge de não lidas: acima de 9 vira `9+`. */
export function textoNaoLidas(naoLidas: number): string {
  return naoLidas > 9 ? '9+' : String(naoLidas);
}

/** Período inicial do modal: os últimos 30 dias, como no print do sistema atual. */
export const DIAS_PERIODO_ANUNCIOS = 30;

export function periodoInicialAnuncios(hoje: Date = new Date()): { de: string; ate: string } {
  const ate = hojeISO(hoje);
  return { de: somarDiasISO(ate, -DIAS_PERIODO_ANUNCIOS), ate };
}

/** Horário do balão: `08:15`. */
export function horaDaMensagem(data: Date): string {
  return formatoDataClinica({ hour: '2-digit', minute: '2-digit' }).format(data);
}

/** Data de uma transferência: `25/09/2026`. */
export function dataDaMensagem(data: Date): string {
  return formatoDataClinica({ day: '2-digit', month: '2-digit', year: 'numeric' }).format(data);
}

/** Separador de dia da conversa: `Hoje` ou `25/09/2026`. */
export function rotuloDoDia(data: Date, agora: Date = new Date()): string {
  return diaDaClinica(data) === diaDaClinica(agora) ? 'Hoje' : dataDaMensagem(data);
}

/** Duração de áudio e vídeo: `47` → `0:47`, `125` → `2:05`. */
export function formatarDuracao(segundos: number): string {
  return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;
}

/** Quem escreveu, para a legenda do balão: nome do atendente ou o rótulo do autor. */
export function legendaDoAutor(autor: MensagemWhatsappAutor, autorNome: string | null): string {
  if (autor === 'CLIENTE') return 'Cliente';
  if (autor === 'ATENDENTE') return autorNome ?? 'Atendente';
  return MENSAGEM_WHATSAPP_ROTULO_AUTOR[autor];
}
