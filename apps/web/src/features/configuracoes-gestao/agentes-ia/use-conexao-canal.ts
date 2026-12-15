import { conexaoCanalWhatsappSchema, type ConexaoCanalWhatsapp } from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { CHAVE_CANAIS_WHATSAPP, URL_CANAIS_WHATSAPP } from './use-canais-whatsapp';

/** Intervalo da consulta do status com o modal aberto (decisão do dev, #375). */
export const CONEXAO_CONSULTA_MS = 3000;

/** A consulta para quando o número conecta ou quando o QR foi lido por outro número. */
export function conexaoEncerrada(conexao: ConexaoCanalWhatsapp | undefined): boolean {
  return !!conexao && (conexao.status === 'CONECTADO' || conexao.numeroDiferente);
}

function chaveConexao(canalId: string, rodada: number) {
  return ['conexao-canal-whatsapp', canalId, rodada] as const;
}

/**
 * `POST /:id/conectar`: cria a instância no provedor (se preciso) e devolve o primeiro QR Code.
 * O resultado vira o dado inicial da consulta da mesma `rodada` (uma por "Gerar novo QR Code").
 */
export function useConectarCanal(canalId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (_rodada: number) =>
      apiFetch(`${URL_CANAIS_WHATSAPP}/${canalId}/conectar`, {
        method: 'POST',
        schema: conexaoCanalWhatsappSchema,
      }),
    onSuccess: (conexao, rodada) =>
      queryClient.setQueryData(chaveConexao(canalId, rodada), conexao),
  });
}

/**
 * `GET /:id/conexao` a cada ~3 s, depois do `conectar`, até conectar ou até o QR ser lido por
 * outro número. Para também no erro: o toast global avisa e o modal oferece "Tentar de novo".
 */
export function useConsultaConexaoCanal(canalId: string, rodada: number, ativa: boolean) {
  return useQuery({
    queryKey: chaveConexao(canalId, rodada),
    queryFn: ({ signal }) =>
      apiFetch(`${URL_CANAIS_WHATSAPP}/${canalId}/conexao`, {
        schema: conexaoCanalWhatsappSchema,
        signal,
      }),
    enabled: ativa,
    // O dado do `conectar` acabou de chegar: a primeira consulta espera o intervalo.
    staleTime: CONEXAO_CONSULTA_MS - 500,
    refetchInterval: (query) =>
      query.state.status === 'error' || conexaoEncerrada(query.state.data)
        ? false
        : CONEXAO_CONSULTA_MS,
  });
}

/** `POST /:id/desconectar`: logout no provedor (o número sai dos aparelhos conectados). */
export function useDesconectarCanal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (canalId: string) =>
      apiFetch(`${URL_CANAIS_WHATSAPP}/${canalId}/desconectar`, {
        method: 'POST',
        schema: conexaoCanalWhatsappSchema,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CHAVE_CANAIS_WHATSAPP }),
  });
}
