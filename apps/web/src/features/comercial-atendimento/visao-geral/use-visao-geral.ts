import { atividadePageSchema, crmVisaoGeralSchema } from '@torres/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { URL_ATIVIDADES } from '@/features/comercial-atendimento/atividades/use-atividades';
import { apiFetch } from '@/lib/api/client';

export const URL_VISAO_GERAL = '/api/comercial-atendimento/crm-visao-geral';
const RETORNOS_MAX = 6;

export function useVisaoGeral(dias: number) {
  return useQuery({
    queryKey: ['crm-visao-geral', dias],
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiFetch(URL_VISAO_GERAL, { query: { dias }, schema: crmVisaoGeralSchema, signal }),
  });
}

/** Atividades pendentes, da mais antiga para a mais nova. A chave segue a da tela Atividades. */
export function useRetornos() {
  return useQuery({
    queryKey: ['atividades', 'retornos'],
    queryFn: ({ signal }) =>
      apiFetch(URL_ATIVIDADES, {
        query: { status: 'PENDENTE', sort: 'dataHora:asc', pageSize: RETORNOS_MAX },
        schema: atividadePageSchema,
        signal,
      }),
  });
}
