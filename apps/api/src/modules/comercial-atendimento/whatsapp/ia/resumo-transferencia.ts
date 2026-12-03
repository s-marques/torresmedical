import {
  ROTULO_INTENCAO_IA,
  ROTULO_MOTIVO_TRANSFERENCIA,
  type IntencaoIa,
  type MotivoTransferenciaIa,
} from '@torres/shared';

/** Últimas mensagens de texto que entram no resumo, e o tamanho máximo de cada uma. */
export const RESUMO_MENSAGENS = 6;
export const RESUMO_MENSAGEM_MAX = 200;

export interface MensagemDoResumo {
  autor: 'CLIENTE' | 'ASSISTENTE_VIRTUAL' | 'ATENDENTE' | 'CELULAR' | 'CAMPANHA' | 'SISTEMA';
  conteudo: string;
}

export interface DadosDoResumo {
  motivo: MotivoTransferenciaIa | null;
  intencao: IntencaoIa | null;
  profissionalDesejado: string | null;
  servico: string | null;
  /** Em ordem cronológica. */
  mensagens: readonly MensagemDoResumo[];
}

const QUEM: Record<MensagemDoResumo['autor'], string> = {
  CLIENTE: 'Cliente',
  ASSISTENTE_VIRTUAL: 'Assistente virtual',
  ATENDENTE: 'Atendente',
  CELULAR: 'Clínica (celular)',
  CAMPANHA: 'Campanha',
  SISTEMA: 'Sistema',
};

function cortar(texto: string): string {
  const limpo = texto.replaceAll(/\s+/g, ' ').trim();
  return limpo.length > RESUMO_MENSAGEM_MAX ? `${limpo.slice(0, RESUMO_MENSAGEM_MAX - 1)}…` : limpo;
}

/**
 * Resumo que a IA deixa para a recepção ao transferir a conversa (issue #176): motivo, intenção
 * detectada, dados coletados e as últimas mensagens. Montado por regra, sem chamar o modelo, para
 * existir mesmo quando a IA está indisponível. O texto fica em `observacaoBot` (nunca em log).
 */
export function montarResumoTransferencia(dados: DadosDoResumo): string {
  const linhas: string[] = [];
  if (dados.motivo)
    linhas.push(`Motivo da transferência: ${ROTULO_MOTIVO_TRANSFERENCIA[dados.motivo]}.`);
  if (dados.intencao) linhas.push(`Intenção detectada: ${ROTULO_INTENCAO_IA[dados.intencao]}.`);
  if (dados.profissionalDesejado)
    linhas.push(`Profissional desejado: ${dados.profissionalDesejado}.`);
  if (dados.servico) linhas.push(`Serviço: ${dados.servico}.`);
  const recentes = dados.mensagens
    .filter((m) => m.autor !== 'SISTEMA' && m.conteudo.trim() !== '')
    .slice(-RESUMO_MENSAGENS);
  if (recentes.length > 0) {
    linhas.push('Últimas mensagens:');
    for (const m of recentes) linhas.push(`- ${QUEM[m.autor]}: ${cortar(m.conteudo)}`);
  }
  return linhas.join('\n');
}
