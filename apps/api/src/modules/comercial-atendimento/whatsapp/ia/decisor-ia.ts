import {
  INTENCOES_DE_AGENDA,
  MENSAGEM_PROTOCOLO_RISCO,
  MENSAGEM_TRANSFERENCIA,
  type DecisaoIa,
  type IntencaoIa,
  type MotivoTransferenciaIa,
  type RespostaIa,
} from '@torres/shared';

export interface DecisaoDoAtendimento {
  decisao: DecisaoIa;
  intencao: IntencaoIa;
  motivoTransferencia: MotivoTransferenciaIa | null;
  /** Texto a enviar à pessoa. Vazio quando não há o que dizer (ex.: número em bypass). */
  texto: string | null;
  /** A conversa sai do bot e vai para a fila da recepção. */
  transferir: boolean;
  /** Profissional interessado em locação: vira negócio no pipeline. */
  criarLead: boolean;
  profissionalDesejado: string | null;
  servico: string | null;
  /** Agendamento criado, remarcado ou cancelado pela agenda automática (#175). */
  agendamentoId?: string | null;
}

/**
 * Transforma a análise do modelo na ação do motor. Regras da issue #174: sem resposta segura a IA
 * não inventa e transfere; risco clínico segue o protocolo e transfere. Agendar, remarcar e
 * cancelar passam antes pela agenda automática (#175); se chegarem aqui, vão para a recepção.
 */
export function decidir(resposta: RespostaIa): DecisaoDoAtendimento {
  const base = {
    intencao: resposta.intencao,
    criarLead: resposta.intencao === 'LEAD_PROFISSIONAL',
    profissionalDesejado: resposta.profissionalDesejado,
    servico: resposta.servico,
  };

  if (resposta.risco || resposta.intencao === 'RISCO_CLINICO') {
    return {
      ...base,
      intencao: 'RISCO_CLINICO',
      decisao: 'RISCO',
      motivoTransferencia: 'RISCO_CLINICO',
      texto: MENSAGEM_PROTOCOLO_RISCO,
      transferir: true,
      criarLead: false,
    };
  }
  if (!resposta.sabeResponder || !resposta.resposta) {
    return {
      ...base,
      decisao: 'TRANSFERIU',
      motivoTransferencia: 'SEM_RESPOSTA_NA_BASE',
      texto: MENSAGEM_TRANSFERENCIA,
      transferir: true,
    };
  }
  if (INTENCOES_DE_AGENDA.includes(resposta.intencao)) {
    return {
      ...base,
      decisao: 'TRANSFERIU',
      motivoTransferencia: 'PEDIDO_DE_AGENDA',
      texto: resposta.resposta,
      transferir: true,
    };
  }
  return {
    ...base,
    decisao: 'RESPONDEU',
    motivoTransferencia: null,
    texto: resposta.resposta,
    transferir: false,
  };
}

/** Decisão sem passar pelo modelo (risco por palavra, bypass, mídia, IA fora do ar). */
export function decisaoDireta(
  decisao: DecisaoIa,
  motivo: MotivoTransferenciaIa,
  texto: string | null,
  intencao: IntencaoIa = 'OUTRO',
): DecisaoDoAtendimento {
  return {
    decisao,
    intencao,
    motivoTransferencia: motivo,
    texto,
    transferir: true,
    criarLead: false,
    profissionalDesejado: null,
    servico: null,
  };
}
