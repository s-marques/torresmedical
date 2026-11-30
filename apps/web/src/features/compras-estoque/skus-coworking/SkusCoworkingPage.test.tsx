import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type SkuCoworking,
  type SkuCoworkingDetalhe,
} from '@torres/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const API = '/api/compras-estoque/skus-coworking';
const ID_1 = '00000000-0000-4000-8000-0000000000c1';
const ID_2 = '00000000-0000-4000-8000-0000000000c2';
const ID_PRECO_1 = '00000000-0000-4000-8000-0000000000d1';
const ID_PRECO_2 = '00000000-0000-4000-8000-0000000000d2';
const AGORA = '2026-11-01T12:00:00.000Z';

function sku(parcial: Partial<SkuCoworking> = {}): SkuCoworking {
  return {
    id: ID_1,
    codigo: 'LOC-MES',
    nome: 'Sala mensal',
    categoria: 'LOCACAO_MENSAL',
    unidade: 'MES',
    descricao: null,
    ativo: true,
    precoVigente: 1200,
    createdAt: AGORA,
    updatedAt: AGORA,
    ...parcial,
  };
}

const SKUS = [
  sku(),
  sku({
    id: ID_2,
    codigo: 'MID-01',
    nome: 'Painel do hall',
    categoria: 'MIDIA_INDOOR',
    unidade: 'INSERCAO',
    precoVigente: null,
    ativo: false,
  }),
];

const DETALHE: SkuCoworkingDetalhe = {
  ...sku(),
  precos: [
    {
      id: ID_PRECO_1,
      valor: 1500,
      vigenciaInicio: '2099-01-01',
      vigenciaFim: null,
      vigente: false,
      createdAt: AGORA,
    },
    {
      id: ID_PRECO_2,
      valor: 1200,
      vigenciaInicio: '2026-01-01',
      vigenciaFim: '2098-12-31',
      vigente: true,
      createdAt: AGORA,
    },
  ],
};

function pagina(data: SkuCoworking[]) {
  return json({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } });
}

type Corpo = Record<string, unknown>;
const corpoDe = (init?: RequestInit): Corpo => JSON.parse(String(init?.body)) as Corpo;

function parametros(fetchMock: ReturnType<typeof apiFalsa>) {
  const [url] = chamadasPara(fetchMock, API).at(-1) ?? [''];
  return Object.fromEntries(new URL(url, 'http://x').searchParams);
}

