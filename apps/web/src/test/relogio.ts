import { onTestFinished, vi } from 'vitest';

/**
 * Fixa só a data (os timers seguem reais) até o fim do teste. Use um instante em que o
 * navegador e a clínica estejam em meses diferentes para pegar tela que lê o relógio errado.
 */
export function fixarAgora(instante: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instante));
  onTestFinished(() => {
    vi.useRealTimers();
  });
}
