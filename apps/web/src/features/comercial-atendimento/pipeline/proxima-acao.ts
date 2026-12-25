import type { Negocio, RegrasFichaLead } from '@torres/shared';

export const PROXIMA_ACAO_VAZIA = {
  tipo: 'FOLLOW_UP' as const,
  titulo: '',
  data: '',
  hora: '',
  responsavelId: '',
};

/**
 * O formulário pede a próxima ação? Sim ao criar um negócio aberto e ao reabrir um sem atividade
 * pendente com responsável. A visita da prospecção ativa já agenda o follow-up sozinha, desde
 * que o negócio tenha responsável.
 */
export function exigeProximaAcao(
  dados: Record<string, unknown>,
  negocio: Negocio | undefined,
  regras: RegrasFichaLead | undefined,
): boolean {
  if ((dados.status ?? 'ABERTO') !== 'ABERTO') return false;
  if (negocio && (negocio.status === 'ABERTO' || negocio.proximaAtividade?.responsavelId)) {
    return false;
  }
  const visitaAgenda =
    Boolean(dados.origemClienteId) &&
    dados.origemClienteId === regras?.origemProspeccaoId &&
    Boolean(dados.dataVisita) &&
    dados.dataVisita !== negocio?.dataVisita;
  return !(visitaAgenda && dados.responsavelId);
}
