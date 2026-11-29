import {
  conversaAssistenteDetalheSchema,
  listaConversasAssistenteSchema,
  respostaAssistenteSchema,
  type ConversaAssistenteDetalhe,
  type PerguntarAssistenteInput,
} from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

const CHAVE = ['painel', 'assistente'] as const;
const URL_ASSISTENTE = '/api/painel/assistente';

export const chaveConversas = [...CHAVE, 'conversas'] as const;
const chaveConversa = (id: string) => [...CHAVE, 'conversa', id] as const;

/** Conversas do usuário, da mais recente para a mais antiga. */
export function useConversas() {
  return useQuery({
    queryKey: chaveConversas,
    queryFn: ({ signal }) =>
      apiFetch(`${URL_ASSISTENTE}/conversas`, { schema: listaConversasAssistenteSchema, signal }),
  });
}

/** Mensagens da conversa aberta. */
export function useConversa(id: string | null) {
  return useQuery({
    queryKey: chaveConversa(id ?? ''),
    queryFn: ({ signal }) =>
      apiFetch(`${URL_ASSISTENTE}/conversas/${id}`, {
        schema: conversaAssistenteDetalheSchema,
        signal,
      }),
    enabled: id !== null,
  });
}

/** Envia a pergunta e já põe a pergunta e a resposta na conversa em cache. */
export function usePerguntar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PerguntarAssistenteInput) =>
      apiFetch(`${URL_ASSISTENTE}/perguntas`, {
        method: 'POST',
        body: input,
        schema: respostaAssistenteSchema,
      }),
    onSuccess: ({ conversa, pergunta, resposta }) => {
      queryClient.setQueryData<ConversaAssistenteDetalhe>(chaveConversa(conversa.id), (atual) => ({
        ...conversa,
        mensagens: [...(atual?.mensagens ?? []), pergunta, resposta],
      }));
      return queryClient.invalidateQueries({ queryKey: chaveConversas });
    },
  });
}

export function useExcluirConversa() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`${URL_ASSISTENTE}/conversas/${id}`, { method: 'DELETE' }),
    onSuccess: (_resposta, id) => {
      queryClient.removeQueries({ queryKey: chaveConversa(id) });
      return queryClient.invalidateQueries({ queryKey: chaveConversas });
    },
  });
}
