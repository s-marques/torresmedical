import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { renderApp } from '@/test/render-app';

async function abrirNovaConta() {
  const user = userEvent.setup();
  renderApp('/pagar');
  await user.click(await screen.findByRole('button', { name: 'Nova Conta' }));
  return screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });
}

describe('Nova Conta a Pagar: campos agrupados por assunto', () => {
  it('separa lançamento, pagamento e parcelamento com documento', async () => {
    const modal = await abrirNovaConta();
    const grupo = (name: string) => within(within(modal).getByRole('group', { name }));

    const lancamento = grupo('Lançamento');
    for (const rotulo of ['Descrição', 'Valor', 'Data de Vencimento']) {
      expect(lancamento.getByLabelText(rotulo)).toBeVisible();
    }
    const pagamento = grupo('Pagamento');
    for (const rotulo of ['Forma de Pagamento', 'Plano de Contas', 'Status']) {
      expect(pagamento.getByText(rotulo)).toBeVisible();
    }
    const parcelamento = grupo('Parcelamento e documento');
    for (const rotulo of ['Documento', 'Total Parcelas', 'Observações']) {
      expect(parcelamento.getByLabelText(rotulo)).toBeVisible();
    }
  });

  it('traduz os subtítulos', async () => {
    const modal = await abrirNovaConta();
    aplicarIdioma('en');
    expect(await within(modal).findByRole('group', { name: 'Entry' })).toBeVisible();
    expect(within(modal).getByRole('group', { name: 'Payment' })).toBeVisible();
    expect(within(modal).getByRole('group', { name: 'Installments and document' })).toBeVisible();
  });
});
