import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type AtendimentoEmCurso,
  type AtendimentoMedicoItem,
  type Evolucao,
  type HistoricoAtendimento,
  type PacienteDadosAtendimento,
  type PagamentoAtendimento,
  type Receita,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { horaLocal, somarDias } from '@/features/comercial-atendimento/agenda/agenda-datas';
import { hojeISO } from '@/lib/datas';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

afterEach(() => aplicarIdioma('pt-BR'));

const API = '/api/consultorio-assistencial/atendimento-medico';
// Dia fixo diferente de hoje: o "Hoje" precisa gerar uma consulta nova.
const DIA = '2026-10-14';
const ID_CONFIRMADO = '00000000-0000-4000-8000-0000000000c1';
const ID_CANCELADO = '00000000-0000-4000-8000-0000000000c2';
const ID_EM_ATENDIMENTO = '00000000-0000-4000-8000-0000000000c3';
const ID_PACIENTE = '00000000-0000-4000-8000-0000000000b1';
const ID_PROFISSIONAL = '00000000-0000-4000-8000-0000000000a1';
const ID_ATENDIMENTO = '00000000-0000-4000-8000-0000000000d1';

function item(
  id: string,
  inicio: string,
  extra: Partial<AtendimentoMedicoItem> = {},
): AtendimentoMedicoItem {
  return {
    id,
    inicio,
    pacienteId: ID_PACIENTE,
    pacienteNome: 'Paciente Fictício',
    profissionalId: ID_PROFISSIONAL,
    profissionalNome: 'Dra. Fictícia',
    procedimento: null,
    status: 'AGENDADO',
    pago: false,
    ...extra,
  };
}

const CONFIRMADO = item(ID_CONFIRMADO, `${DIA}T11:00:00.000Z`, {
  pacienteNome: 'Ana Fictícia',
  procedimento: 'Procedimento',
  status: 'CONFIRMADO',
});
const CANCELADO = item(ID_CANCELADO, `${DIA}T12:00:00.000Z`, {
  pacienteNome: 'Bruno Fictício',
  status: 'CANCELADO',
});
const EM_ATENDIMENTO = item(ID_EM_ATENDIMENTO, `${DIA}T13:00:00.000Z`, {
  pacienteNome: 'Carla Fictícia',
  status: 'EM_ATENDIMENTO',
  pago: true,
});

const ATENDIMENTO: AtendimentoEmCurso = {
  id: ID_ATENDIMENTO,
  agendamentoId: ID_CONFIRMADO,
  status: 'EM_ANDAMENTO',
  iniciadoEm: `${DIA}T11:05:00.000Z`,
  finalizadoEm: null,
};

const EVOLUCAO: Evolucao = {
  id: '00000000-0000-4000-8000-0000000000e1',
  atendimentoId: ID_ATENDIMENTO,
  tipo: 'DIAGNOSTICO',
  texto: 'Texto fictício da evolução',
  profissionalNome: 'Dra. Fictícia',
  createdAt: `${DIA}T11:10:00.000Z`,
};

const DADOS: PacienteDadosAtendimento = {
  id: ID_PACIENTE,
  nome: 'Ana Fictícia',
  documento: '00000000191',
  rg: null,
  dataNascimento: '1980-05-10',
  sexo: 'FEMININO',
  telefone: '11900000000',
  email: 'ana@example.com',
  endereco: 'Rua Fictícia, 10',
  cidade: 'Cidade Teste',
  uf: 'MT',
  observacoes: 'Observação fictícia',
};

const ID_PIX = '00000000-0000-4000-8000-0000000000f1';

const PAGAMENTO: PagamentoAtendimento = {
  valorConsulta: 250,
  recebido: 0,
  saldo: 250,
  pago: false,
  recebimentos: [],
  formasPagamento: [{ id: ID_PIX, label: 'PIX', descricao: 'Receber' }],
  voucher: { formaId: null, uso: null, resumo: null },
};

