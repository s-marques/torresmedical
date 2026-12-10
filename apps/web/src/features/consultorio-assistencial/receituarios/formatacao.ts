import {
  formatarNumeracaoBloco,
  RECEITUARIO_TIPO_ROTULOS,
  type ReceituarioBloco,
} from '@torres/shared';
import { hojeISO } from '@/lib/datas';

/** Data de hoje (`AAAA-MM-DD`) no fuso da clínica: o modal abre com hoje. */
export function hojeLocal(agora = new Date()): string {
  return hojeISO(agora);
}

/** Ex.: "Amarela (A) · 000001 - 000020 · Dr. Fulano (5/20)". */
export function rotuloBloco(bloco: ReceituarioBloco): string {
  return [
    RECEITUARIO_TIPO_ROTULOS[bloco.tipo],
    formatarNumeracaoBloco(bloco),
    `${bloco.profissionalNome ?? 'Sem médico'} (${bloco.usados}/${bloco.total})`,
  ].join(' · ');
}
