import { useQuery } from '@tanstack/react-query';
import { regrasFichaLeadSchema } from '@torres/shared';
import { apiFetch } from '@/lib/api/client';

/** Origens que mudam o formulário do negócio; `url` é a da tela (Negócios ou Pipeline). */
export function useRegrasFicha(url: string) {
  return useQuery({
    queryKey: [url, 'regras-ficha'],
    queryFn: ({ signal }) =>
      apiFetch(`${url}/regras-ficha`, { schema: regrasFichaLeadSchema, signal }),
  }).data;
}
