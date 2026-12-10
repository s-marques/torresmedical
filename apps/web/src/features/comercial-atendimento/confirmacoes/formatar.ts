import { formatoDataClinica } from '@/lib/formatar';
import { hojeISO } from '@/lib/datas';

/** `18/11/2026 20:00` (sem a vírgula do formato padrão), no fuso da clínica. */
export function formatarDataHoraCurta(valor: string): string {
  return formatoDataClinica({
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date(valor))
    .replace(',', '');
}

export function formatarHora(valor: string): string {
  return formatoDataClinica({ hour: '2-digit', minute: '2-digit' }).format(new Date(valor));
}

/** Hoje como `AAAA-MM-DD` no fuso da clínica (valor do `<input type="date">`). */
export function hojeIso(agora = new Date()): string {
  return hojeISO(agora);
}
