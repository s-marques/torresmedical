export const NOTIFICADOR_REAJUSTE_CONTRATO = Symbol('NOTIFICADOR_REAJUSTE_CONTRATO');

/** Aviso "Contrato será reajustado em 30 dias". Só ids: o canal busca o contato do locatário. */
export interface AvisoReajusteContrato {
  contratoId: string;
  locatarioTipo: 'PROFISSIONAL' | 'CLIENTE';
  profissionalId: string | null;
  pacienteId: string | null;
  /** Data do reajuste (`AAAA-MM-DD`). */
  proximoReajusteEm: string;
  diasRestantes: number;
}

/**
 * Envia o aviso ao locatário. Devolve `true` quando o aviso foi entregue à fila/canal: só então
 * o contrato é marcado como avisado (uma vez por data de reajuste).
 */
export interface NotificadorReajusteContrato {
  avisar(aviso: AvisoReajusteContrato): Promise<boolean>;
}
