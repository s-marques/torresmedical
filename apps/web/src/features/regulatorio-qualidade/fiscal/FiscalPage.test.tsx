import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type ConfiguracaoFiscal,
  type NotaFiscal,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

const NOTAS = '/api/regulatorio-qualidade/fiscal/notas';
const CONFIG = '/api/regulatorio-qualidade/fiscal/configuracao';
const ID_1 = '00000000-0000-4000-8000-0000000000f1';
const ID_2 = '00000000-0000-4000-8000-0000000000f2';

function nota(parcial: Partial<NotaFiscal> = {}): NotaFiscal {
  return {
    id: ID_1,
    tipo: 'NFSE',
    numero: 101,
    serie: '1',
    clienteNome: 'Cliente Fictício',
    valorTotal: 1234.5,
    status: 'AUTORIZADA',
    dataEmissao: '2026-11-10T15:00:00.000Z',
    createdAt: '2026-11-10T15:00:00.000Z',
    updatedAt: '2026-11-10T15:00:00.000Z',
    ...parcial,
  };
}

const LISTA = [
  nota(),
  nota({
    id: ID_2,
    tipo: 'NFCE',
    numero: null,
    serie: null,
    clienteNome: 'Outro Cliente Teste',
    valorTotal: 80,
    status: 'PENDENTE',
    dataEmissao: null,
  }),
];

const CONFIG_PADRAO: ConfiguracaoFiscal = {
  ambiente: 'HOMOLOGACAO',
  regimeTributario: 'SIMPLES_NACIONAL',
  inscricaoEstadual: null,
  inscricaoMunicipal: null,
  codigoMunicipioIbge: null,
  cnaePrincipal: null,
  serieNfe: 1,
  proximoNumeroNfe: 1,
  serieNfse: 1,
  proximoNumeroNfse: 1,
  cscId: null,
  cscTokenDefinido: false,
  updatedAt: null,
};

type Usuario = ReturnType<typeof userEvent.setup>;

function pagina(data: NotaFiscal[], total = data.length) {
  return json({ data, meta: { page: 1, pageSize: 10, total, totalPages: total > 10 ? 2 : 1 } });
}

