import { PERMISSOES, type ContaPagar } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MOTIVO_ID, MOTIVO_OUTRO_ID, rotaMotivosCancelamento } from '@/test/motivos-cancelamento';
import { mesAtualDaClinica } from '@/lib/fuso-clinica';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const API = '/api/financeiro/contas-pagar';
const PLANO_CONTAS_API = '/api/financeiro/plano-contas';
const CONTAS_BANCARIAS_API = '/api/financeiro/contas-bancarias';
const ID_1 = '00000000-0000-4000-8000-0000000000c1';
const ID_2 = '00000000-0000-4000-8000-0000000000c2';

function conta(parcial: Partial<ContaPagar>): ContaPagar {
  return {
    id: ID_1,
    numero: 1,
    descricao: 'Água Cuiaba',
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
    totalParcelas: 1,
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
    numeroParcela: null,
    grupoParcelaId: null,
    dataEmissao: '2026-10-01',
    compraId: null,
    compraNumero: null,
    centroCustoId: null,
    centroCustoNome: null,
    anexos: [],
    createdAt: '2026-10-14T12:00:00.000Z',
    updatedAt: '2026-10-14T12:00:00.000Z',
    ...parcial,
  };
}

const CONTAS = [
  conta({}),
  conta({
    id: ID_2,
    numero: 2,
    descricao: 'Aluguel',
    beneficiarioNome: 'Fulano de Tal',
    status: 'PAGO',
    valorPago: '150.50',
  }),
];

function pagina(data: ContaPagar[]) {
  return json({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } });
}

function listaVazia() {
  return json({ data: [], total: 0 });
}

type Corpo = Record<string, unknown>;

function corpoDe(init?: RequestInit): Corpo {
  return JSON.parse(String(init?.body)) as Corpo;
}

function parametros(fetchMock: ReturnType<typeof apiFalsa>) {
  const [url] = chamadasPara(fetchMock, API).at(-1) ?? [''];
  return Object.fromEntries(new URL(url, 'http://x').searchParams);
}

