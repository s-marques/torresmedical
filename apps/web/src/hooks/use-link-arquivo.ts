import { useArquivoProtegido } from './use-arquivo-protegido';

/** URL local para exibir um arquivo (avatar, logo, foto). Sem id, não busca. */
export function useLinkArquivo(arquivoId: string | null) {
  return useArquivoProtegido(arquivoId ? `/api/arquivos/${arquivoId}/conteudo` : null);
}
