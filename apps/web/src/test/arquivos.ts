import { vi } from 'vitest';

/** O jsdom não cria URL de blob: simula e devolve o que foi "salvo" pelo navegador. */
export function simularBlobs() {
  let contador = 0;
  const original = { criar: URL.createObjectURL, liberar: URL.revokeObjectURL };
  URL.createObjectURL = () => `blob:teste-${++contador}`;
  URL.revokeObjectURL = () => undefined;
  const salvos = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return {
    salvos,
    restaurar() {
      URL.createObjectURL = original.criar;
      URL.revokeObjectURL = original.liberar;
      salvos.mockRestore();
    },
  };
}

export function arquivo(nome = 'arquivo.pdf'): Response {
  return new Response('conteudo', {
    headers: { 'Content-Disposition': `attachment; filename="${nome}"` },
  });
}
