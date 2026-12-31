import { arquivo as respostaArquivo, simularBlobs } from '@/test/arquivos';
import { PERMISSOES, PREFERENCIAS_PADRAO, type ContaPagar } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

let blobs: ReturnType<typeof simularBlobs>;
beforeEach(() => {
  blobs = simularBlobs();
});
afterEach(() => blobs.restaurar());

const API = '/api/financeiro/contas-pagar';
const ID_COM_ANEXOS = '00000000-0000-4000-8000-0000000000c1';
const ID_SEM_ANEXOS = '00000000-0000-4000-8000-0000000000c2';
const ARQ_1 = '00000000-0000-4000-8000-0000000000a1';
const ARQ_2 = '00000000-0000-4000-8000-0000000000a2';

const anexo = (id: string, arquivoId: string, nome: string) => ({
  id,
  arquivoId,
  nome,
  tamanho: 2048,
  createdAt: '2026-12-14T12:00:00.000Z',
});

function conta(parcial: Partial<ContaPagar>): ContaPagar {
  return {
    id: ID_COM_ANEXOS,
    numero: 1,
    descricao: 'Energia Dezembro',
    beneficiarioTipo: 'FORNECEDOR',
    beneficiarioId: null,
    beneficiarioNome: 'Distribuidora Alfa',
    valor: '300.00',
    dataVencimento: '2026-12-20',
    formaPagamentoId: null,
    formaPagamentoNome: null,
    planoContaId: null,
    planoContaNome: null,
    documento: 'NF-77',
    totalParcelas: 1,
    status: 'PENDENTE',
    aprovacao: 'LANCADA',
    lancadoPorId: null,
    lancadoPorNome: null,
    aprovadoPorNome: null,
    aprovadoEm: null,
    recusadoPorNome: null,
    recusadoEm: null,
    motivoRecusa: null,
    observacoes: null,
    valorPago: '0',
    saldo: '300.00',
    competencia: null,
    numeroParcela: null,
    grupoParcelaId: null,
    dataEmissao: '2026-12-01',
    compraId: null,
    compraNumero: null,
    centroCustoId: null,
    centroCustoNome: null,
    anexos: [],
    createdAt: '2026-12-14T12:00:00.000Z',
    updatedAt: '2026-12-14T12:00:00.000Z',
    ...parcial,
  };
}

const COM_ANEXOS = conta({
  anexos: [
    anexo('00000000-0000-4000-8000-00000000aa01', ARQ_1, 'boleto.pdf'),
    anexo('00000000-0000-4000-8000-00000000aa02', ARQ_2, 'comprovante.pdf'),
  ],
});
const SEM_ANEXOS = conta({ id: ID_SEM_ANEXOS, numero: 2, descricao: 'Internet', anexos: [] });

