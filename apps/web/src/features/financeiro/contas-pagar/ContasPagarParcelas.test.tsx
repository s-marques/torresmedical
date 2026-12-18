import { PREFERENCIAS_PADRAO, type ContaPagar } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

const API = '/api/financeiro/contas-pagar';
const ID_1 = '00000000-0000-4000-8000-0000000000c1';
const ID_2 = '00000000-0000-4000-8000-0000000000c2';
const GRUPO = '00000000-0000-4000-8000-0000000000b1';
const COMPRA = '00000000-0000-4000-8000-0000000000a1';

type Corpo = Record<string, unknown>;

function conta(parcial: Partial<ContaPagar> = {}): ContaPagar {
  return {
    id: ID_1,
    numero: 1,
    descricao: 'Material de escritório',
    beneficiarioTipo: 'FORNECEDOR',
    beneficiarioId: null,
    beneficiarioNome: null,
    valor: '150.50',
    dataVencimento: '2099-12-10',
    formaPagamentoId: null,
    formaPagamentoNome: null,
    planoContaId: null,
    planoContaNome: null,
    documento: null,
    totalParcelas: 3,
    status: 'PENDENTE',
    aprovacao: 'APROVADA',
    lancadoPorId: null,
    lancadoPorNome: null,
    aprovadoPorNome: null,
    aprovadoEm: null,
    recusadoPorNome: null,
    recusadoEm: null,
    motivoRecusa: null,
    observacoes: null,
    valorPago: '0',
    saldo: '150.50',
    competencia: null,
    numeroParcela: 2,
    grupoParcelaId: GRUPO,
    dataEmissao: '2026-10-05',
    compraId: COMPRA,
    compraNumero: 77,
    centroCustoId: null,
    centroCustoNome: null,
    anexos: [],
    createdAt: '2026-10-14T12:00:00.000Z',
    updatedAt: '2026-10-14T12:00:00.000Z',
    ...parcial,
  };
}

function pagina<T>(data: T[]) {
  return json({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } });
}

const corpoDe = (init?: RequestInit): Corpo => JSON.parse(String(init?.body)) as Corpo;

const PARCELAS_DO_GRUPO = [
  conta({ id: ID_2, numero: 2, numeroParcela: 1, dataVencimento: '2026-11-10' }),
  conta(),
  conta({ id: '00000000-0000-4000-8000-0000000000c3', numero: 3, numeroParcela: 3 }),
];

