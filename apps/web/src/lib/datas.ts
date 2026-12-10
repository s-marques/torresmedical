import { partesNaClinica } from './fuso-clinica';

const DIA_MS = 86_400_000;

/** Hoje no fuso da clínica (não no do navegador), como `AAAA-MM-DD`. */
export function hojeISO(agora = new Date()): string {
  return partesNaClinica(agora).dia;
}

/** Mês de hoje no fuso da clínica, como `AAAA-MM`. */
export function mesAtualISO(agora = new Date()): string {
  return hojeISO(agora).slice(0, 7);
}

/** Dia do calendário `AAAA-MM-DD` como data UTC (meio-dia: nunca muda de dia por fuso). */
function utcDoDia(iso: string): Date {
  const [ano = 0, mes = 1, dia = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia, 12));
}

/** Soma (ou subtrai) dias a um `AAAA-MM-DD`, sem depender do fuso do navegador. */
export function somarDiasISO(iso: string, dias: number): string {
  return new Date(utcDoDia(iso).getTime() + dias * DIA_MS).toISOString().slice(0, 10);
}

/** Primeiro dia do mês de `iso` (`AAAA-MM-DD`). */
export function inicioDoMesISO(iso: string = hojeISO()): string {
  return `${iso.slice(0, 7)}-01`;
}

/** Último dia do mês de `iso` (`AAAA-MM-DD`). */
export function fimDoMesISO(iso: string = hojeISO()): string {
  const [ano = 0, mes = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
}

/** Soma (ou subtrai) meses a um `AAAA-MM`. */
export function somarMesesISO(mes: string, meses: number): string {
  const [ano = 0, m = 1] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano, m - 1 + meses, 1)).toISOString().slice(0, 7);
}
