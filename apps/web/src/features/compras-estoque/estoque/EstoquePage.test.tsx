import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type MovimentacaoEstoque,
  type PosicaoEstoque,
  type SugestaoCompra,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

// Tela com abas, modais e comboboxes: estoura os 5 s padrão no CI (cobertura).
vi.setConfig({ testTimeout: 20_000 });

const BASE = '/api/compras-estoque/estoque';
const POSICAO = `${BASE}/posicao`;
const MOVIMENTACOES = `${BASE}/movimentacoes`;
const SUGESTAO = `${BASE}/sugestao`;
const PRODUTO = '00000000-0000-4000-8000-0000000000a1';
const PRODUTO_2 = '00000000-0000-4000-8000-0000000000a2';
const FORNECEDOR = '00000000-0000-4000-8000-0000000000f1';

const META = { page: 1, pageSize: 20, total: 2, totalPages: 1 };

const RESUMO = {
  totalProdutos: 220,
  controlados: 202,
  abaixoMinimo: 3,
  zerados: 36,
  valorEstoque: '100756.90',
  vencendo30d: 4,
  vencidos: 7,
  movimentacoes24h: 5,
};

const LOTE_VENCENDO = {
  id: '00000000-0000-4000-8000-0000000000b1',
  produtoId: PRODUTO,
  produtoNome: 'Gaze Estéril',
  produtoSku: null,
  numero: 'LOT-2026-001',
  dataVencimento: '2026-12-10',
  quantidade: '15',
  status: 'VENCENDO',
  createdAt: '2026-11-01T12:00:00.000Z',
};

function posicao(parcial: Partial<PosicaoEstoque>): PosicaoEstoque {
  return {
    id: PRODUTO,
    nome: 'Luva Nitrílica',
    descricao: null,
    sku: 'LUV-01',
    categoriaNome: 'Descartáveis',
    controlaEstoque: true,
    estoqueAtual: '12.5',
    estoqueMinimo: '5',
    status: 'OK',
    valorEstoque: '37.50',
    ultimaMovimentacao: '2026-11-10T15:00:00.000Z',
    ...parcial,
  };
}

const POSICOES = [
  posicao({}),
  posicao({
    id: PRODUTO_2,
    nome: 'Brinde Caneca',
    sku: null,
    categoriaNome: null,
    controlaEstoque: false,
    status: 'SEM_CONTROLE',
    valorEstoque: null,
    ultimaMovimentacao: null,
  }),
];

function movimentacao(parcial: Partial<MovimentacaoEstoque>): MovimentacaoEstoque {
  return {
    id: '00000000-0000-4000-8000-0000000000d1',
    data: '2026-11-13T17:45:00.000Z',
    tipo: 'SAIDA',
    produtoId: PRODUTO,
    produtoNome: 'Luva Nitrílica',
    produtoSku: 'LUV-01',
    quantidade: '4',
    saldoAnterior: '16.5',
    saldoPosterior: '12.5',
    motivo: 'Uso Interno',
    documento: null,
    custoUnitario: null,
    lote: null,
    validade: null,
    fornecedorId: null,
    fornecedorNome: null,
    compraId: null,
    usuarioId: USUARIO_TESTE.id,
    ...parcial,
  };
}

const MOVS = [
  movimentacao({}),
  movimentacao({
    id: '00000000-0000-4000-8000-0000000000d2',
    tipo: 'AJUSTE',
    produtoNome: 'Gaze Estéril',
    produtoSku: null,
    quantidade: '2',
    saldoAnterior: '5',
    saldoPosterior: '3',
    motivo: 'Contagem',
  }),
];

const SUGESTOES: SugestaoCompra[] = [
  {
    id: PRODUTO,
    nome: 'Luva Nitrílica',
    sku: 'LUV-01',
    categoriaNome: 'Descartáveis',
    prioridade: 'CRITICO',
    estoqueAtual: '0',
    estoqueMinimo: '5',
    qtdSugerida: 35,
    diasParaAcabar: 0,
    custoUnitario: '1.25',
    custoTotal: '43.75',
    fornecedorId: FORNECEDOR,
    fornecedorNome: 'Distribuidora Alfa',
  },
];

