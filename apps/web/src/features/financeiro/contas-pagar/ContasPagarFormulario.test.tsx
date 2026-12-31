import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { renderApp } from '@/test/render-app';

// Buscas por papel na tela inteira são lentas no CI: uma busca pelos grupos basta.
async function abrirNovaConta() {
  renderApp('/pagar');
  fireEvent.click(await screen.findByText('Nova Conta'));
  const modal = await screen.findByRole('dialog');
  return within(modal).getAllByRole('group');
}

describe('Nova Conta a Pagar: campos agrupados por assunto', () => {
  it('separa lançamento, pagamento e parcelamento com documento', async () => {
    const grupos = await abrirNovaConta();
    const esperado = [
      ['Lançamento', 'Descrição', 'Valor', 'Data de Vencimento'],
      ['Pagamento', 'Forma de Pagamento', 'Plano de Contas', 'Status'],
      ['Parcelamento e documento', 'Documento', 'Total Parcelas', 'Observações'],
    ];
    expect(grupos).toHaveLength(esperado.length);
    esperado.forEach(([titulo, ...rotulos], i) => {
      expect(grupos[i]).toHaveAccessibleName(titulo);
      for (const rotulo of rotulos) {
        expect(within(grupos[i]!).getByText(rotulo, { selector: 'label' })).toBeInTheDocument();
      }
    });
  });

  it('traduz os subtítulos', async () => {
    const grupos = await abrirNovaConta();
    aplicarIdioma('en');
    expect(await screen.findByText('Entry')).toBeInTheDocument();
    expect(grupos[1]).toHaveAccessibleName('Payment');
    expect(grupos[2]).toHaveAccessibleName('Installments and document');
  });
});
