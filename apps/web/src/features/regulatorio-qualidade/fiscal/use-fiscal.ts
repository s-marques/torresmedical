import { configuracaoFiscalSchema, type ConfiguracaoFiscalInput } from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';
import { i18next } from '@/lib/i18n';

export const URL_NOTAS_FISCAIS = '/api/regulatorio-qualidade/fiscal/notas';
export const URL_CONFIGURACAO_FISCAL = '/api/regulatorio-qualidade/fiscal/configuracao';
const CHAVE_CONFIGURACAO = ['fiscal', 'configuracao'];

export function useConfiguracaoFiscal() {
  return useQuery({
    queryKey: CHAVE_CONFIGURACAO,
    queryFn: ({ signal }) =>
      apiFetch(URL_CONFIGURACAO_FISCAL, { schema: configuracaoFiscalSchema, signal }),
  });
}

export function useSalvarConfiguracaoFiscal() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: META_FORMULARIO,
    mutationFn: (dados: ConfiguracaoFiscalInput) =>
      apiFetch(URL_CONFIGURACAO_FISCAL, {
        method: 'PUT',
        body: dados,
        schema: configuracaoFiscalSchema,
      }),
    onSuccess: (configuracao) => {
      queryClient.setQueryData(CHAVE_CONFIGURACAO, configuracao);
      toast.success(i18next.t('fiscal.configuracao.sucesso'));
    },
  });
}
