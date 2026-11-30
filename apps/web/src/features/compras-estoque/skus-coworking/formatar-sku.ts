import { formatoData } from '@/lib/i18n';

/** `AAAA-MM-DD` como data do calendário, no idioma do usuário (sem deslocar o fuso). */
export function formatarDia(dia: string | null): string {
  if (!dia) return '-';
  return formatoData({ dateStyle: 'short', timeZone: 'UTC' }).format(new Date(`${dia}T00:00:00Z`));
}

/** Hoje (`AAAA-MM-DD`) em UTC, para separar preço futuro de preço encerrado. */
export function hojeIso(): string {
  return new Date().toISOString().slice(0, 10);
}
