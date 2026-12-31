import { expect, test } from '@playwright/test';
import { simularApi } from './api-falsa';
import { FIXTURES } from './fixtures';

/** Listagens com textos longos (as amostras já os usam). */
const LISTAGENS = [
  ['Contas a Pagar', '/pagar'],
  ['Pacientes', '/clientes'],
] as const;

for (const largura of [1024, 1440]) {
  test.describe(`tabela ${largura}px`, () => {
    test.use({ viewport: { width: largura, height: 800 } });

    for (const [titulo, rota] of LISTAGENS) {
      test(`${titulo}: ações à vista e texto longo com largura limitada`, async ({
        page,
      }, info) => {
        await simularApi(page, { fixtures: FIXTURES });
        await page.goto(rota);
        await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
        const linha = page.locator('tbody tr').first();
        const acoes = linha.getByRole('button', { name: 'Ações' });
        await expect(acoes).toBeAttached();
        await page.screenshot({ path: info.outputPath('tela.png') });

        // Inteiro dentro da janela, sem rolar a tabela.
        await expect(acoes).toBeInViewport({ ratio: 1 });
        const larguras = await linha
          .locator('td')
          .evaluateAll((celulas) => celulas.map((c) => c.getBoundingClientRect().width));
        // 18rem de conteúdo mais o respiro da célula.
        expect(Math.max(...larguras)).toBeLessThanOrEqual(310);
      });
    }
  });
}
