import { partesNaClinica } from '@/lib/fuso-clinica';

const dois = (n: number) => String(n).padStart(2, '0');

/** Data e hora (`AAAA-MM-DD`, `HH:MM`) de um instante ISO, no fuso da clínica. */
export function partesDataHora(iso: string): { data: string; hora: string } {
  const { dia, hora, minuto } = partesNaClinica(iso);
  return { data: dia, hora: `${dois(hora)}:${dois(minuto)}` };
}