const PRODUTO_3 = '00000000-0000-4000-8000-0000000000a3';
const PRODUTO_4 = '00000000-0000-4000-8000-0000000000a4';
const FORNECEDOR_2 = '00000000-0000-4000-8000-0000000000f2';
const PEDIDOS = '/api/compras-estoque/pedidos-compra';

/** Sugestão com dois fornecedores e um produto sem fornecedor (sem compra recebida). */
const LUVA = SUGESTOES[0] as SugestaoCompra;
const SUGESTOES_PEDIDO: SugestaoCompra[] = [
  LUVA,
  {
    ...LUVA,
    id: PRODUTO_2,
    nome: 'Gaze Estéril',
    sku: null,
    qtdSugerida: 10,
    custoUnitario: null,
    custoTotal: null,
  },
  {
    ...LUVA,
    id: PRODUTO_3,
    nome: 'Seringa',
    sku: 'SER-01',
    qtdSugerida: 4,
    custoUnitario: '2',
    custoTotal: '8',
    fornecedorId: FORNECEDOR_2,
    fornecedorNome: 'Beta Ltda',
  },
  {
    ...LUVA,
    id: PRODUTO_4,
    nome: 'Avental',
    sku: null,
    fornecedorId: null,
    fornecedorNome: null,
  },
];

const PEDIDO_CRIADO = {
  id: '00000000-0000-4000-8000-0000000000d1',
  fornecedorId: FORNECEDOR,
  fornecedorNome: 'Distribuidora Alfa',
  numeroNf: null,
  dataPedido: '2026-11-30',
  dataPrevisao: null,
  valorTotal: '56.25',
  valorTotalInformado: false,
  qtdItens: 2,
  status: 'EM_TRANSITO',
  observacoes: null,
  itens: [],
  createdAt: '2026-11-30T12:00:00.000Z',
  updatedAt: '2026-11-30T12:00:00.000Z',
};

const lookup = (data: { id: string; label: string }[]) =>
  json({ data: data.map((d) => ({ ...d, descricao: null })), meta: META });