function api(
  extra: Parameters<typeof apiFalsa>[0] = {},
  config: ConfiguracaoFiscal = CONFIG_PADRAO,
) {
  return apiFalsa({
    ...extra,
    rotas: {
      [NOTAS]: () => pagina(LISTA),
      [CONFIG]: (init) =>
        init?.method === 'PUT'
          ? json({
              ...config,
              ...(JSON.parse(String(init.body)) as object),
              cscToken: undefined,
              cscTokenDefinido: true,
              updatedAt: '2026-11-30T12:00:00.000Z',
            })
          : json(config),
      ...extra.rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/fiscal', fetchMock), fetchMock };
}

const cabecalhos = () =>
  within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .map((c) => c.textContent);

const chamou = (fetchMock: ReturnType<typeof apiFalsa>, trecho: string) =>
  chamadasPara(fetchMock, NOTAS).some(([url]) => url.includes(trecho));

const puts = (fetchMock: ReturnType<typeof apiFalsa>) =>
  chamadasPara(fetchMock, CONFIG).filter(([, init]) => init?.method === 'PUT');

async function abrirConfiguracao(user: Usuario) {
  await user.click(await screen.findByRole('tab', { name: 'Configuração' }));
  return screen.findByRole('tabpanel', { name: 'Configuração' });
}

describe('Fiscal (/fiscal), aba Notas Fiscais', () => {
  it('mostra título, descrição, abas, busca, chips e as colunas do inventário', async () => {
    renderTela();

    expect(await screen.findByRole('heading', { name: 'Fiscal' })).toBeVisible();
    expect(screen.getByText('Emissão e gerenciamento de notas fiscais.')).toBeVisible();
    expect(screen.getAllByRole('tab').map((a) => a.textContent)).toEqual([
      'Notas Fiscais',
      'Configuração',
    ]);
    // A emissão fica para a issue #280: nenhum botão de emitir nesta entrega.
    expect(screen.queryByRole('button', { name: /Emitir/ })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar notas fiscais...')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Colunas' })).toBeVisible();
    const tipo = screen.getByRole('group', { name: 'Filtrar por tipo' });
    expect(
      within(tipo)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Todas', 'NFSe', 'NFe', 'NFCe']);
    const status = screen.getByRole('group', { name: 'Filtrar por status' });
    expect(
      within(status)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Todas', 'Autorizada', 'Pendente', 'Cancelada']);
    await screen.findByText('Cliente Fictício');
    expect(cabecalhos()).toEqual([
      'Tipo',
      'Número',
      'Série',
      'Cliente',
      'Valor',
      'Status',
      'Data Emissão',
    ]);
  });

  it('mostra tipo, valor em reais, status, data e "-" nos campos vazios', async () => {
    renderTela();

    const cheia = (await screen.findByText('Cliente Fictício')).closest('tr') as HTMLElement;
    expect(within(cheia).getByText('NFSe')).toBeVisible();
    expect(within(cheia).getByText('101')).toBeVisible();
    expect(within(cheia).getByText(/R\$\s*1\.234,50/)).toBeVisible();
    expect(within(cheia).getByText('Autorizada')).toBeVisible();
    expect(within(cheia).getByText('10/11/2026')).toBeVisible();
    const vazia = screen.getByText('Outro Cliente Teste').closest('tr') as HTMLElement;
    expect(within(vazia).getByText('NFCe')).toBeVisible();
    expect(within(vazia).getByText('Pendente')).toBeVisible();
    expect(within(vazia).getAllByText('-').length).toBeGreaterThanOrEqual(3);
  });

  it('mostra o estado vazio', async () => {
    renderTela(api({ rotas: { [NOTAS]: () => pagina([]) } }));
    expect(await screen.findByText('Nenhuma nota fiscal encontrada.')).toBeVisible();
  });

  it('os chips de tipo e de status enviam tipo e status para a API, juntos', async () => {
    const { user, fetchMock } = renderTela();
    await screen.findByText('Cliente Fictício');

    await user.click(
      within(screen.getByRole('group', { name: 'Filtrar por tipo' })).getByRole('button', {
        name: 'NFe',
      }),
    );
    await waitFor(() => expect(chamou(fetchMock, 'tipo=NFE')).toBe(true));
    await user.click(
      within(screen.getByRole('group', { name: 'Filtrar por status' })).getByRole('button', {
        name: 'Pendente',
      }),
    );

    await waitFor(() => expect(chamou(fetchMock, 'status=PENDENTE')).toBe(true));
    const ultima = chamadasPara(fetchMock, NOTAS).at(-1)?.[0] ?? '';
    expect(ultima).toContain('tipo=NFE');
    expect(ultima).toContain('status=PENDENTE');
  });

  it('a busca envia search para a API', async () => {
    const { user, fetchMock } = renderTela();
    await screen.findByText('Cliente Fictício');

    await user.type(screen.getByPlaceholderText('Buscar notas fiscais...'), '101');

    await waitFor(() => expect(chamou(fetchMock, 'search=101')).toBe(true));
  });

  it('ordena por cada coluna do inventário', async () => {
    const { user, fetchMock } = renderTela();
    await screen.findByText('Cliente Fictício');

    for (const [coluna, campo] of [
      ['Tipo', 'tipo'],
      ['Número', 'numero'],
      ['Série', 'serie'],
      ['Cliente', 'clienteNome'],
      ['Valor', 'valorTotal'],
      ['Status', 'status'],
      ['Data Emissão', 'dataEmissao'],
    ] as const) {
      await user.click(within(screen.getByRole('table')).getByRole('button', { name: coluna }));
      await waitFor(() => expect(chamou(fetchMock, `sort=${campo}`)).toBe(true));
    }
  });

  it('paginação: próxima página chama a API com page=2', async () => {
    const { user, fetchMock } = renderTela(api({ rotas: { [NOTAS]: () => pagina(LISTA, 25) } }));
    await screen.findByText('Cliente Fictício');

    await user.click(screen.getByRole('button', { name: 'Ir para próxima página' }));

    await waitFor(() => expect(chamou(fetchMock, 'page=2')).toBe(true));
  });

  it('Colunas permite ocultar uma coluna', async () => {
    const { user } = renderTela();
    await screen.findByText('Cliente Fictício');

    await user.click(screen.getByRole('button', { name: 'Colunas' }));
    expect((await screen.findAllByRole('menuitemcheckbox')).map((i) => i.textContent)).toEqual([
      'Tipo',
      'Número',
      'Série',
      'Cliente',
      'Valor',
      'Status',
      'Data Emissão',
    ]);
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Série' }));
    await user.keyboard('{Escape}');

    await waitFor(() => expect(cabecalhos()).not.toContain('Série'));
  });

  it('sem permissão de exportar, esconde o botão Exportar', async () => {
    const somenteVer = PERMISSOES.filter((p) => p === 'regulatorio-qualidade.fiscal.ver');
    renderTela(api({ usuario: { ...USUARIO_TESTE, permissoes: somenteVer } }));

    await screen.findByText('Cliente Fictício');

    expect(screen.queryByRole('button', { name: 'Exportar' })).not.toBeInTheDocument();
  });
});

describe('Fiscal (/fiscal), aba Configuração', () => {
  it('mostra os campos do inventário com os padrões do print', async () => {
    const { user } = renderTela();
    const painel = await abrirConfiguracao(user);

    expect(
      await within(painel).findByRole('heading', { name: 'Configuração Fiscal' }),
    ).toBeVisible();
    for (const campo of [
      'Inscrição Estadual',
      'Inscrição Municipal',
      'Código Município (IBGE)',
      'CNAE Principal',
      'Série NFe',
      'Próximo Número NFe',
      'Série NFSe',
      'Próximo Número NFSe',
      'CSC ID (NFCe)',
      'CSC Token (NFCe)',
    ]) {
      expect(within(painel).getByLabelText(campo)).toBeVisible();
    }
    expect(within(painel).getByRole('combobox', { name: 'Ambiente' })).toHaveTextContent(
      'Homologação',
    );
    expect(within(painel).getByRole('combobox', { name: 'Regime Tributário' })).toHaveTextContent(
      '1 - Simples Nacional',
    );
    expect(within(painel).getByLabelText('Série NFe')).toHaveValue(1);
    expect(within(painel).getByRole('button', { name: 'Salvar Configuração' })).toBeVisible();
  });

  it('salva a configuração: envia o formulário inteiro e mostra a confirmação', async () => {
    const { user, fetchMock } = renderTela();
    const painel = await abrirConfiguracao(user);
    await within(painel).findByLabelText('CNAE Principal');

    await user.click(within(painel).getByRole('combobox', { name: 'Ambiente' }));
    await user.click(await screen.findByRole('option', { name: 'Produção' }));
    await user.type(within(painel).getByLabelText('Inscrição Estadual'), '123456');
    await user.type(within(painel).getByLabelText('CNAE Principal'), '8630503');
    await user.type(within(painel).getByLabelText('CSC ID (NFCe)'), '000001');
    await user.type(within(painel).getByLabelText('CSC Token (NFCe)'), 'token-de-teste');
    await user.click(within(painel).getByRole('button', { name: 'Salvar Configuração' }));

    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    expect(JSON.parse(String(puts(fetchMock)[0]?.[1]?.body))).toEqual({
      ambiente: 'PRODUCAO',
      regimeTributario: 'SIMPLES_NACIONAL',
      inscricaoEstadual: '123456',
      inscricaoMunicipal: null,
      codigoMunicipioIbge: null,
      cnaePrincipal: '8630503',
      serieNfe: 1,
      proximoNumeroNfe: 1,
      serieNfse: 1,
      proximoNumeroNfse: 1,
      cscId: '000001',
      cscToken: 'token-de-teste',
    });
    expect(await screen.findByText('Configuração fiscal salva.')).toBeVisible();
  });

  it('com CSC Token já definido, o campo vem vazio com aviso e o salvar não envia token', async () => {
    const { user, fetchMock } = renderTela(
      api({}, { ...CONFIG_PADRAO, cscTokenDefinido: true, updatedAt: '2026-11-01T12:00:00.000Z' }),
    );
    const painel = await abrirConfiguracao(user);

    const token = await within(painel).findByLabelText('CSC Token (NFCe)');
    expect(token).toHaveValue('');
    expect(token).toHaveAttribute('placeholder', 'Definido');
    expect(
      within(painel).getByText('Já definido. Deixe em branco para manter o atual.'),
    ).toBeVisible();
    await user.click(within(painel).getByRole('button', { name: 'Salvar Configuração' }));

    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    expect(JSON.parse(String(puts(fetchMock)[0]?.[1]?.body)).cscToken).toBeNull();
  });

  it('valida série, IBGE e CNAE antes de enviar', async () => {
    const { user, fetchMock } = renderTela();
    const painel = await abrirConfiguracao(user);
    await within(painel).findByLabelText('CNAE Principal');

    await user.clear(within(painel).getByLabelText('Série NFe'));
    await user.type(within(painel).getByLabelText('Código Município (IBGE)'), '123');
    await user.type(within(painel).getByLabelText('CNAE Principal'), '1');
    await user.click(within(painel).getByRole('button', { name: 'Salvar Configuração' }));

    expect(await within(painel).findByText('Série NFe é obrigatório.')).toBeVisible();
    expect(within(painel).getAllByText('Formato inválido')).toHaveLength(2);
    expect(puts(fetchMock)).toHaveLength(0);
  });

  it('mostra o erro da API nos campos (400)', async () => {
    const fetchMock = api({
      rotas: {
        [CONFIG]: (init) =>
          init?.method === 'PUT'
            ? json(
                {
                  statusCode: 400,
                  code: 'VALIDATION_ERROR',
                  message: 'Dados inválidos',
                  details: [{ field: 'cscId', message: 'CSC ID inválido' }],
                },
                400,
              )
            : json(CONFIG_PADRAO),
      },
    });
    const { user } = renderTela(fetchMock);
    const painel = await abrirConfiguracao(user);

    await user.click(await within(painel).findByRole('button', { name: 'Salvar Configuração' }));

    expect(await within(painel).findByText('CSC ID inválido')).toBeVisible();
  });

  it('sem permissão de editar, os campos ficam desabilitados e não há botão de salvar', async () => {
    const somenteVer = PERMISSOES.filter((p) => p === 'regulatorio-qualidade.fiscal.ver');
    const { user } = renderTela(api({ usuario: { ...USUARIO_TESTE, permissoes: somenteVer } }));
    const painel = await abrirConfiguracao(user);

    expect(await within(painel).findByLabelText('Inscrição Estadual')).toBeDisabled();
    expect(within(painel).getByRole('combobox', { name: 'Ambiente' })).toBeDisabled();
    expect(
      within(painel).queryByRole('button', { name: 'Salvar Configuração' }),
    ).not.toBeInTheDocument();
  });

  it('avisa quando não consegue carregar a configuração', async () => {
    const { user } = renderTela(
      api({
        rotas: {
          [CONFIG]: () =>
            json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Erro interno' }, 500),
        },
      }),
    );
    const painel = await abrirConfiguracao(user);

    expect(
      await within(painel).findByText('Não foi possível carregar a configuração fiscal.'),
    ).toBeVisible();
  });
});

describe('Fiscal (/fiscal), idiomas', () => {
  const comIdioma = (idioma: 'en' | 'es') => ({
    ...USUARIO_TESTE,
    preferencias: { ...PREFERENCIAS_PADRAO, idioma },
  });

  it('em inglês: textos da tela, do grid e da validação traduzidos', async () => {
    const { user } = renderTela(api({ usuario: comIdioma('en') }));

    expect(await screen.findByRole('heading', { name: 'Tax Documents' })).toBeVisible();
    await screen.findByText('Cliente Fictício');
    expect(cabecalhos()).toEqual([
      'Type',
      'Number',
      'Series',
      'Customer',
      'Amount',
      'Status',
      'Issue Date',
    ]);
    expect(within(screen.getByRole('table')).getByText('Authorized')).toBeVisible();
    expect(screen.getByPlaceholderText('Search invoices...')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Settings' }));
    const painel = await screen.findByRole('tabpanel', { name: 'Settings' });
    await user.clear(await within(painel).findByLabelText('NFe Series'));
    await user.click(within(painel).getByRole('button', { name: 'Save Settings' }));

    expect(await within(painel).findByText('NFe Series is required.')).toBeVisible();
  });

  it('em espanhol traduz o título, os estados e a configuração', async () => {
    const { user } = renderTela(api({ usuario: comIdioma('es') }));

    expect(await screen.findByRole('heading', { name: 'Fiscal' })).toBeVisible();
    await screen.findByText('Cliente Fictício');
    expect(within(screen.getByRole('table')).getByText('Autorizada')).toBeVisible();
    expect(screen.getByPlaceholderText('Buscar facturas...')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Configuración' }));
    expect(await screen.findByLabelText('Inscripción Estatal')).toBeVisible();
  });
});