function api(rotas: NonNullable<Parameters<typeof apiFalsa>[0]>['rotas'] = {}, idioma?: 'en') {
  const usuario = idioma
    ? { ...USUARIO_TESTE, preferencias: { ...PREFERENCIAS_PADRAO, idioma } }
    : USUARIO_TESTE;
  return apiFalsa({
    usuario,
    rotas: {
      [API]: (_init, url) =>
        pagina(url?.includes('grupoParcelaId') ? PARCELAS_DO_GRUPO : [conta()]),
      [`${API}/duplicidade`]: () => json({ candidatos: [] }),
      [`${API}/${ID_1}/baixas`]: () => json([]),
      '/api/financeiro/plano-contas': () => json({ data: [], total: 0 }),
      '/api/financeiro/contas-bancarias': () => json({ data: [], total: 0 }),
      ...rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/pagar', fetchMock) };
}

async function abrirMenu(
  user: ReturnType<typeof userEvent.setup>,
  item: string,
  rotuloAcoes = 'Ações',
) {
  const tr = (await screen.findByText('Material de escritório')).closest('tr') as HTMLElement;
  await user.click(within(tr).getByRole('button', { name: rotuloAcoes }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('Contas a Pagar: parcela, emissão e compra (#308)', () => {
  it('o grid mostra as colunas Parcela (x/y) e Emissão', async () => {
    renderTela();
    const linha = (await screen.findByText('Material de escritório')).closest('tr') as HTMLElement;
    expect(screen.getByRole('columnheader', { name: /Parcela/ })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /Emissão/ })).toBeVisible();
    expect(within(linha).getByText('2/3')).toBeVisible();
    expect(within(linha).getByText('05/10/2026')).toBeVisible();
  });

  it('título sem parcelamento mostra "-" na coluna Parcela', async () => {
    renderTela(api({ [API]: () => pagina([conta({ totalParcelas: 1, numeroParcela: null })]) }));
    const linha = (await screen.findByText('Material de escritório')).closest('tr') as HTMLElement;
    // Colunas: #, Descrição, Fornecedor, Valor, Vencimento, Status, Parcela (índice 6).
    expect(within(linha).getAllByRole('cell')[6]).toHaveTextContent('-');
  });

  it('o modal tem Data de emissão e Nº da parcela e envia os dois no POST', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(
      api({
        [API]: (init, url) => {
          if (init?.method !== 'POST') return pagina(url?.includes('grupo') ? [] : [conta()]);
          corpo = corpoDe(init);
          return json(conta(), 201);
        },
      }),
    );
    await screen.findByText('Material de escritório');
    await user.click(screen.getByRole('button', { name: 'Nova Conta' }));
    const modal = await screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });
    await user.type(within(modal).getByLabelText('Descrição'), 'Nova');
    await user.type(within(modal).getByLabelText('Valor'), '15050');
    await user.type(within(modal).getByLabelText('Data de Vencimento'), '2099-12-10');
    await user.clear(within(modal).getByLabelText('Total Parcelas'));
    await user.type(within(modal).getByLabelText('Total Parcelas'), '3');
    await user.type(within(modal).getByLabelText('Data de emissão'), '2026-10-05');
    await user.type(within(modal).getByLabelText('Nº da parcela'), '2');
    await user.click(within(modal).getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({ dataEmissao: '2026-10-05', numeroParcela: 2, totalParcelas: 3 });
  });

  it('recusa parcela maior que o total antes de enviar', async () => {
    const posts: Corpo[] = [];
    const { user } = renderTela(
      api({
        [API]: (init) => {
          if (init?.method === 'POST') posts.push(corpoDe(init));
          return pagina([conta()]);
        },
      }),
    );
    await screen.findByText('Material de escritório');
    await user.click(screen.getByRole('button', { name: 'Nova Conta' }));
    const modal = await screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });
    await user.type(within(modal).getByLabelText('Descrição'), 'Nova');
    await user.type(within(modal).getByLabelText('Valor'), '15050');
    await user.type(within(modal).getByLabelText('Data de Vencimento'), '2099-12-10');
    await user.type(within(modal).getByLabelText('Nº da parcela'), '4');
    await user.click(within(modal).getByRole('button', { name: 'Cadastrar' }));

    expect(
      await within(modal).findByText('O número da parcela não pode passar do total de parcelas'),
    ).toBeVisible();
    expect(posts).toHaveLength(0);
  });

  it('editar abre com a emissão e a parcela e preserva o vínculo com a compra no PATCH', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(
      api({
        [API]: (init, url) => {
          if (init?.method === 'PATCH') return json(conta());
          return pagina(url?.includes('grupoParcelaId') ? PARCELAS_DO_GRUPO : [conta()]);
        },
        [`${API}/${ID_1}`]: (init) => {
          corpo = corpoDe(init);
          return json(conta());
        },
      }),
    );
    await abrirMenu(user, 'Editar');
    const modal = await screen.findByRole('dialog', { name: 'Editar Conta a Pagar' });
    expect(within(modal).getByLabelText('Data de emissão')).toHaveValue('2026-10-05');
    expect(within(modal).getByLabelText('Nº da parcela')).toHaveValue(2);
    await user.click(within(modal).getByRole('button', { name: /Salvar|Atualizar/ }));

    await waitFor(() => expect(corpo).toMatchObject({ compraId: COMPRA, numeroParcela: 2 }));
    expect(corpo).toMatchObject({ dataEmissao: '2026-10-05' });
  });

  it('o detalhe mostra emissão, parcela, compra e as parcelas do mesmo parcelamento', async () => {
    const { user } = renderTela();
    await abrirMenu(user, 'Detalhar');
    const modal = await screen.findByRole('dialog', { name: 'Material de escritório' });

    expect(within(modal).getByText('05/10/2026')).toBeVisible();
    expect(within(modal).getAllByText('2/3').length).toBeGreaterThan(0);
    expect(within(modal).getByText('#77')).toBeVisible();
    expect(await within(modal).findByText('Parcelas do mesmo parcelamento')).toBeVisible();
    expect(within(modal).getByText('1/3')).toBeVisible();
    expect(within(modal).getByText('3/3')).toBeVisible();
  });

  it('o detalhe de título sem grupo não mostra a lista de parcelas', async () => {
    const { user } = renderTela(
      api({
        [API]: () => pagina([conta({ grupoParcelaId: null, compraId: null, compraNumero: null })]),
      }),
    );
    await abrirMenu(user, 'Detalhar');
    const modal = await screen.findByRole('dialog', { name: 'Material de escritório' });
    expect(within(modal).queryByText('Parcelas do mesmo parcelamento')).not.toBeInTheDocument();
    expect(within(modal).queryByText('#77')).not.toBeInTheDocument();
  });

  it('em inglês, traduz colunas, campos e detalhe', async () => {
    const { user } = renderTela(api({}, 'en'));
    expect(await screen.findByRole('columnheader', { name: /Installment/ })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /Issued/ })).toBeVisible();
    await abrirMenu(user, 'Detalhar', 'Actions');
    const modal = await screen.findByRole('dialog', { name: 'Material de escritório' });
    expect(within(modal).getByText('Purchase')).toBeVisible();
    expect(await within(modal).findByText('Installments of the same plan')).toBeVisible();
  });
});
