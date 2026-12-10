import { formatoData } from '@/lib/i18n';

const DATA: Intl.DateTimeFormatOptions = { dateStyle: 'short' };
const DATA_HORA: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };
/** `AAAA-MM-DD`, ou a meia-noite UTC exata (`...T00:00:00.000Z`), que a API usa para colunas só-dia. */
const SO_DATA = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/;

/**
 * `Intl.DateTimeFormat` do idioma atual no **fuso da clínica** (issue #367), não no do navegador.
 * Para instantes (data/hora). Dias do calendário (`AAAA-MM-DD`) usam `formatoDia`.
 */
export function formatoDataClinica(opcoes: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return formatoData(opcoes);
}

/** Formato para um dia do calendário (`AAAA-MM-DD` lido em UTC): o dia nunca se desloca por fuso. */
export function formatoDia(opcoes: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return formatoData({ ...opcoes, timeZone: 'UTC' });
}

/** Data da API para exibição no idioma do usuário (`31/10/2026` em português). "-" quando vazia ou inválida. */
export function formatarData(valor: string | null | undefined): string {
  if (!valor) return '-';
  const dia = SO_DATA.exec(valor)?.[1];
  if (dia) return formatoDia(DATA).format(new Date(`${dia}T12:00:00Z`));
  return formatarInstante(DATA, valor);
}

/** Data/hora ISO da API para exibição (`31/10/2026, 14:03`), no fuso da clínica. */
export function formatarDataHora(valor: string | null | undefined): string {
  if (!valor) return '-';
  return formatarInstante(DATA_HORA, valor);
}

/** Hora (`14:03`) de um instante ISO, no fuso da clínica. */
export function formatarHora(valor: string | Date | null | undefined): string {
  if (!valor) return '-';
  return formatarInstante({ hour: '2-digit', minute: '2-digit' }, valor);
}

function formatarInstante(opcoes: Intl.DateTimeFormatOptions, valor: string | Date): string {
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? '-' : formatoDataClinica(opcoes).format(data);
}

/** Iniciais do primeiro e do último nome: "Ana Maria Souza" → "AS". */
export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  const primeira = partes[0]?.[0] ?? '';
  const ultima = partes.length > 1 ? (partes.at(-1)?.[0] ?? '') : '';
  return `${primeira}${ultima}`.toUpperCase() || '?';
}
