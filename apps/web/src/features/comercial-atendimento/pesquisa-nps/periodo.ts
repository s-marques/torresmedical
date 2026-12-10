import { NPS_PERIODO_PADRAO_DIAS } from '@torres/shared';
import { hojeISO, somarDiasISO } from '@/lib/datas';
import { formatoDataClinica } from '@/lib/formatar';

/** Período inicial: De = hoje menos 30 dias, Até = hoje (dia da clínica). */
export function periodoPadrao(agora = new Date()): { de: string; ate: string } {
  const ate = hojeISO(agora);
  return { de: somarDiasISO(ate, -NPS_PERIODO_PADRAO_DIAS), ate };
}

export function formatarDataHora(valor: string): string {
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
