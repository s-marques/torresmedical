import {
  iaMonitoramentoSchema,
  optOutContatoSchema,
  type IaMonitoramentoQuery,
  type OptOutContatoInput,
} from '@torres/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';

export const URL_IA_MONITORAMENTO = '/api/comercial-atendimento/ia-monitoramento';

const CHAVE = ['ia-monitoramento'] as const;

/** Indicadores da IA por número e período (issue #177). */
export function useIaMonitoramento(filtros: IaMonitoramentoQuery, habilitado: boolean) {
  return useQuery({
    queryKey: [...CHAVE, filtros],
    queryFn: ({ signal }) =>
      apiFetch(URL_IA_MONITORAMENTO, { query: filtros, schema: iaMonitoramentoSchema, signal }),
    enabled: habilitado,
    placeholderData: keepPreviousData,
  });
}

/** Registra ou desfaz o opt-out de um contato (pedido feito fora do WhatsApp). */
export function useDefinirOptOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ contatoId, ativo }: OptOutContatoInput & { contatoId: string }) =>
      apiFetch(`${URL_IA_MONITORAMENTO}/contatos/${contatoId}/opt-out`, {
        method: 'POST',
        body: { ativo },
        schema: optOutContatoSchema,
      }),
    meta: META_FORMULARIO,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CHAVE }),
  });
}