const ID_VOUCHER = '00000000-0000-4000-8000-0000000000f2';
const ID_CONTRATO = '00000000-0000-4000-8000-0000000000f3';
const RESUMO_VOUCHERS = {
  contratoId: ID_CONTRATO,
  contratoNumero: 12,
  vouchersMensais: 26,
  valorVoucher: 250,
  total: 208,
  usados: 8,
  saldo: 200,
  valorTotal: 52000,
  valorConsumido: 2000,
  anteriores: 0,
};
const USO_VOUCHER = {
  id: '00000000-0000-4000-8000-0000000000f4',
  contratoId: ID_CONTRATO,
  agendamentoId: ID_CONFIRMADO,
  numero: 4,
  valor: 250,
  usadoEm: `${DIA}T11:30:00.000Z`,
};
const PAGAMENTO_COM_VOUCHER: PagamentoAtendimento = {
  ...PAGAMENTO,
  formasPagamento: [
    { id: ID_PIX, label: 'PIX', descricao: 'Receber' },
    { id: ID_VOUCHER, label: 'Voucher', descricao: 'Receber' },
  ],
  voucher: { formaId: ID_VOUCHER, uso: null, resumo: RESUMO_VOUCHERS },
};

const HISTORICO: HistoricoAtendimento = {
  id: ID_ATENDIMENTO,
  agendamentoId: ID_CONFIRMADO,
  status: 'FINALIZADO',
  iniciadoEm: `${DIA}T11:05:00.000Z`,
  finalizadoEm: `${DIA}T11:40:00.000Z`,
  profissionalNome: 'Dra. Fictícia',
  evolucoes: [
    {
      id: '00000000-0000-4000-8000-0000000000e3',
      tipo: 'EVOLUCAO',
      texto: 'Evolução antiga fictícia',
      createdAt: `${DIA}T11:10:00.000Z`,
    },
  ],
  totalReceitas: 1,
};

const ORCAMENTO = {
  id: '00000000-0000-4000-8000-0000000000f2',
  numero: 42,
  data: `${DIA}T10:00:00.000Z`,
  pacienteId: ID_PACIENTE,
  cliente: 'Ana Fictícia',
  formaPagamentoId: null,
  formaPagamento: null,
  observacoes: null,
  descontoTipo: 'valor',
  descontoValor: '0',
  subtotal: '300',
  total: '300',
  status: 'PENDENTE',
  itens: [
    {
      id: '00000000-0000-4000-8000-0000000000f3',
      origem: 'servico',
      origemId: '00000000-0000-4000-8000-0000000000f4',
      descricao: 'Consulta fictícia',
      quantidade: 1,
      valorUnitario: '300',
      desconto: '0',
      total: '300',
    },
  ],
};

function pagina<T>(data: T[], pageSize = 100) {
  return json({ data, meta: { page: 1, pageSize, total: data.length, totalPages: 1 } });
}

const corpoDe = (init?: RequestInit) => JSON.parse(String(init?.body)) as Record<string, unknown>;
const ehPost = (init?: RequestInit) => init?.method === 'POST';

function queryDe(fetchMock: ReturnType<typeof apiFalsa>, caminho = API) {
  const ultima = chamadasPara(fetchMock, caminho).at(-1)?.[0] ?? '';
  return Object.fromEntries(new URLSearchParams(ultima.split('?')[1] ?? ''));
}

