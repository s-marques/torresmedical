import { atendimentoHumanoConfigSchema, type AtendimentoHumanoConfigInput } from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api/client';
import { i18next } from '@/lib/i18n';
import { META_FORMULARIO } from '@/lib/api/query-client';

export const URL_ATENDIMENTO_HUMANO = '/api/comercial-atendimento/atendimento-humano/configuracao';

const CHAVE = ['atendimento-humano', 'configuracao'] as const;

/** Minutos até uma conversa transferida para a recepção virar alerta de sem resposta (#176). */
export function useConfiguracaoAtendimentoHumano() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: ({ signal }) =>
      apiFetch(URL_ATENDIMENTO_HUMANO, { schema: atendimentoHumanoConfigSchema, signal }),
  });
}

export function useSalvarAtendimentoHumano() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dados: AtendimentoHumanoConfigInput) =>
      apiFetch(URL_ATENDIMENTO_HUMANO, {
        method: 'PUT',
        body: dados,
        schema: atendimentoHumanoConfigSchema,
      }),
    meta: META_FORMULARIO,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CHAVE });
      toast.success(i18next.t('whatsappTransferencia.config.salvo'));
    },
  });
}
