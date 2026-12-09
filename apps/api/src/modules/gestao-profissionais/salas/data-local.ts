import { formatadorNoFuso } from '../../../common/clinica/fuso-clinica';

const DIA = formatadorNoFuso((timeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone }));

/** Hoje no fuso da clínica, como `AAAA-MM-DD`. */
export function hojeEmSaoPaulo(agora = new Date()): string {
  return DIA().format(agora);
}
