import { hojeEmSaoPaulo } from '../../src/modules/gestao-profissionais/salas/data-local';

/**
 * Dia (`AAAA-MM-DD`) daqui a `dias` dias, contado a partir de "hoje" no fuso da clínica. Os
 * serviços calculam "hoje" nesse fuso; um teste que use o dia em UTC erra por 1 entre 21h e
 * meia-noite em São Paulo (00h e 03h UTC).
 */
export function diaDaClinica(dias = 0, agora = new Date()): string {
  const data = new Date(`${hojeEmSaoPaulo(agora)}T00:00:00.000Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

/** Meia-noite UTC do dia retornado por `diaDaClinica` (formato das colunas `DATE`). */
export function dataDaClinica(dias = 0, agora = new Date()): Date {
  return new Date(`${diaDaClinica(dias, agora)}T00:00:00.000Z`);
}
