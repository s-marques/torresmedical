import { expect, test } from '@playwright/test';
import { simularApi } from './api-falsa';
import { FIXTURES } from './fixtures';

for (const [largura, altura] of [
  [390, 844],
  [1024, 768],
  [1440, 800],
] as const) {
  test(`Nova Conta a Pagar ${largura}px: grupos e rodapé à vista`, async ({ page }, info) => {
    await page.setViewportSize({ width: largura, height: altura });
    await simularApi(page, { fixtures: FIXTURES });
    await page.goto('/pagar');
    await page
      .getByRole('button', { name: /Nova Conta/ })
      .first()
      .click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    // Espera a animação de entrada do modal terminar antes da captura.
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath('tela.png') });

    await expect(modal.getByRole('group')).toHaveCount(3);
    await expect(modal.getByRole('button', { name: 'Cadastrar' })).toBeInViewport({ ratio: 1 });
    await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeInViewport({ ratio: 1 });
  });
}
