import { expect, test, type Page } from '@playwright/test';
import { simularApi } from './api-falsa';
import { FIXTURES } from './fixtures';

/** Duração (s) da animação de entrada do modal "Nova Conta" e a do indicador de carregamento. */
async function duracoes(page: Page) {
  await simularApi(page, { fixtures: FIXTURES });
  await page.goto('/pagar');
  await page
    .getByRole('button', { name: /Nova Conta/ })
    .first()
    .click();
  const modal = await page
    .getByRole('dialog')
    .evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));
  const carregando = await page.evaluate(() => {
    const el = document.body.appendChild(document.createElement('div'));
    el.className = 'animate-spin';
    return parseFloat(getComputedStyle(el).animationDuration);
  });
  return { modal, carregando };
}

test.describe('movimento reduzido', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('o modal aparece sem animar e o carregamento continua girando', async ({ page }) => {
    const { modal, carregando } = await duracoes(page);
    expect(modal).toBeLessThanOrEqual(0.001);
    expect(carregando).toBe(1);
  });
});

test('sem a preferência, o modal continua animando', async ({ page }) => {
  const { modal } = await duracoes(page);
  expect(modal).toBeGreaterThan(0.05);
});
