import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { renderApp } from '@/test/render-app';

describe('título da aba do navegador', () => {
  it('mostra o nome da tela e acompanha a navegação', async () => {
    const { router } = renderApp('/pagar');
    await waitFor(() => expect(document.title).toBe('Contas a Pagar · Torres Medical'));

    await router.navigate('/clientes');
    await waitFor(() => expect(document.title).toBe('Pacientes · Torres Medical'));
  });

  it('vale para a tela de aprovação, fora do menu', async () => {
    renderApp('/pagar/aprovacao');
    await waitFor(() =>
      expect(document.title).toBe('Aprovação de Contas a Pagar · Torres Medical'),
    );
  });

  it('segue o idioma escolhido', async () => {
    renderApp('/pagar');
    await waitFor(() => expect(document.title).toContain('Contas a Pagar'));
    aplicarIdioma('en');
    await waitFor(() => expect(document.title).toBe('Accounts Payable · Torres Medical'));
  });

  it('volta ao nome do sistema em rota desconhecida', async () => {
    const { router } = renderApp('/pagar');
    await waitFor(() => expect(document.title).toContain('Contas a Pagar'));
    await router.navigate('/nao-existe');
    await waitFor(() => expect(document.title).toBe('Torres Medical'));
  });
});
