import { useQuery } from '@tanstack/react-query';
import { useMemo, useSyncExternalStore } from 'react';
import { apiFetchArquivo } from '@/lib/api/client';

/** URL local do blob, criada ao montar e liberada quando o componente sai da tela. */
function useUrlDoBlob(blob: Blob | undefined): string | undefined {
  const loja = useMemo(() => {
    const atual = new Map<string, string>();
    return {
      assinar: (avisar: () => void) => {
        if (!blob) return () => undefined;
        const criada = URL.createObjectURL(blob);
        atual.set('url', criada);
        avisar();
        return () => {
          URL.revokeObjectURL(criada);
          atual.delete('url');
        };
      },
      ler: () => atual.get('url'),
    };
  }, [blob]);
  return useSyncExternalStore(loja.assinar, loja.ler);
}

/**
 * Baixa o arquivo com a sessão e devolve uma URL local do navegador para `<img>`, `<audio>`...
 * Sem caminho, não busca.
 */
export function useArquivoProtegido(caminho: string | null) {
  const arquivo = useQuery({
    queryKey: ['arquivo', caminho],
    enabled: caminho !== null,
    staleTime: 60_000,
    queryFn: async ({ signal }) => (await apiFetchArquivo(caminho ?? '', { signal })).blob,
  });
  const url = useUrlDoBlob(arquivo.data);
  return { data: caminho && url ? { url } : undefined, isError: arquivo.isError };
}