/** API falsa com estado: o "Atender" passa a devolver o atendimento no detalhe. */
function api({
  evolucoes = [] as Evolucao[],
  permissoes = [...PERMISSOES] as string[],
  pagamento = PAGAMENTO,
  idioma = 'pt-BR' as 'pt-BR' | 'en',
} = {}) {
  let atendimento: AtendimentoEmCurso | null = null;
  const historico = [...evolucoes];
  const receitas: Receita[] = [];
  return apiFalsa({
    usuario: {
      ...USUARIO_TESTE,
      permissoes: permissoes as typeof USUARIO_TESTE.permissoes,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma },
    },
    rotas: {
      [API]: () => pagina([CONFIRMADO, CANCELADO, EM_ATENDIMENTO]),
      [`${API}/${ID_CONFIRMADO}`]: () =>
        json({
          agendamento: atendimento ? { ...CONFIRMADO, status: 'EM_ATENDIMENTO' } : CONFIRMADO,
          atendimento,
        }),
      [`${API}/${ID_CONFIRMADO}/iniciar`]: () => {
        atendimento = ATENDIMENTO;
        return json(ATENDIMENTO, 201);
      },
      [`${API}/${ID_CONFIRMADO}/evolucoes`]: (init) => {
        if (ehPost(init)) {
          const nova = {
            ...EVOLUCAO,
            ...corpoDe(init),
            id: '00000000-0000-4000-8000-0000000000e2',
          };
          historico.unshift(nova as Evolucao);
          return json(nova, 201);
        }
        return pagina(historico);
      },
      [`${API}/${ID_CONFIRMADO}/paciente`]: () => json(DADOS),
      [`${API}/${ID_CONFIRMADO}/receitas`]: (init) => {
        if (ehPost(init)) {
          const nova = {
            id: '00000000-0000-4000-8000-0000000000e9',
            atendimentoId: ID_ATENDIMENTO,
            profissionalNome: 'Dra. Fictícia',
            createdAt: `${DIA}T11:20:00.000Z`,
            observacoes: null,
            ...corpoDe(init),
          } as Receita;
          receitas.unshift(nova);
          return json(nova, 201);
        }
        return pagina(receitas);
      },
      [`${API}/protocolos`]: () =>
        pagina([
          {
            id: '00000000-0000-4000-8000-0000000000e7',
            nome: 'Limpeza de pele',
            categoria: 'Estética',
            texto: 'Aplicar 2x ao dia',
          },
        ]),
      [`${API}/protocolos/categorias`]: () => json({ data: ['Estética'] }),
      [`${API}/${ID_CONFIRMADO}/pagamento`]: () => json(pagamento),
      [`${API}/${ID_CONFIRMADO}/voucher`]: (init) =>
        json(
          init?.method === 'DELETE' ? USO_VOUCHER : { ...USO_VOUCHER, numero: 5 },
          init?.method === 'DELETE' ? 200 : 201,
        ),
      [`${API}/${ID_CONFIRMADO}/recebimentos`]: (init) =>
        json(
          {
            id: '00000000-0000-4000-8000-0000000000e8',
            agendamentoId: ID_CONFIRMADO,
            formaPagamentoNome: 'PIX',
            recebidoEm: `${DIA}T11:30:00.000Z`,
            ...corpoDe(init),
          },
          201,
        ),
      [`${API}/${ID_CONFIRMADO}/historico`]: () => pagina([HISTORICO]),
      [`${API}/${ID_CONFIRMADO}/finalizar`]: () => {
        atendimento = {
          ...ATENDIMENTO,
          status: 'FINALIZADO',
          finalizadoEm: `${DIA}T11:45:00.000Z`,
        };
        return json(atendimento, 201);
      },
      '/api/comercial-atendimento/orcamentos': () => pagina([ORCAMENTO]),
      '/api/comercial-atendimento/orcamentos/catalogo': () => pagina([]),
      '/api/lookups/profissionais': () =>
        json({
          data: [{ id: ID_PROFISSIONAL, label: 'Dra. Fictícia', descricao: null }],
          meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        }),
    },
  });
}

function renderTela(caminho = `/atendimento-medico?data=${DIA}`, fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp(caminho, fetchMock) };
}

async function linhaDe(nome: string) {
  const celula = await screen.findByText(nome);
  return celula.closest('tr') as HTMLElement;
}