function api(rotas: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    ...rotas,
    rotas: {
      [API]: () => pagina(SKUS),
      [`${API}/${ID_1}`]: () => json(DETALHE),
      ...rotas.rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/skus-coworking', fetchMock) };
}

type Usuario = ReturnType<typeof userEvent.setup>;

async function abrirMenu(user: Usuario, linha: string, item: string) {
  const tr = (await screen.findByText(linha)).closest('tr') as HTMLElement;
  await user.click(within(tr).getByRole('button', { name: 'Ações' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

async function escolher(user: Usuario, modal: HTMLElement, campo: string, opcao: string) {
  await user.click(within(modal).getByRole('combobox', { name: campo }));
  await user.click(await screen.findByRole('option', { name: opcao }));
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('Catálogo do Coworking (/skus-coworking)', { timeout: 20_000 }, () => {
  it('mostra título, colunas, chips, filtro, busca e as ações da página', async () => {
    const fetchMock = api();
    renderTela(fetchMock);

    expect(await screen.findByRole('heading', { name: 'Catálogo do Coworking' })).toBeVisible();
    const cabecalhos = within(await screen.findByRole('table')).getAllByRole('columnheader');
    expect(cabecalhos.map((c) => c.textContent)).toEqual([
      'Código',
      'Nome',
      'Categoria',
      'Unidade',
      'Preço vigente',
      'Status',
      'Ações',
    ]);
    const linha = (await screen.findByText('LOC-MES')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Locação mensal')).toBeVisible();
    expect(within(linha).getByText('Mês')).toBeVisible();
    expect(within(linha).getByText('R$ 1.200,00')).toBeVisible();
    expect(within(linha).getByText('Ativo')).toBeVisible();
    const semPreco = screen.getByText('MID-01').closest('tr') as HTMLElement;
    expect(within(semPreco).getByText('Inativo')).toBeVisible();
    expect(within(semPreco).getByText('-')).toBeVisible();
    for (const nome of ['Todos', 'Ativo', 'Inativo']) {
      expect(screen.getByRole('button', { name: nome })).toBeVisible();
    }
    expect(screen.getByPlaceholderText('Buscar por código ou nome...')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Novo SKU' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeVisible();
    expect(parametros(fetchMock)).toMatchObject({ page: '1', pageSize: '10' });
  });

  it('chips de status, categoria, busca e ordenação chamam a API', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('LOC-MES');

    await user.click(screen.getByRole('button', { name: 'Inativo' }));
    await waitFor(() => expect(parametros(fetchMock)).toMatchObject({ status: 'inativo' }));

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    await user.click(screen.getByRole('combobox', { name: 'Categoria' }));
    await user.click(await screen.findByRole('option', { name: 'Mídia indoor' }));
    await waitFor(() => expect(parametros(fetchMock)).toMatchObject({ categoria: 'MIDIA_INDOOR' }));

    await user.type(screen.getByPlaceholderText('Buscar por código ou nome...'), 'hall');
    await waitFor(() => expect(parametros(fetchMock)).toMatchObject({ search: 'hall' }));

    await user.click(screen.getByRole('button', { name: 'Nome' }));
    await waitFor(() => expect(parametros(fetchMock)).toMatchObject({ sort: 'nome:asc' }));
  });

  it('Novo SKU: vazio mostra as mensagens de obrigatório e não envia', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('LOC-MES');

    await user.click(screen.getByRole('button', { name: 'Novo SKU' }));
    const modal = await screen.findByRole('dialog', { name: 'Novo SKU' });
    await user.click(within(modal).getByRole('button', { name: 'Criar SKU' }));

    expect(await within(modal).findByText('Código é obrigatório.')).toBeVisible();
    expect(within(modal).getByText('Nome é obrigatório.')).toBeVisible();
    expect(chamadasPara(fetchMock, API).filter(([, i]) => i?.method === 'POST')).toHaveLength(0);
  });

  it('Novo SKU: envia código, categoria, unidade e o primeiro preço com a vigência', async () => {
    let corpo: Corpo = {};
    const fetchMock = api({
      rotas: {
        [API]: (init) => {
          if (init?.method !== 'POST') return pagina(SKUS);
          corpo = corpoDe(init);
          return json({ ...DETALHE, codigo: 'LOC-HORA' }, 201);
        },
      },
    });
    const { user } = renderTela(fetchMock);
    await screen.findByText('LOC-MES');

    await user.click(screen.getByRole('button', { name: 'Novo SKU' }));
    const modal = await screen.findByRole('dialog', { name: 'Novo SKU' });
    await user.type(within(modal).getByLabelText(/Código/), 'loc-hora');
    await user.type(within(modal).getByLabelText(/Nome/), 'Sala por hora');
    await escolher(user, modal, 'Categoria', 'Locação por hora');
    await escolher(user, modal, 'Unidade', 'Hora');
    await user.type(within(modal).getByLabelText(/Preço/), '8750');
    fireEvent.change(within(modal).getByLabelText(/Início da vigência/), {
      target: { value: '2026-12-01' },
    });
    await user.click(within(modal).getByRole('button', { name: 'Criar SKU' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toEqual({
      codigo: 'LOC-HORA',
      nome: 'Sala por hora',
      categoria: 'LOCACAO_HORA',
      unidade: 'HORA',
      descricao: null,
      valor: 87.5,
      vigenciaInicio: '2026-12-01',
    });
  });

  it('código repetido: mostra a mensagem do servidor e mantém o modal aberto', async () => {
    const { user } = renderTela(
      api({
        rotas: {
          [API]: (init) =>
            init?.method === 'POST'
              ? json(
                  {
                    statusCode: 409,
                    code: 'SKU_CODIGO_DUPLICADO',
                    message: 'Já existe um SKU com este código.',
                  },
                  409,
                )
              : pagina(SKUS),
        },
      }),
    );
    await screen.findByText('LOC-MES');

    await user.click(screen.getByRole('button', { name: 'Novo SKU' }));
    const modal = await screen.findByRole('dialog', { name: 'Novo SKU' });
    await user.type(within(modal).getByLabelText(/Código/), 'LOC-MES');
    await user.type(within(modal).getByLabelText(/Nome/), 'Outra');
    await escolher(user, modal, 'Categoria', 'Eventos');
    await escolher(user, modal, 'Unidade', 'Evento');
    await user.type(within(modal).getByLabelText(/Preço/), '100');
    fireEvent.change(within(modal).getByLabelText(/Início da vigência/), {
      target: { value: '2026-12-01' },
    });
    await user.click(within(modal).getByRole('button', { name: 'Criar SKU' }));

    expect(await screen.findByText('Já existe um SKU com este código.')).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Novo SKU' })).toBeInTheDocument();
  });

  it('Editar: abre com os dados, sem campo de preço, e envia PATCH com o status', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_1}`]: (init) => {
            if (init?.method !== 'PATCH') return json(DETALHE);
            corpo = corpoDe(init);
            return json({ ...DETALHE, nome: 'Sala mensal VIP' });
          },
        },
      }),
    );

    await abrirMenu(user, 'LOC-MES', 'Editar');
    const modal = await screen.findByRole('dialog', { name: 'Editar SKU' });
    const nome = within(modal).getByLabelText(/Nome/);
    expect(nome).toHaveValue('Sala mensal');
    expect(within(modal).queryByLabelText(/Preço/)).not.toBeInTheDocument();
    await user.clear(nome);
    await user.type(nome, 'Sala mensal VIP');
    await user.click(within(modal).getByRole('switch', { name: 'Ativo' }));
    await user.click(within(modal).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toEqual({
      codigo: 'LOC-MES',
      nome: 'Sala mensal VIP',
      categoria: 'LOCACAO_MENSAL',
      unidade: 'MES',
      descricao: null,
      ativo: false,
    });
  });

  it('Preços: lista o histórico com a vigência e adiciona um preço novo', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_1}/precos`]: (init) => {
            corpo = corpoDe(init);
            return json({ ...DETALHE.precos[0], id: '00000000-0000-4000-8000-0000000000d3' }, 201);
          },
        },
      }),
    );

    await abrirMenu(user, 'LOC-MES', 'Preços');
    const modal = await screen.findByRole('dialog', { name: 'Preços de LOC-MES' });
    const linhas = (await within(modal).findAllByRole('row')).slice(1);
    const celulas = (l: HTMLElement) =>
      within(l)
        .getAllByRole('cell')
        .map((c) => (c.textContent ?? '').replaceAll('\u00a0', ' '));
    expect(linhas.map((l) => celulas(l))).toEqual([
      ['R$ 1.500,00', '01/01/2099', '-', 'Futuro'],
      ['R$ 1.200,00', '01/01/2026', '31/12/2098', 'Vigente'],
    ]);

    await user.type(within(modal).getByLabelText(/Preço/), '135000');
    fireEvent.change(within(modal).getByLabelText(/Início da vigência/), {
      target: { value: '2026-12-01' },
    });
    await user.click(within(modal).getByRole('button', { name: 'Adicionar preço' }));

    await waitFor(() => expect(corpo).toEqual({ valor: 1350, vigenciaInicio: '2026-12-01' }));
  });

  it('Excluir: confirma antes, envia DELETE e mostra o erro de SKU em uso', async () => {
    let excluidas = 0;
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_1}`]: (init) => {
            if (init?.method !== 'DELETE') return json(DETALHE);
            excluidas += 1;
            return json(
              {
                statusCode: 409,
                code: 'SKU_EM_USO',
                message: 'Não é possível excluir: há contratos de sala usando este SKU.',
              },
              409,
            );
          },
        },
      }),
    );

    await abrirMenu(user, 'LOC-MES', 'Excluir');
    const dialogo = await screen.findByRole('alertdialog', { name: 'Excluir SKU' });
    expect(dialogo).toHaveTextContent('Tem certeza que deseja excluir o SKU LOC-MES?');
    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(excluidas).toBe(0);

    await abrirMenu(user, 'LOC-MES', 'Excluir');
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );
    await waitFor(() => expect(excluidas).toBe(1));
    expect(
      await screen.findByText('Não é possível excluir: há contratos de sala usando este SKU.'),
    ).toBeVisible();
  });

  it('sem permissão de criar, editar, excluir e exportar, esconde botões e ações de escrita', async () => {
    const somenteVer = PERMISSOES.filter((p) => p === 'compras-estoque.skus-coworking.ver');
    const { user } = renderTela(api({ usuario: { ...USUARIO_TESTE, permissoes: somenteVer } }));

    await screen.findByText('LOC-MES');

    expect(screen.queryByRole('button', { name: 'Novo SKU' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar' })).not.toBeInTheDocument();
    const tr = screen.getByText('LOC-MES').closest('tr') as HTMLElement;
    await user.click(within(tr).getByRole('button', { name: 'Ações' }));
    expect(await screen.findByRole('menuitem', { name: 'Preços' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Excluir' })).not.toBeInTheDocument();
  });

  it('em inglês: título, colunas, categorias e unidades traduzidos', async () => {
    renderTela(
      api({
        usuario: {
          ...USUARIO_TESTE,
          preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
        },
      }),
    );

    expect(await screen.findByRole('heading', { name: 'Coworking Catalog' })).toBeVisible();
    const cabecalhos = within(await screen.findByRole('table')).getAllByRole('columnheader');
    expect(cabecalhos.slice(0, 6).map((c) => c.textContent)).toEqual([
      'Code',
      'Name',
      'Category',
      'Unit',
      'Current price',
      'Status',
    ]);
    const linha = (await screen.findByText('LOC-MES')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Monthly rental')).toBeVisible();
    expect(within(linha).getByText('Month')).toBeVisible();
    expect(screen.getByRole('button', { name: 'New SKU' })).toBeVisible();
  });
});
