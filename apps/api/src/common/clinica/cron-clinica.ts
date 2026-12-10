import { SetMetadata } from '@nestjs/common';
import { CronTime } from 'cron';

export const CRON_CLINICA = 'torres:cron-clinica';

export interface CronClinicaOpcoes {
  /** Expressão cron, lida no relógio da clínica (ex.: `0 6 * * *` = 6h no fuso da clínica). */
  expressao: string;
  /** Nome do job no `SchedulerRegistry`. */
  nome: string;
}

/**
 * Agenda o método no **fuso da clínica** (issue #366). Substitui o `@Cron(..., { timeZone })`, que
 * fixa o fuso na anotação: o `AgendadorClinicaService` cria o job com `fusoClinica()` na subida da
 * API e o reagenda quando o fuso é trocado em Minha Empresa, sem reiniciar.
 */
export const CronClinica = (expressao: string, nome: string): MethodDecorator =>
  SetMetadata<string, CronClinicaOpcoes>(CRON_CLINICA, { expressao, nome });

/** Próximo disparo da expressão, no relógio do fuso informado, depois de `aPartirDe`. */
export function proximoDisparo(expressao: string, fuso: string, aPartirDe = new Date()): Date {
  return new CronTime(expressao, fuso).getNextDateFrom(aPartirDe, fuso).toJSDate();
}