describe('Atendimento Médico (/atendimento-medico)', () => {
  it('lista os agendamentos do dia com hora, status, pagamento e contador', async () => {
    const { fetchMock } = renderTela();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Atendimento Médico' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Gerencie os atendimentos do dia. Clique em um agendamento para iniciar.'),
    ).toBeVisible();

    const linha = await linhaDe('Ana Fictícia');
    expect(within(linha).getByText(horaLocal(CONFIRMADO.inicio))).toBeVisible();
    expect(within(linha).getByText('Dra. Fictícia')).toBeVisible();
    expect(within(linha).getByText('Procedimento')).toBeVisible();
    expect(within(linha).getByText('Confirmado')).toBeVisible();
    expect(within(linha).getByText('Não Pago')).toBeVisible();
    expect(within(await linhaDe('Carla Fictícia')).getByText('Pago')).toBeVisible();

    const cabecalhos = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(cabecalhos).toEqual([
      'Hora',
      'Paciente',
      'Profissional',
      'Procedimento',
      'Status',
      'Pgto',
      'Ações',
    ]);
    expect(screen.getByText(/14\/10\/2026 -/).textContent).toMatch(/3\s*atendimento\(s\)/);
    expect(queryDe(fetchMock)).toMatchObject({ data: DIA, pageSize: '100' });
  });

  it('cancelado: sem pagamento e "Atender" desabilitado', async () => {
    renderTela();
    const linha = await linhaDe('Bruno Fictício');
    expect(within(linha).getByText('Cancelado')).toBeVisible();
    expect(within(linha).queryByText('Não Pago')).not.toBeInTheDocument();
    expect(within(linha).getByRole('button', { name: 'Atender Bruno Fictício' })).toBeDisabled();
  });

  it('navega pelos dias: anterior, próximo, data e "Hoje"', async () => {
    const { user, fetchMock } = renderTela();
    await linhaDe('Ana Fictícia');

    await user.click(screen.getByRole('button', { name: 'Próximo dia' }));
    await waitFor(() => expect(queryDe(fetchMock).data).toBe(somarDias(DIA, 1)));

    await user.click(screen.getByRole('button', { name: 'Dia anterior' }));
    await user.click(screen.getByRole('button', { name: 'Dia anterior' }));
    await waitFor(() => expect(queryDe(fetchMock).data).toBe(somarDias(DIA, -1)));

    await user.click(screen.getByRole('button', { name: 'Hoje' }));
    await waitFor(() => expect(queryDe(fetchMock).data).toBe(hojeISO()));
    expect(screen.getByLabelText('Data')).toHaveValue(hojeISO());
  });

  it('envia o filtro de status e de profissional da URL', async () => {
    const { fetchMock } = renderTela(
      `/atendimento-medico?data=${DIA}&status=AGUARDANDO&profissionalId=${ID_PROFISSIONAL}`,
    );
    await linhaDe('Ana Fictícia');
    expect(queryDe(fetchMock)).toMatchObject({
      data: DIA,
      status: 'AGUARDANDO',
      profissionalId: ID_PROFISSIONAL,
    });
  });

  it('"Atender" inicia o atendimento e abre o detalhe com a evolução', async () => {
    const { user, fetchMock } = renderTela();

    await user.click(
      within(await linhaDe('Ana Fictícia')).getByRole('button', { name: 'Atender Ana Fictícia' }),
    );

    expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/iniciar`)).toHaveLength(1);
    expect(await screen.findByRole('heading', { level: 2, name: 'Ana Fictícia' })).toBeVisible();
    expect(screen.getByText(/Procedimento - .* \| Dr\(a\)\. Dra\. Fictícia/)).toBeVisible();
    expect(await screen.findByText('Nova Evolução')).toBeVisible();
    expect(screen.getByText('Em Atendimento')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Iniciar Atendimento' })).not.toBeInTheDocument();
  });

  it('em atendimento: "Atender" só abre o detalhe, sem iniciar de novo', async () => {
    const { user, fetchMock } = renderTela();
    await user.click(
      within(await linhaDe('Carla Fictícia')).getByRole('button', {
        name: 'Atender Carla Fictícia',
      }),
    );
    await waitFor(() =>
      expect(chamadasPara(fetchMock, `${API}/${ID_EM_ATENDIMENTO}`).length).toBeGreaterThan(0),
    );
    expect(chamadasPara(fetchMock, `${API}/${ID_EM_ATENDIMENTO}/iniciar`)).toHaveLength(0);
  });

  it('clique na linha abre o detalhe sem iniciar; "Iniciar Atendimento" inicia', async () => {
    const { user, fetchMock } = renderTela();

    await user.click(await screen.findByText('Ana Fictícia'));
    expect(await screen.findByText('Inicie o atendimento primeiro')).toBeVisible();
    expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/iniciar`)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Iniciar Atendimento' }));
    expect(await screen.findByText('Nova Evolução')).toBeVisible();
    expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/iniciar`)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Atendimento Médico' }),
    ).toBeVisible();
  });

  it('evolução: valida o texto, salva com o tipo e mostra no histórico', async () => {
    const { user, fetchMock } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('button', { name: 'Iniciar Atendimento' }));
    expect(await screen.findByText('Nenhuma evolução registrada')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Salvar Evolução' }));
    expect(await screen.findByText('Evolução é obrigatória.')).toBeVisible();

    await user.click(screen.getByRole('combobox', { name: 'Tipo' }));
    await user.click(await screen.findByRole('option', { name: 'Diagnóstico' }));
    await user.type(screen.getByRole('textbox', { name: /Evolução/ }), 'Hipótese fictícia');
    expect(screen.getByText('17 caracteres')).toBeVisible();
    await user.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => {
      const post = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/evolucoes`).find(([, init]) =>
        ehPost(init),
      );
      expect(corpoDe(post?.[1])).toEqual({ tipo: 'DIAGNOSTICO', texto: 'Hipótese fictícia' });
    });
    const lista = await screen.findByRole('list', { name: 'Evoluções' });
    expect(within(lista).getByText('Hipótese fictícia')).toBeVisible();
    expect(within(lista).getByText('Diagnóstico')).toBeVisible();
  });

  it('"Receitas" e "Solic. Exames" abrem a lista vazia', async () => {
    const { user } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('button', { name: 'Iniciar Atendimento' }));

    await user.click(await screen.findByRole('button', { name: 'Receitas' }));
    expect(await screen.findByText('Nenhuma receita cadastrada.')).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Solic. Exames' }));
    expect(await screen.findByText('Nenhuma solicitação de exame cadastrada.')).toBeVisible();
  });

  it('aba Dados mostra informações pessoais, contato e observações', async () => {
    const { user } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);

    await user.click(await screen.findByRole('tab', { name: 'Dados' }));
    expect(await screen.findByText('Informações Pessoais')).toBeVisible();
    expect(screen.getByText('000.000.001-91')).toBeVisible();
    expect(screen.getByText('Feminino')).toBeVisible();
    expect(screen.getByText('ana@example.com')).toBeVisible();
    expect(screen.getByText('Rua Fictícia, 10')).toBeVisible();
    expect(screen.getByText('Cidade Teste/MT')).toBeVisible();
    expect(screen.getByText('Observação fictícia')).toBeVisible();
  });

  it('sem permissão de criar: não mostra "Atender" para iniciar nem "Iniciar Atendimento"', async () => {
    const fetchMock = api({
      evolucoes: [EVOLUCAO],
      permissoes: ['consultorio-assistencial.atendimento-medico.ver'],
    });
    renderTela(`/atendimento-medico?data=${DIA}`, fetchMock);

    const linha = await linhaDe('Ana Fictícia');
    expect(within(linha).queryByRole('button', { name: /Atender/ })).not.toBeInTheDocument();
    expect(
      within(await linhaDe('Carla Fictícia')).getByRole('button', { name: /Atender/ }),
    ).toBeEnabled();

    await userEvent.setup().click(screen.getByText('Ana Fictícia'));
    expect(await screen.findByText('Inicie o atendimento primeiro')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Iniciar Atendimento' })).not.toBeInTheDocument();
  });
  it('aba Receita: Memed desabilitado, protocolo entra no texto e a receita é salva', async () => {
    const { user, fetchMock } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('tab', { name: 'Receita' }));
    expect(await screen.findByText('Inicie o atendimento primeiro')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Abrir Receita Memed' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Iniciar Atendimento' }));
    expect(await screen.findByText('Nenhuma receita anterior')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Salvar Receita' }));
    expect(await screen.findByText('Receita é obrigatória.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Protocolos' }));
    expect(await screen.findByText('Selecionar Protocolo/Receita')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: /Limpeza de pele/ }));
    expect(screen.getByRole('textbox', { name: /Receita/ })).toHaveValue(
      'Limpeza de pele\nAplicar 2x ao dia',
    );

    await user.click(screen.getByRole('checkbox', { name: 'Receita Amarela (Controlada)' }));
    await user.click(screen.getByRole('combobox', { name: 'Validade' }));
    await user.click(await screen.findByRole('option', { name: '90 dias' }));
    await user.click(screen.getByRole('button', { name: 'Salvar Receita' }));

    await waitFor(() => {
      const post = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/receitas`).find(([, init]) =>
        ehPost(init),
      );
      expect(corpoDe(post?.[1])).toEqual({
        tipo: 'EVOLUCAO',
        controlada: true,
        validadeDias: 90,
        texto: 'Limpeza de pele\nAplicar 2x ao dia',
        observacoes: null,
      });
    });
    const lista = await screen.findByRole('list', { name: 'Receitas' });
    expect(within(lista).getByText('Controlada')).toBeVisible();
    expect(within(lista).getByText('Validade: 90 dias')).toBeVisible();
  });

  it('aba Pagamento: "!" pendente, resumo e registro do recebimento', async () => {
    const { user, fetchMock } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    const aba = await screen.findByRole('tab', { name: /^Pagamento/ });
    expect(within(aba).getByRole('img', { name: 'Pagamento pendente' })).toBeVisible();

    await user.click(aba);
    expect(await screen.findByText('Registrar Recebimento')).toBeVisible();
    expect(screen.getByText('Não Pago')).toBeVisible();
    expect(screen.getByText('Valor da consulta')).toBeVisible();
    expect(screen.getByText(/Cartão se lança pela/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Registrar Pagamento' }));
    expect(await screen.findByText('Forma de pagamento é obrigatória.')).toBeVisible();

    await user.click(screen.getByRole('combobox', { name: /Forma de Pagamento/ }));
    await user.click(await screen.findByRole('option', { name: 'PIX' }));
    await user.click(screen.getByRole('button', { name: 'Registrar Pagamento' }));

    await waitFor(() => {
      const [, init] = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/recebimentos`)[0] ?? [];
      expect(corpoDe(init)).toEqual({ valor: 250, formaPagamentoId: ID_PIX });
    });
  });

  async function abrirPagamento(pagamento: PagamentoAtendimento, idioma: 'pt-BR' | 'en' = 'pt-BR') {
    const tela = renderTela(
      `/atendimento-medico?agendamento=${ID_CONFIRMADO}`,
      api({ pagamento, idioma }),
    );
    await tela.user.click(await screen.findByRole('tab', { name: /^Pagamento/ }));
    await screen.findByText('Registrar Recebimento');
    return tela;
  }

  async function escolherForma(user: ReturnType<typeof userEvent.setup>, nome: string) {
    await user.click(screen.getByRole('combobox', { name: /Forma de Pagamento/ }));
    await user.click(await screen.findByRole('option', { name: nome }));
  }

  it('?aba=pagamento (atalho da Agenda, #393) abre direto a aba Pagamento', async () => {
    renderTela(
      `/atendimento-medico?agendamento=${ID_CONFIRMADO}&aba=pagamento`,
      api({ pagamento: PAGAMENTO_COM_VOUCHER }),
    );

    expect(await screen.findByText('Registrar Recebimento')).toBeVisible();
    expect(screen.getByRole('tab', { name: /^Pagamento/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('sem ?aba, o detalhe abre na Evolução', async () => {
    renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);

    expect(await screen.findByRole('tab', { name: /^Evolução/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByText('Registrar Recebimento')).not.toBeInTheDocument();
  });

  describe('Voucher da permuta (#388)', () => {
    it('com a forma Voucher, troca o botão por "Lançar crédito do profissional" e não pede valor', async () => {
      const { user, fetchMock } = await abrirPagamento(PAGAMENTO_COM_VOUCHER);
      expect(screen.getByLabelText(/Valor a Receber/)).toBeVisible();

      await escolherForma(user, 'Voucher');
      expect(screen.queryByLabelText(/Valor a Receber/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar Pagamento' })).not.toBeInTheDocument();
      expect(screen.getByText(/200 de 208 vouchers disponíveis/)).toBeVisible();
      expect(screen.getByText('Contrato nº 12', { exact: false })).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Lançar crédito do profissional' }));
      await waitFor(() => {
        const [, init] = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/voucher`)[0] ?? [];
        expect(init?.method).toBe('POST');
      });
      expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/recebimentos`)).toHaveLength(0);
    });

    it('sem contrato de permuta ou sem saldo, o botão fica desabilitado com o motivo', async () => {
      const semContrato = await abrirPagamento({
        ...PAGAMENTO_COM_VOUCHER,
        voucher: { formaId: ID_VOUCHER, uso: null, resumo: null },
      });
      await escolherForma(semContrato.user, 'Voucher');
      expect(screen.getByText(/não tem contrato de permuta vigente/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Lançar crédito do profissional' })).toBeDisabled();
    });

    it('sem saldo no contrato', async () => {
      const { user } = await abrirPagamento({
        ...PAGAMENTO_COM_VOUCHER,
        voucher: {
          formaId: ID_VOUCHER,
          uso: null,
          resumo: { ...RESUMO_VOUCHERS, usados: 208, saldo: 0 },
        },
      });
      await escolherForma(user, 'Voucher');
      expect(screen.getByText(/não tem mais vouchers disponíveis/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Lançar crédito do profissional' })).toBeDisabled();
    });

    it('atendimento pago com voucher mostra o número e o estorno pede confirmação', async () => {
      const { user, fetchMock } = await abrirPagamento({
        ...PAGAMENTO_COM_VOUCHER,
        pago: true,
        voucher: { formaId: ID_VOUCHER, uso: USO_VOUCHER, resumo: RESUMO_VOUCHERS },
      });
      expect(screen.getByText(/Pago com o voucher nº 4/)).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Registrar Pagamento' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Estornar voucher' }));
      const dialogo = await screen.findByRole('alertdialog', { name: 'Estornar o voucher nº 4?' });
      expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/voucher`)).toHaveLength(0);
      await user.click(within(dialogo).getByRole('button', { name: 'Estornar voucher' }));
      await waitFor(() => {
        const [, init] = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/voucher`)[0] ?? [];
        expect(init?.method).toBe('DELETE');
      });
    });

    it('em inglês, os textos do voucher são traduzidos', async () => {
      const { user } = await abrirPagamento(PAGAMENTO_COM_VOUCHER, 'en');
      await user.click(screen.getByRole('combobox'));
      await user.click(await screen.findByRole('option', { name: 'Voucher' }));
      expect(await screen.findByRole('button', { name: 'Post professional credit' })).toBeVisible();
      expect(screen.getByText(/200 of 208 vouchers available/)).toBeVisible();
    });
  });

  it('consulta sem valor: o campo abre vazio, sem erro, e aceita o valor digitado (#388)', async () => {
    const { user, fetchMock } = await abrirPagamento({
      ...PAGAMENTO,
      valorConsulta: null,
      saldo: null,
    });
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
    expect(screen.queryByText('O valor a receber deve ser maior que zero')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Valor a Receber/), '25000');
    await escolherForma(user, 'PIX');
    await user.click(screen.getByRole('button', { name: 'Registrar Pagamento' }));
    await waitFor(() => {
      const [, init] = chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/recebimentos`)[0] ?? [];
      expect(corpoDe(init)).toEqual({ valor: 250, formaPagamentoId: ID_PIX });
    });
  });

  it('"Finalizar" pede confirmação e encerra o atendimento', async () => {
    const { user, fetchMock } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('button', { name: 'Iniciar Atendimento' }));

    await user.click(await screen.findByRole('button', { name: 'Finalizar' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Finalizar atendimento?' });
    expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/finalizar`)).toHaveLength(0);
    await user.click(within(dialogo).getByRole('button', { name: 'Finalizar' }));

    await waitFor(() =>
      expect(chamadasPara(fetchMock, `${API}/${ID_CONFIRMADO}/finalizar`)).toHaveLength(1),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Finalizar' })).not.toBeInTheDocument(),
    );
  });

  it('aba Histórico lista os atendimentos com evoluções e receitas', async () => {
    const { user } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('tab', { name: 'Histórico' }));

    const lista = await screen.findByRole('list', { name: 'Atendimentos do paciente' });
    expect(within(lista).getByText(/Dr\(a\)\. Dra\. Fictícia/)).toBeVisible();
    expect(within(lista).getByText('Evolução antiga fictícia')).toBeVisible();
    expect(within(lista).getByText('1 receita')).toBeVisible();
    expect(within(lista).getByText('Finalizado')).toBeVisible();
  });

  it('aba Orçamento lista os do paciente e abre o "Novo Orçamento" sem o campo Cliente', async () => {
    const { user, fetchMock } = renderTela(`/atendimento-medico?agendamento=${ID_CONFIRMADO}`);
    await user.click(await screen.findByRole('tab', { name: 'Orçamento' }));

    const tabela = await screen.findByRole('table', { name: 'Orçamentos do paciente' });
    expect(within(tabela).getByText('42')).toBeVisible();
    expect(within(tabela).getByText('Consulta fictícia')).toBeVisible();
    expect(within(tabela).getByText('Pendente')).toBeVisible();
    expect(queryDe(fetchMock, '/api/comercial-atendimento/orcamentos')).toMatchObject({
      pacienteId: ID_PACIENTE,
    });

    await user.click(screen.getByRole('button', { name: 'Novo Orçamento' }));
    expect(await screen.findByRole('dialog', { name: 'Novo Orçamento' })).toBeVisible();
    expect(screen.queryByText('Cliente')).not.toBeInTheDocument();
  });
});
