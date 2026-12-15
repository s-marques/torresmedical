import { FUSO_HORARIO_PADRAO, fusoHorarioValido } from '@torres/shared';

/**
 * Fuso horário da clínica (issue #364). Vem da sessão (a empresa o define em Minha Empresa) e vale
 * para datas e horas de agendamentos, em qualquer computador, em vez do fuso do navegador.
 */
let atual: string = FUSO_HORARIO_PADRAO;

export function fusoClinica(): string {
  return atual;
}

/** Troca o fuso da clínica. Valor fora da lista aceita é ignorado. */
export function definirFusoClinica(fuso: string): void {
  if (fusoHorarioValido(fuso)) atual = fuso;
}

export interface PartesNaClinica {
  /** `AAAA-MM-DD`. */
  dia: string;
  hora: number;
  minuto: number;
}

const formatadores = new Map<string, Intl.DateTimeFormat>();

function formatador(timeZone: string): Intl.DateTimeFormat {
  let formato = formatadores.get(timeZone);
  if (!formato) {
    formato = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formatadores.set(timeZone, formato);
  }
  return formato;
}

/** Dia, hora e minuto de um instante no relógio da clínica. */
export function partesNaClinica(instante: Date | string | number): PartesNaClinica {
  const partes: Record<string, string> = {};
  for (const parte of formatador(atual).formatToParts(new Date(instante))) {
    partes[parte.type] = parte.value;
  }
  return {
    dia: `${partes.year}-${partes.month}-${partes.day}`,
    hora: Number(partes.hour),
    minuto: Number(partes.minute),
  };
}

/** Primeiro e último dia do mês atual no relógio da clínica (`AAAA-MM-DD`). */
export function mesAtualDaClinica(agora: Date = new Date()): { de: string; ate: string } {
  const { dia } = partesNaClinica(agora);
  const [ano = 0, mes = 0] = dia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const prefixo = dia.slice(0, 8);
  return { de: `${prefixo}01`, ate: `${prefixo}${String(ultimo).padStart(2, '0')}` };
}