function api(
  rotas: NonNullable<Parameters<typeof apiFalsa>[0]>['rotas'] = {},
  usuario = USUARIO_TESTE,
) {
  const link = (arquivo: string) => ({
    [`/api/arquivos/${arquivo}/conteudo`]: () => respostaArquivo(),
  });
  return apiFalsa({
    usuario,
    rotas: {
      [API]: () =>
        json({
          data: [COM_ANEXOS, SEM_ANEXOS],
          meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
        }),
      [`${API}/${ID_COM_ANEXOS}/baixas`]: () => json([]),
      [`${API}/${ID_SEM_ANEXOS}/baixas`]: () => json([]),
      ...link(ARQ_1),
      ...link(ARQ_2),
      ...rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/pagar/aprovacao', fetchMock) };
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('Aprovação de Contas a Pagar: tela dedicada (#379)', () => {
  it('lista só as contas aguardando aprovação (filtros na API) e pede para selecionar uma', async () => {
    const fetchMock = api();
    renderTela(fetchMock);

    expect(await screen.findByText('Energia Dezembro')).toBeVisible();
    expect(screen.getByText('Internet')).toBeVisible();
    expect(screen.getByText('Selecione uma conta da lista para conferir.')).toBeVisible();
    const [url] = chamadasPara(fetchMock, API).at(-1) ?? [''];
    expect(Object.fromEntries(new URL(url, 'http://x').searchParams)).toMatchObject({
      aprovacao: 'LANCADA',
      status: 'PENDENTE',
    });
  });

  it('mostra os dados da conta com todos os documentos anexados, cada um com link', async () => {
    const { user } = renderTela();
    await user.click(await screen.findByText('Energia Dezembro'));

    const painel = await screen.findByRole('region', { name: 'Dados da conta' });
    expect(within(painel).getByText('Distribuidora Alfa')).toBeVisible();
    expect(within(painel).getByText('NF-77')).toBeVisible();
    expect(within(painel).getByText('Documentos anexados (2)')).toBeVisible();
    await user.click(await within(painel).findByRole('button', { name: 'Abrir boleto.pdf' }));
    await waitFor(() => expect(blobs.salvos).toHaveBeenCalled());
    expect(within(painel).getByRole('button', { name: 'Abrir comprovante.pdf' })).toBeVisible();
  });

  it('conta sem anexos mostra o aviso para conferir com quem lançou', async () => {
    const { user } = renderTela();
    await user.click(await screen.findByText('Internet'));

    expect(await screen.findByText(/Nenhum documento foi anexado a esta conta/)).toBeVisible();
  });

  it('Aprovar pede confirmação e envia POST /:id/aprovar', async () => {
    let aprovadas = 0;
    const { user } = renderTela(
      api({
        [`${API}/${ID_COM_ANEXOS}/aprovar`]: () => {
          aprovadas += 1;
          return json(conta({ aprovacao: 'APROVADA' }));
        },
      }),
    );
    await user.click(await screen.findByText('Energia Dezembro'));
    const painel = await screen.findByRole('region', { name: 'Dados da conta' });
    await user.click(within(painel).getByRole('button', { name: 'Aprovar' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Aprovar Conta a Pagar' });
    await user.click(within(dialogo).getByRole('button', { name: 'Aprovar' }));

    await waitFor(() => expect(aprovadas).toBe(1));
  });

  it('Recusar exige o motivo e envia POST /:id/recusar', async () => {
    let corpo: unknown = null;
    const { user } = renderTela(
      api({
        [`${API}/${ID_COM_ANEXOS}/recusar`]: (init) => {
          corpo = JSON.parse(String(init?.body));
          return json(conta({ aprovacao: 'RECUSADA' }));
        },
      }),
    );
    await user.click(await screen.findByText('Energia Dezembro'));
    const painel = await screen.findByRole('region', { name: 'Dados da conta' });
    await user.click(within(painel).getByRole('button', { name: 'Recusar' }));
    const modal = await screen.findByRole('dialog', { name: 'Recusar Conta a Pagar' });
    await user.type(within(modal).getByLabelText(/Motivo da recusa/), 'Comprovante não bate');
    await user.click(within(modal).getByRole('button', { name: 'Recusar' }));

    await waitFor(() => expect(corpo).toEqual({ motivo: 'Comprovante não bate' }));
  });

  it('sem a permissão de aprovar mostra "Sem permissão"', async () => {
    const permissoes = PERMISSOES.filter((p) => p !== 'financeiro.contas-pagar.aprovar');
    renderTela(api({}, { ...USUARIO_TESTE, permissoes }));

    expect(await screen.findByText(/Sem permissão/i)).toBeVisible();
    expect(screen.queryByText('Energia Dezembro')).not.toBeInTheDocument();
  });

  it('a lista de Contas a Pagar tem o botão Aprovações para quem pode aprovar', async () => {
    renderApp(
      '/pagar',
      api({
        [API]: () =>
          json({ data: [COM_ANEXOS], meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } }),
      }),
    );
    expect(await screen.findByRole('link', { name: 'Aprovações' })).toHaveAttribute(
      'href',
      '/pagar/aprovacao',
    );
  });

  it('em inglês, traduz a tela', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
    };
    const { user } = renderTela(api({}, usuario));

    expect(await screen.findByRole('heading', { name: 'Accounts Payable Approval' })).toBeVisible();
    await user.click(await screen.findByText('Energia Dezembro'));
    expect(await screen.findByText('Attached documents (2)')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible();
  });
});