function api(
  rotas: Record<string, (init?: RequestInit) => Response> = {},
  permissoes?: string[],
  idioma?: 'en' | 'es',
) {
  return apiFalsa({
    usuario: {
      ...USUARIO_TESTE,
      ...(permissoes && { permissoes: permissoes as typeof USUARIO_TESTE.permissoes }),
      ...(idioma && { preferencias: { ...PREFERENCIAS_PADRAO, idioma } }),
    },
    rotas: {
      [`${BASE}/resumo`]: () => json(RESUMO),
      [`${BASE}/alertas`]: () =>
        json({ abaixoMinimo: [posicao({ status: 'BAIXO' })], lotesVencendo: [LOTE_VENCENDO] }),
      [POSICAO]: () => json({ data: POSICOES, meta: META }),
      [MOVIMENTACOES]: () => json({ data: MOVS, meta: META }),
      [SUGESTAO]: () => json({ data: SUGESTOES, meta: { ...META, total: 1 } }),
      '/api/lookups/categorias': () => lookup([{ id: 'c1', label: 'Descartáveis' }]),
      '/api/lookups/produtos': () => lookup([{ id: PRODUTO, label: 'Luva Nitrílica' }]),
      '/api/lookups/fornecedores': () => lookup([{ id: FORNECEDOR, label: 'Distribuidora Alfa' }]),
      ...rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/estoque', fetchMock) };
}

function ultimaQuery(fetchMock: ReturnType<typeof apiFalsa>, caminho: string) {
  const [url] = chamadasPara(fetchMock, caminho).at(-1) ?? [''];
  return Object.fromEntries(new URL(url, 'http://x').searchParams);
}

function posts(fetchMock: ReturnType<typeof apiFalsa>, caminho: string) {
  return chamadasPara(fetchMock, caminho).filter(([, init]) => init?.method === 'POST');
}

const cabecalhos = async () =>
  within(await screen.findByRole('table'))
    .getAllByRole('columnheader')
    .map((c) => c.textContent);

describe('Estoque (/estoque)', () => {
  it('mostra título, botões, cards e a aba Posição com as colunas do inventário', async () => {
    renderTela();

    expect(await screen.findByRole('heading', { name: 'Estoque' })).toBeInTheDocument();
    expect(screen.getByText('Gerenciamento de estoque e inventário.')).toBeVisible();
    for (const nome of ['Entrada', 'Saída', 'Ajuste']) {
      expect(screen.getByRole('button', { name: nome })).toBeVisible();
    }
    const cards = screen.getByRole('region', { name: 'Resumo do estoque' });
    expect(await within(cards).findByText('220')).toBeVisible();
    expect(within(cards).getByText('36')).toHaveClass('text-destructive');
    expect(within(cards).getByText('R$ 100.756,90')).toBeVisible();
    // "Vencendo 30d" e "Vencidos" vêm dos lotes (tela Lotes / Validade).
    expect(within(cards).getByText('4')).toHaveAttribute(
      'title',
      'Lotes que vencem em até 30 dias.',
    );
    expect(within(cards).getByText('7')).toHaveAttribute('title', 'Lotes com a validade vencida.');

    for (const aba of ['Posição', 'Movimentações', 'Ajustes', 'Alertas', 'Sugestão']) {
      expect(screen.getByRole('tab', { name: aba })).toBeVisible();
    }
    expect(await cabecalhos()).toEqual([
      'Produto',
      'Descrição',
      'SKU',
      'Categoria',
      'Estoque Atual',
      'Mínimo',
      'Status',
      'Valor Estoque',
      'Último Mov.',
    ]);
    for (const chip of ['Todos', 'OK', 'Baixo', 'Zerado']) {
      expect(screen.getByRole('button', { name: chip })).toBeVisible();
    }
    expect(screen.getByPlaceholderText('Buscar produto...')).toBeVisible();
  });

  it('formata a linha e mostra "Sem Controle"', async () => {
    renderTela();
    const linha = (await screen.findByText('Luva Nitrílica')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('12,5')).toBeVisible();
    expect(within(linha).getByText('R$ 37,50')).toBeVisible();
    expect(within(linha).getByText('10/11/2026')).toBeVisible();
    const brinde = screen.getByText('Brinde Caneca').closest('tr') as HTMLElement;
    expect(within(brinde).getByText('Sem Controle')).toBeVisible();
  });

  it('chip de status e busca filtram na API', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('button', { name: 'Baixo' }));
    await waitFor(() => expect(ultimaQuery(fetchMock, POSICAO)).toMatchObject({ status: 'BAIXO' }));
    await user.type(screen.getByPlaceholderText('Buscar produto...'), 'luv');
    await waitFor(() => expect(ultimaQuery(fetchMock, POSICAO)).toMatchObject({ search: 'luv' }));
  });

  it('Entrada Manual: campos do inventário, obrigatórios e envio do POST', async () => {
    let corpo: Record<string, unknown> = {};
    const fetchMock = api({
      [`${BASE}/entradas`]: (init) => {
        corpo = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json(movimentacao({ tipo: 'ENTRADA' }), 201);
      },
    });
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('button', { name: 'Entrada' }));
    const modal = await screen.findByRole('dialog', { name: 'Entrada Manual' });

    for (const rotulo of ['Quantidade', 'Custo Unitário (R$)', 'Lote', 'Validade', 'Documento']) {
      expect(within(modal).getByLabelText(new RegExp(rotulo.replace(/[()$]/g, '.')))).toBeVisible();
    }
    expect(within(modal).getByRole('combobox', { name: /Produto/ })).toBeVisible();
    expect(within(modal).getByRole('combobox', { name: /Fornecedor/ })).toBeVisible();
    expect(within(modal).getByRole('combobox', { name: /Motivo/ })).toHaveTextContent('Compra');

    await user.click(within(modal).getByRole('button', { name: 'Registrar Entrada' }));
    expect(await within(modal).findByText('Produto é obrigatório.')).toBeVisible();
    expect(within(modal).getByText('Quantidade é obrigatória.')).toBeVisible();
    expect(posts(fetchMock, `${BASE}/entradas`)).toHaveLength(0);

    await user.click(within(modal).getByRole('combobox', { name: /Produto/ }));
    await user.click(await screen.findByRole('option', { name: /Luva Nitrílica/ }));
    await user.type(within(modal).getByLabelText(/^Quantidade/), '5');
    await user.type(within(modal).getByLabelText('Lote'), 'L-01');
    await user.click(within(modal).getByRole('button', { name: 'Registrar Entrada' }));

    await waitFor(() =>
      expect(corpo).toMatchObject({
        produtoId: PRODUTO,
        quantidade: 5,
        motivo: 'COMPRA',
        lote: 'L-01',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Entrada Manual' })).not.toBeInTheDocument(),
    );
  });

  it('Saída Manual: o erro de saldo insuficiente aparece no campo Quantidade', async () => {
    const mensagem = 'Estoque insuficiente. Saldo atual: 2.';
    const fetchMock = api({
      [`${BASE}/saidas`]: () =>
        json(
          {
            statusCode: 400,
            code: 'ESTOQUE_INSUFICIENTE',
            message: mensagem,
            details: [{ field: 'quantidade', message: mensagem }],
          },
          400,
        ),
    });
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('button', { name: 'Saída' }));
    const modal = await screen.findByRole('dialog', { name: 'Saída Manual' });
    expect(within(modal).getByRole('combobox', { name: /Motivo/ })).toHaveTextContent(
      'Uso Interno',
    );

    await user.click(within(modal).getByRole('combobox', { name: /Produto/ }));
    await user.click(await screen.findByRole('option', { name: /Luva Nitrílica/ }));
    await user.type(within(modal).getByLabelText(/^Quantidade/), '3');
    await user.click(within(modal).getByRole('button', { name: 'Registrar Saída' }));

    expect(await within(modal).findByText(mensagem)).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Saída Manual' })).toBeVisible();
  });

  it('botão Ajuste abre a aba Ajustes; o ajuste valida e envia o POST', async () => {
    let corpo: Record<string, unknown> = {};
    const fetchMock = api({
      [`${BASE}/ajustes`]: (init) => {
        corpo = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json(movimentacao({ tipo: 'AJUSTE' }), 201);
      },
    });
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('button', { name: 'Ajuste' }));
    expect(screen.getByRole('tab', { name: 'Ajustes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Ajuste Individual')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ajustar' }));
    expect(await screen.findByText('Produto é obrigatório.')).toBeVisible();
    expect(screen.getByText('Quantidade real é obrigatória.')).toBeVisible();
    expect(screen.getByText('Motivo é obrigatório.')).toBeVisible();

    await user.click(screen.getByRole('combobox', { name: /Produto/ }));
    await user.click(await screen.findByRole('option', { name: /Luva Nitrílica/ }));
    await user.type(screen.getByLabelText(/^Quantidade Real/), '7');
    await user.type(screen.getByLabelText(/^Motivo/), 'Inventário mensal');
    await user.click(screen.getByRole('button', { name: 'Ajustar' }));
    await waitFor(() =>
      expect(corpo).toEqual({
        produtoId: PRODUTO,
        quantidadeReal: 7,
        motivo: 'Inventário mensal',
      }),
    );
  });

  it('aba Movimentações: colunas, nome e SKU do produto, sinal do ajuste e filtro por tipo', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('tab', { name: 'Movimentações' }));

    expect(await screen.findByText('Gaze Estéril')).toBeVisible();
    expect(await cabecalhos()).toEqual([
      'Data',
      'Produto',
      'Tipo',
      'Quantidade',
      'Motivo',
      'Documento',
    ]);
    expect(screen.getByText('SKU LUV-01')).toBeVisible();
    const ajuste = screen.getByText('Gaze Estéril').closest('tr') as HTMLElement;
    expect(within(ajuste).getByText('-2')).toBeVisible();
    expect(screen.getByPlaceholderText('Buscar produto por nome ou SKU...')).toBeVisible();

    // O chip fica no painel da aba; o botão "Saída" do cabeçalho abre o modal.
    await user.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: 'Saída' }));
    await waitFor(() =>
      expect(ultimaQuery(fetchMock, MOVIMENTACOES)).toMatchObject({ tipo: 'SAIDA' }),
    );
  });

  it('aba Alertas: produtos abaixo do mínimo e lotes vencendo em 60 dias', async () => {
    const { user } = renderTela();
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('tab', { name: 'Alertas' }));
    expect(await screen.findByText('Produtos Abaixo do Mínimo')).toBeVisible();
    expect(await screen.findByText('Baixo')).toBeVisible();
    expect(screen.getByText('Lotes Vencendo')).toBeVisible();
    const lote = screen.getByRole('row', { name: /LOT-2026-001/ });
    for (const texto of ['Gaze Estéril', '15', '10/12/2026', 'Vencendo']) {
      expect(within(lote).getByText(texto)).toBeVisible();
    }
  });

  it('aba Alertas vazia mostra as mensagens do inventário', async () => {
    const { user } = renderTela(
      api({ [`${BASE}/alertas`]: () => json({ abaixoMinimo: [], lotesVencendo: [] }) }),
    );
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('tab', { name: 'Alertas' }));
    expect(await screen.findByText('Nenhum produto abaixo do mínimo.')).toBeVisible();
    expect(screen.getByText('Nenhum lote vencendo nos próximos 60 dias.')).toBeVisible();
  });

  it('aba Sugestão: colunas com o produto, exportação e filtro por prioridade', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('Luva Nitrílica');
    await user.click(screen.getByRole('tab', { name: 'Sugestão' }));

    expect(await screen.findByText('Distribuidora Alfa')).toBeVisible();
    expect(await cabecalhos()).toEqual([
      '',
      'Prioridade',
      'Produto',
      'SKU',
      'Categoria',
      'Atual',
      'Mínimo',
      'Qtd Sugerida',
      'Dias p/ Acabar',
      'Custo Unit.',
      'Custo Total',
      'Fornecedor',
    ]);
    const linha = screen.getByText('Distribuidora Alfa').closest('tr') as HTMLElement;
    expect(within(linha).getByText('Luva Nitrílica')).toBeVisible();
    expect(within(linha).getByText('R$ 43,75')).toBeVisible();
    expect(within(linha).getByText('0d')).toBeVisible();
    expect(screen.getByRole('button', { name: /Exportar/ })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Urgente' }));
    await waitFor(() =>
      expect(ultimaQuery(fetchMock, SUGESTAO)).toMatchObject({ prioridade: 'URGENTE' }),
    );
  });

  it('sem permissão de criar e editar: esconde Entrada, Saída, Ajuste e a aba Ajustes', async () => {
    renderTela(
      api(
        {},
        PERMISSOES.filter((p) => p === 'compras-estoque.estoque.ver'),
      ),
    );
    expect(await screen.findByText('Luva Nitrílica')).toBeVisible();
    for (const nome of ['Entrada', 'Saída', 'Ajuste']) {
      expect(screen.queryByRole('button', { name: nome })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('tab', { name: 'Ajustes' })).not.toBeInTheDocument();
  });

  describe('aba Sugestão: Gerar pedido (#203)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      aplicarIdioma('pt-BR');
    });

    function apiPedidos(
      corpos: Record<string, unknown>[] = [],
      permissoes?: string[],
      idioma?: 'en' | 'es',
    ) {
      return api(
        {
          [SUGESTAO]: () => json({ data: SUGESTOES_PEDIDO, meta: { ...META, total: 4 } }),
          [PEDIDOS]: (init) => {
            corpos.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return json(PEDIDO_CRIADO, 201);
          },
        },
        permissoes,
        idioma,
      );
    }

    async function abrirSugestao(fetchMock = apiPedidos()) {
      const { user } = renderTela(fetchMock);
      await screen.findByText('Luva Nitrílica');
      await user.click(screen.getByRole('tab', { name: 'Sugestão' }));
      await screen.findByText('Seringa');
      return user;
    }

    it('gera um pedido por fornecedor, preenchido com a quantidade e o custo da sugestão', async () => {
      const aviso = vi.spyOn(toast, 'warning').mockImplementation(() => 1);
      const corpos: Record<string, unknown>[] = [];
      const user = await abrirSugestao(apiPedidos(corpos));

      expect(screen.getByRole('button', { name: 'Gerar pedido' })).toBeDisabled();
      await user.click(
        screen.getByRole('checkbox', { name: 'Selecionar todas as linhas da página' }),
      );
      expect(await screen.findByText('4 produtos selecionados')).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Gerar pedido' }));

      expect(aviso).toHaveBeenCalledWith(expect.stringContaining('1 produto sem fornecedor'));
      const primeiro = await screen.findByRole('dialog', { name: 'Novo Pedido de Compra' });
      expect(within(primeiro).getByText(/Pedido 1 de 2/)).toBeVisible();
      expect(within(primeiro).getByLabelText('Quantidade do item 1')).toHaveValue(35);
      expect(within(primeiro).getByLabelText('Valor unitário do item 1')).toHaveValue(1.25);
      expect(within(primeiro).getByLabelText('Quantidade do item 2')).toHaveValue(10);
      expect(within(primeiro).getByLabelText('Valor unitário do item 2')).toHaveValue(0);
      await user.click(within(primeiro).getByRole('button', { name: 'Criar Pedido' }));

      await waitFor(() => expect(corpos).toHaveLength(1));
      expect(corpos[0]).toMatchObject({
        fornecedorId: FORNECEDOR,
        itens: [
          { produtoId: PRODUTO, quantidade: 35, valorUnitario: 1.25 },
          { produtoId: PRODUTO_2, quantidade: 10, valorUnitario: 0 },
        ],
      });

      const segundo = await screen.findByText(/Pedido 2 de 2/);
      const modal = segundo.closest('[role="dialog"]') as HTMLElement;
      expect(within(modal).getByLabelText('Quantidade do item 1')).toHaveValue(4);
      await user.click(within(modal).getByRole('button', { name: 'Criar Pedido' }));
      await waitFor(() => expect(corpos).toHaveLength(2));
      expect(corpos[1]).toMatchObject({
        fornecedorId: FORNECEDOR_2,
        itens: [{ produtoId: PRODUTO_3, quantidade: 4, valorUnitario: 2 }],
      });

      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Novo Pedido de Compra' })).toBeNull(),
      );
      // Só o produto sem fornecedor continua selecionado.
      expect(screen.getByText('1 produto selecionado')).toBeVisible();
    });

    it('produtos sem fornecedor: avisa e não abre o modal', async () => {
      const aviso = vi.spyOn(toast, 'warning').mockImplementation(() => 1);
      const user = await abrirSugestao();

      await user.click(screen.getByRole('checkbox', { name: 'Selecionar Avental' }));
      await user.click(screen.getByRole('button', { name: 'Gerar pedido' }));

      expect(aviso).toHaveBeenCalledWith(expect.stringContaining('Nenhum dos produtos'));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('cancelar o modal não cria pedido e mantém a seleção', async () => {
      const corpos: Record<string, unknown>[] = [];
      const user = await abrirSugestao(apiPedidos(corpos));

      await user.click(screen.getByRole('checkbox', { name: 'Selecionar Luva Nitrílica' }));
      await user.click(screen.getByRole('checkbox', { name: 'Selecionar Seringa' }));
      await user.click(screen.getByRole('button', { name: 'Gerar pedido' }));
      const modal = await screen.findByRole('dialog', { name: 'Novo Pedido de Compra' });
      await user.click(within(modal).getByRole('button', { name: 'Cancelar' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(corpos).toHaveLength(0);
      expect(screen.getByText('2 produtos selecionados')).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Limpar seleção' }));
      expect(screen.queryByText('2 produtos selecionados')).toBeNull();
      expect(screen.getByRole('button', { name: 'Gerar pedido' })).toBeDisabled();
    });

    it('sem a permissão de criar pedidos: sem checkbox nem botão', async () => {
      const user = await abrirSugestao(
        apiPedidos(
          [],
          PERMISSOES.filter((p) => p !== 'compras-estoque.pedidos-transito.criar'),
        ),
      );
      expect(user).toBeDefined();
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Gerar pedido' })).toBeNull();
    });

    it('em inglês: textos da seleção e do botão traduzidos', async () => {
      const user = await abrirSugestao(apiPedidos([], undefined, 'en'));

      await user.click(screen.getByRole('checkbox', { name: 'Select Luva Nitrílica' }));
      expect(await screen.findByText('1 product selected')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Create order' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Clear selection' })).toBeVisible();
    });
  });
});
