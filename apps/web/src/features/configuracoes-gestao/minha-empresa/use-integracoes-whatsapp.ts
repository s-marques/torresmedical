import {
  integracaoWhatsappSchema,
  integracoesWhatsappSchema,
  testeConexaoWhatsappSchema,
  type IntegracaoWhatsapp,
  type ProvedorWhatsapp,
  type SalvarIntegracaoWhatsappInput,
} from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';
import { i18next } from '@/lib/i18n';

const URL_BASE = '/api/configuracoes-gestao/integracoes-whatsapp';
const CHAVE = ['integracoes-whatsapp'];

/** Conexão com os provedores de WhatsApp (issue #374): só com a permissão própria. */
export function useIntegracoesWhatsapp(habilitado: boolean) {
  return useQuery({
    queryKey: CHAVE,
    enabled: habilitado,
    queryFn: ({ signal }) => apiFetch(URL_BASE, { schema: integracoesWhatsappSchema, signal }),
  });
}

function useAtualizarLista() {
  const queryClient = useQueryClient();
  return (integracao: IntegracaoWhatsapp) =>
    queryClient.setQueryData<IntegracaoWhatsapp[]>(CHAVE, (lista) =>
      lista?.map((item) => (item.provedor === integracao.provedor ? integracao : item)),
    );
}

export function useSalvarIntegracaoWhatsapp(provedor: ProvedorWhatsapp) {
  const atualizar = useAtualizarLista();
  return useMutation({
    meta: META_FORMULARIO,
    mutationFn: (dados: SalvarIntegracaoWhatsappInput) =>
      apiFetch(`${URL_BASE}/${provedor}`, {
        method: 'PUT',
        body: dados,
        schema: integracaoWhatsappSchema,
      }),
    onSuccess: (integracao) => {
      atualizar(integracao);
      toast.success(i18next.t('minhaEmpresa.integracoes.whatsapp.salvo'));
    },
  });
}

export function useRemoverIntegracaoWhatsapp(provedor: ProvedorWhatsapp) {
  const atualizar = useAtualizarLista();
  return useMutation({
    mutationFn: () =>
      apiFetch(`${URL_BASE}/${provedor}`, { method: 'DELETE', schema: integracaoWhatsappSchema }),
    onSuccess: (integracao) => {
      atualizar(integracao);
      toast.success(i18next.t('minhaEmpresa.integracoes.whatsapp.removido'));
    },
  });
}

/** "Testar conexão": o resultado aparece no card (não é erro da API). */
export function useTestarIntegracaoWhatsapp(provedor: ProvedorWhatsapp) {
  return useMutation({
    mutationFn: () =>
      apiFetch(`${URL_BASE}/${provedor}/testar`, {
        method: 'POST',
        schema: testeConexaoWhatsappSchema,
      }),
  });
}
