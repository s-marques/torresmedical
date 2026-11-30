import {
  contratoSalaReajusteSchema,
  contratoSalaReajustesResponseSchema,
  type AplicarReajusteContratoInput,
} from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';
import { i18next } from '@/lib/i18n';
import { URL_CONTRATOS } from './use-contratos-sala';

const CHAVE = 'reajustes-contrato';

/** Histórico de valores do contrato (cada reajuste aplicado). */
export function useReajustesContrato(contratoId: string) {
  return useQuery({
    queryKey: [CHAVE, contratoId],
    queryFn: ({ signal }) =>
      apiFetch(`${URL_CONTRATOS}/${contratoId}/reajustes`, {
        schema: contratoSalaReajustesResponseSchema,
        signal,
      }),
  });
}

/** Aplica o reajuste: o valor do contrato e a próxima data mudam, e o histórico ganha uma linha. */
export function useAplicarReajuste(contratoId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: META_FORMULARIO,
    mutationFn: (dados: AplicarReajusteContratoInput) =>
      apiFetch(`${URL_CONTRATOS}/${contratoId}/reajustes`, {
        method: 'POST',
        body: dados,
        schema: contratoSalaReajusteSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [CHAVE, contratoId] }),
        queryClient.invalidateQueries({ queryKey: ['data-grid', URL_CONTRATOS] }),
        queryClient.invalidateQueries({ queryKey: ['salas'] }),
      ]);
      toast.success(i18next.t('contratoReajuste.modal.sucesso'));
    },
  });
}
