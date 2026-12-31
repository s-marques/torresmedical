import { baixarArquivo } from '@/lib/api/download';

export const baixarArquivoDoSistema = (arquivoId: string) =>
  baixarArquivo(`/api/arquivos/${arquivoId}/conteudo`);
