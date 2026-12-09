import { partesNaClinica } from './fuso-clinica';

/** Hoje no fuso da clínica (não no do navegador), como `AAAA-MM-DD`. */
export function hojeISO(agora = new Date()): string {
  return partesNaClinica(agora).dia;
}
