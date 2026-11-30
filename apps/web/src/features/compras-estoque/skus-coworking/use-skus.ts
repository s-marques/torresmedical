import {
  skuCoworkingDetalheSchema,
  skuPrecoSchema,
  type CreateSkuCoworkingInput,
  type CreateSkuPrecoInput,
  type UpdateSkuCoworkingInput,
} from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';
import { i18next } from '@/lib/i18n';

export const URL_SKUS = '/api/compras-estoque/skus-coworking';

const CHAVE = ['skus-coworking'] as const;

/** Detalhe do SKU com o histórico de preços (modal "Preços"). */
export function useSkuDetalhe(id: string) {
  return useQuery({
    queryKey: [...CHAVE, id],
    queryFn: ({ signal }) =>
      apiFetch(`${URL_SKUS}/${id}`, { schema: skuCoworkingDetalheSchema, signal }),
  });
}

/** Mutation da tela: recarrega o grid e o histórico e mostra o toast. */
function useEscrita<V>(
  chamar: (variaveis: V) => Promise<unknown>,
  chaveSucesso: string,
  formulario = false,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: chamar,
    ...(formulario ? { meta: META_FORMULARIO } : {}),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['data-grid', URL_SKUS] }),
        queryClient.invalidateQueries({ queryKey: CHAVE }),
      ]);
      toast.success(i18next.t(chaveSucesso));
    },
  });
}

const sku = (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) =>
  apiFetch(`${URL_SKUS}${path}`, { method, body, schema: skuCoworkingDetalheSchema });

export function useCriarSku() {
  return useEscrita(
    (dados: CreateSkuCoworkingInput) => sku('', 'POST', dados),
    'skus.sucesso.criado',
    true,
  );
}

export function useEditarSku(id: string) {
  return useEscrita(
    (dados: UpdateSkuCoworkingInput) => sku(`/${id}`, 'PATCH', dados),
    'skus.sucesso.atualizado',
    true,
  );
}

export function useExcluirSku() {
  return useEscrita((id: string) => sku(`/${id}`, 'DELETE'), 'skus.sucesso.excluido');
}

export function useAdicionarPreco(id: string) {
  return useEscrita(
    (dados: CreateSkuPrecoInput) =>
      apiFetch(`${URL_SKUS}/${id}/precos`, { method: 'POST', body: dados, schema: skuPrecoSchema }),
    'skus.sucesso.precoAdicionado',
    true,
  );
}