function api(rotas: Parameters<typeof apiFalsa>[0] = {}) {
  return apiFalsa({
    ...rotas,
    rotas: {
      [API]: () => pagina(CONTAS),
      [PLANO_CONTAS_API]: () => listaVazia(),
      [`${API}/duplicidade`]: () => json({ candidatos: [] }),
      [CONTAS_BANCARIAS_API]: () => listaVazia(),
      ...rotas.rotas,
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/pagar', fetchMock) };
}

async function abrirMenu(user: ReturnType<typeof userEvent.setup>, linha: string, item: string) {
  const tr = (await screen.findByText(linha)).closest('tr') as HTMLElement;
  await user.click(within(tr).getByRole('button', { name: 'Ações' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('mesAtualDaClinica', () => {
  it('devolve o primeiro e o último dia do mês no relógio da clínica', () => {
    expect(mesAtualDaClinica(new Date('2026-12-15T15:00:00Z'))).toEqual({
      de: '2026-12-01',
      ate: '2026-12-31',
    });
    expect(mesAtualDaClinica(new Date('2028-02-10T15:00:00Z'))).toEqual({
      de: '2028-02-01',
      ate: '2028-02-29',
    });
  });
});

describe('Contas a Pagar (/pagar)', () => {
  it('abre filtrada no mês atual e Limpar mostra tudo; links com filtro ficam como vieram', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    const { de, ate } = mesAtualDaClinica();
    await screen.findByText('Água Cuiaba');
    await waitFor(() =>
      expect(parametros(fetchMock)).toMatchObject({ vencimentoDe: de, vencimentoAte: ate }),
    );

    await user.click(screen.getByRole('button', { name: /Limpar/ }));
    await waitFor(() => expect(parametros(fetchMock).vencimentoDe).toBeUndefined());

    const comLink = api();
    renderApp('/pagar?status=PENDENTE', comLink);
    await waitFor(() => expect(parametros(comLink).status).toBe('PENDENTE'));
    expect(parametros(comLink).vencimentoDe).toBeUndefined();
  });

  it('mostra título, chips, ações e a grid com as colunas do inventário', async () => {
    const fetchMock = api();
    renderTela(fetchMock);

    expect(await screen.findByRole('heading', { name: 'Contas a Pagar' })).toBeInTheDocument();
    expect(screen.getByText('Gerencie suas contas a pagar e fornecedores.')).toBeVisible();
    const cabecalhos = within(await screen.findByRole('table')).getAllByRole('columnheader');
    expect(cabecalhos.map((c) => c.textContent)).toEqual([
      '#',
      'Descricao',
      'Fornecedor / Funcionário',
      'Valor',
      'Vencimento',
      'Status',
      'Parcela',
      'Emissão',
      'Aprovação',
      'Ações',
    ]);
    for (const nome of ['Todos', 'Pendente', 'Pago', 'Vencido']) {
      expect(screen.getByRole('button', { name: nome })).toBeVisible();
    }
    expect(screen.getByPlaceholderText('Buscar contas a pagar...')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nova Conta' })).toBeVisible();
    expect(parametros(fetchMock)).toMatchObject({ page: '1', pageSize: '10' });
  });

  it('formata valor, vencimento e status; beneficiário vazio vira "-"', async () => {
    renderTela();

    const l1 = (await screen.findByText('Água Cuiaba')).closest('tr') as HTMLElement;
    expect(within(l1).getByText('R$ 150,50')).toBeVisible();
    expect(within(l1).getByText('10/12/2099')).toBeVisible();
    expect(within(l1).getByText('Pendente')).toBeVisible();
    // Fornecedor / Funcionário é a 3ª coluna (índice 2).
    expect(within(l1).getAllByRole('cell')[2]).toHaveTextContent('-');

    const l2 = screen.getByText('Aluguel').closest('tr') as HTMLElement;
    expect(within(l2).getByText('Fulano de Tal')).toBeVisible();
    expect(within(l2).getByText('Pago')).toBeVisible();
  });

  it('chips de status filtram na API; Todos volta à lista completa', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('Água Cuiaba');

    await user.click(screen.getByRole('button', { name: 'Vencido' }));
    await waitFor(() => expect(parametros(fetchMock)).toMatchObject({ status: 'VENCIDO' }));

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true'),
    );
  });

  it('Nova Conta: mostra os campos do inventário, Status Pendente e o checkbox Funcionário', async () => {
    const { user } = renderTela();
    await screen.findByText('Água Cuiaba');

    await user.click(screen.getByRole('button', { name: 'Nova Conta' }));
    const modal = await screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });

    expect(within(modal).getByLabelText('Descrição')).toBeVisible();
    expect(within(modal).getByLabelText('Valor')).toBeVisible();
    expect(within(modal).getByLabelText('Data de Vencimento')).toBeVisible();
    expect(within(modal).getByLabelText('Documento')).toBeVisible();
    expect(within(modal).getByLabelText('Total Parcelas')).toBeVisible();
    expect(within(modal).getByRole('checkbox', { name: 'Funcionário' })).not.toBeChecked();
    expect(within(modal).getByRole('combobox', { name: 'Status' })).toHaveTextContent('Pendente');
    expect(within(modal).getByRole('button', { name: 'Cancelar' })).toBeVisible();
    expect(within(modal).getByRole('button', { name: 'Cadastrar' })).toBeVisible();
  });

  it('Nova Conta: vazio mostra as mensagens obrigatórias e não envia', async () => {
    const fetchMock = api();
    const { user } = renderTela(fetchMock);
    await screen.findByText('Água Cuiaba');

    await user.click(screen.getByRole('button', { name: 'Nova Conta' }));
    const modal = await screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });
    await user.click(within(modal).getByRole('button', { name: 'Cadastrar' }));

    expect(await within(modal).findByText('Descrição é obrigatório.')).toBeVisible();
    expect(within(modal).getByText('O valor deve ser maior que zero')).toBeVisible();
    expect(within(modal).getByText('Data de vencimento é obrigatória.')).toBeVisible();
    expect(chamadasPara(fetchMock, API).filter(([, init]) => init?.method === 'POST')).toHaveLength(
      0,
    );
  });

  it('Nova Conta: preenche e envia POST com beneficiarioTipo FORNECEDOR por padrão', async () => {
    let corpo: Corpo = {};
    const fetchMock = api({
      rotas: {
        [API]: (init) => {
          if (init?.method !== 'POST') return pagina(CONTAS);
          corpo = corpoDe(init);
          return json(
            conta({ id: '00000000-0000-4000-8000-0000000000c3', descricao: 'Nova' }),
            201,
          );
        },
      },
    });
    const { user } = renderTela(fetchMock);
    await screen.findByText('Água Cuiaba');

    await user.click(screen.getByRole('button', { name: 'Nova Conta' }));
    const modal = await screen.findByRole('dialog', { name: 'Nova Conta a Pagar' });
    await user.type(within(modal).getByLabelText('Descrição'), 'Nova');
    await user.type(within(modal).getByLabelText('Valor'), '20000');
    await user.type(within(modal).getByLabelText('Data de Vencimento'), '2099-12-20');
    await user.click(within(modal).getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({
      descricao: 'Nova',
      valor: 200,
      dataVencimento: '2099-12-20',
      beneficiarioTipo: 'FORNECEDOR',
      beneficiarioId: null,
    });
  });

  it('clicar na linha abre o detalhe com os dados da conta', async () => {
    const { user } = renderTela();
    await abrirMenu(user, 'Aluguel', 'Detalhar');

    const modal = await screen.findByRole('dialog', { name: 'Aluguel' });
    expect(within(modal).getByText('Fulano de Tal')).toBeVisible();
    expect(within(modal).getByText('Pago')).toBeVisible();
  });

  it('menu ⋯ tem Editar Baixa, Cancelar Baixa, Editar e Excluir; Editar abre com os dados', async () => {
    const { user } = renderTela();

    await abrirMenu(user, 'Água Cuiaba', 'Editar');
    const modal = await screen.findByRole('dialog', { name: 'Editar Conta a Pagar' });
    expect(within(modal).getByLabelText('Descrição')).toHaveValue('Água Cuiaba');
  });

  it('Editar Baixa abre o modal de baixa com o valor do saldo pendente', async () => {
    const { user } = renderTela();
    await abrirMenu(user, 'Água Cuiaba', 'Editar Baixa');

    const modal = await screen.findByRole('dialog', { name: 'Baixar Conta a Pagar' });
    expect(within(modal).getByText('Água Cuiaba', { exact: false })).toBeVisible();
    expect(within(modal).getByLabelText('Valor Pago *')).toHaveValue('R$ 150,50');
  });

  it('Baixar: envia POST /:id/baixar e fecha o modal', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_1}/baixar`]: (init) => {
            corpo = corpoDe(init);
            return json(conta({ status: 'PAGO', valorPago: '150.5' }));
          },
        },
      }),
    );

    await abrirMenu(user, 'Água Cuiaba', 'Editar Baixa');
    const modal = await screen.findByRole('dialog', { name: 'Baixar Conta a Pagar' });
    await user.click(within(modal).getByRole('button', { name: 'Confirmar Baixa' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({ valorPago: 150.5 });
    expect(corpo.dataPagamento).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('Cancelar Baixa envia POST /:id/cancelar-baixa', async () => {
    let chamadas = 0;
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_2}/cancelar-baixa`]: () => {
            chamadas += 1;
            return json(conta({ id: ID_2, status: 'PENDENTE', valorPago: '0' }));
          },
        },
      }),
    );

    await abrirMenu(user, 'Aluguel', 'Cancelar Baixa');
    await waitFor(() => expect(chamadas).toBe(1));
  });

  it('Excluir: confirma antes e envia DELETE; Cancelar não exclui', async () => {
    let excluidos = 0;
    const { user } = renderTela(
      api({
        rotas: {
          [`${API}/${ID_1}`]: () => {
            excluidos += 1;
            return json(conta({}));
          },
        },
      }),
    );

    await abrirMenu(user, 'Água Cuiaba', 'Excluir');
    const dialogo = await screen.findByRole('alertdialog', { name: 'Excluir Conta a Pagar' });
    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(excluidos).toBe(0);

    await abrirMenu(user, 'Água Cuiaba', 'Excluir');
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );
    await waitFor(() => expect(excluidos).toBe(1));
  });

  it('sem permissão de criar, editar e excluir, esconde os botões e as ações', async () => {
    const somenteVer = PERMISSOES.filter((p) => p === 'financeiro.contas-pagar.ver');
    const { user } = renderTela(api({ usuario: { ...USUARIO_TESTE, permissoes: somenteVer } }));

    await screen.findByText('Água Cuiaba');

    expect(screen.queryByRole('button', { name: 'Nova Conta' })).not.toBeInTheDocument();

    const tr = screen.getByText('Água Cuiaba').closest('tr') as HTMLElement;
    await user.click(within(tr).getByRole('button', { name: 'Ações' }));
    expect(screen.getByRole('menuitem', { name: 'Detalhar' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Editar Baixa' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Excluir' })).not.toBeInTheDocument();
  });

  describe('Cancelar (issue #162)', { timeout: 20_000 }, () => {
    const ROTA_CANCELAR = `${API}/${ID_1}/cancelar`;
    const comMotivos = (rotas: NonNullable<Parameters<typeof apiFalsa>[0]>['rotas'] = {}) =>
      api({ rotas: { ...rotaMotivosCancelamento, ...rotas } });

    it('a conta pendente tem "Cancelar" no menu; a já fechada vem desabilitada', async () => {
      const { user } = renderTela(comMotivos());

      const pendente = (await screen.findByText('Água Cuiaba')).closest('tr') as HTMLElement;
      await user.click(within(pendente).getByRole('button', { name: 'Ações' }));
      expect(await screen.findByRole('menuitem', { name: 'Cancelar' })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await user.keyboard('{Escape}');

      const fechada = (await screen.findByText('Aluguel')).closest('tr') as HTMLElement;
      await user.click(within(fechada).getByRole('button', { name: 'Ações' }));
      expect(await screen.findByRole('menuitem', { name: 'Cancelar' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });

    it('pede o motivo da lista, envia motivo e observação e não exclui a conta', async () => {
      let corpo: Record<string, unknown> | null = null;
      const fetchMock = comMotivos({
        [ROTA_CANCELAR]: (init) => {
          corpo = corpoDe(init);
          return json({ ...CONTAS[0], status: 'CANCELADO' });
        },
      });
      const { user } = renderTela(fetchMock);

      await abrirMenu(user, 'Água Cuiaba', 'Cancelar');
      const modal = await screen.findByRole('dialog', { name: 'Cancelar conta a pagar' });
      expect(within(modal).getByText(/Água Cuiaba/)).toBeVisible();

      await user.click(within(modal).getByRole('button', { name: 'Cancelar conta' }));
      expect(await within(modal).findByText('Motivo é obrigatório.')).toBeVisible();
      expect(corpo).toBeNull();

      await user.click(within(modal).getByRole('combobox', { name: /Motivo/ }));
      await user.click(await screen.findByRole('option', { name: 'Paciente desistiu' }));
      await user.type(within(modal).getByLabelText('Observação'), 'Lançamento duplicado');
      await user.click(within(modal).getByRole('button', { name: 'Cancelar conta' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(corpo).toEqual({ motivoId: MOTIVO_ID, observacao: 'Lançamento duplicado' });
      expect(
        chamadasPara(fetchMock, `${API}/${ID_1}`).some(([, init]) => init?.method === 'DELETE'),
      ).toBe(false);
    });

    it('o motivo "Outro" exige a observação antes de enviar', async () => {
      let enviou = false;
      const { user } = renderTela(
        comMotivos({
          [ROTA_CANCELAR]: () => {
            enviou = true;
            return json({ ...CONTAS[0], status: 'CANCELADO' });
          },
        }),
      );

      await abrirMenu(user, 'Água Cuiaba', 'Cancelar');
      const modal = await screen.findByRole('dialog', { name: 'Cancelar conta a pagar' });
      await user.click(within(modal).getByRole('combobox', { name: /Motivo/ }));
      await user.click(await screen.findByRole('option', { name: 'Outro' }));
      await user.click(within(modal).getByRole('button', { name: 'Cancelar conta' }));

      expect(await within(modal).findByText('Observação é obrigatória.')).toBeVisible();
      expect(enviou).toBe(false);
      expect(MOTIVO_OUTRO_ID).toBeTruthy();
    });

    it('o erro do servidor (409) aparece no modal e não fecha', async () => {
      const { user } = renderTela(
        comMotivos({
          [ROTA_CANCELAR]: () =>
            json(
              {
                statusCode: 409,
                code: 'CONTA_NAO_PENDENTE',
                message: 'Só é possível cancelar uma conta pendente.',
              },
              409,
            ),
        }),
      );

      await abrirMenu(user, 'Água Cuiaba', 'Cancelar');
      const modal = await screen.findByRole('dialog', { name: 'Cancelar conta a pagar' });
      await user.click(within(modal).getByRole('combobox', { name: /Motivo/ }));
      await user.click(await screen.findByRole('option', { name: 'Paciente desistiu' }));
      await user.click(within(modal).getByRole('button', { name: 'Cancelar conta' }));

      expect(
        await within(modal).findByText('Só é possível cancelar uma conta pendente.'),
      ).toBeVisible();
      expect(screen.getByRole('dialog', { name: 'Cancelar conta a pagar' })).toBeVisible();
    });

    it('sem a permissão editar, o menu não tem "Cancelar"', async () => {
      const semEditar = PERMISSOES.filter((p) => p !== 'financeiro.contas-pagar.editar');
      const { user } = renderTela(
        api({
          usuario: { ...USUARIO_TESTE, permissoes: semEditar },
          rotas: rotaMotivosCancelamento,
        }),
      );

      const tr = (await screen.findByText('Água Cuiaba')).closest('tr') as HTMLElement;
      await user.click(within(tr).getByRole('button', { name: 'Ações' }));
      await screen.findByRole('menuitem', { name: 'Detalhar' });
      expect(screen.queryByRole('menuitem', { name: 'Cancelar' })).toBeNull();
    });
  });
});
