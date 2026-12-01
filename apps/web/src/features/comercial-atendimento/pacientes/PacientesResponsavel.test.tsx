import { PREFERENCIAS_PADRAO, type PacienteResumo as Paciente } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { formatarMascara } from '@/lib/forms/mascaras';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

const API = '/api/comercial-atendimento/pacientes';
const ID_MENOR = '00000000-0000-4000-8000-0000000000e1';
const AGORA = '2026-10-20T12:00:00.000Z';

function paciente(parcial: Partial<Paciente>): Paciente {
  return {
    id: ID_MENOR,
    tipo: 'PF',
    nome: 'Criança Teste',
    nomeSocial: null,
    email: null,
    documento: null,
    rg: null,
    menorIdade: true,
    telefone: null,
    celular: null,
    dataNascimento: '2018-03-10',
    sexo: null,
    profissao: null,
    origemClienteId: null,
    origemNome: null,
    status: 'ATIVO',
    observacoes: null,
    aceitaCampanhasWhatsapp: true,
    aceitaComunicacao: true,
    canalOrigem: null,
    whatsapp: null,
    preferenciaComunicacao: null,
    indicacaoTipo: null,
    indicacaoReferenciaId: null,
    indicacaoTexto: null,
    indicacaoNome: null,
    profissionalVinculoId: null,
    profissionalVinculoNome: null,
    especialidadeVinculoId: null,
    especialidadeVinculoNome: null,
    primeiroAtendimento: null,
    ultimoAtendimento: null,
    proximoRetorno: null,
    faltas: 0,
    razaoSocial: null,
    nomeFantasia: null,
    inscricaoEstadual: null,
    representanteNome: null,
    representanteCelular: null,
    responsavelNome: 'Maria Teste',
    responsavelParentesco: 'Mãe',
    responsavelCelular: '351912345678',
    cep: null,
    logradouro: null,
    numero: null,
    complemento: null,
    bairro: null,
    cidade: null,
    uf: null,
    codigoIbge: null,
    createdAt: AGORA,
    updatedAt: AGORA,
    ...parcial,
  };
}

const pagina = (data: Paciente[]) =>
  json({ data, meta: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } });

type Corpo = Record<string, unknown>;
const corpoDe = (init?: RequestInit): Corpo => JSON.parse(String(init?.body)) as Corpo;

function api(lista: Paciente[], aoEditar?: (corpo: Corpo) => void, usuario = USUARIO_TESTE) {
  return apiFalsa({
    usuario,
    rotas: {
      [API]: () => pagina(lista),
      [`${API}/${ID_MENOR}`]: (init) => {
        const corpo = corpoDe(init);
        aoEditar?.(corpo);
        return json(paciente({}));
      },
      '/api/lookups/origens-cliente': () =>
        json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } }),
    },
  });
}

function renderTela(fetchMock: ReturnType<typeof api>) {
  return { user: userEvent.setup(), ...renderApp('/clientes', fetchMock) };
}

async function abrirEdicao(user: ReturnType<typeof userEvent.setup>, nome: string) {
  await screen.findByText(nome);
  await user.click(screen.getAllByRole('button', { name: 'Ações' })[0] as HTMLElement);
  await user.click(await screen.findByRole('menuitem', { name: 'Editar' }));
  return screen.findByRole('dialog', { name: 'Editar Paciente' });
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('Pacientes: responsável legal do menor (#292)', () => {
  it('Novo Paciente: o bloco do responsável só aparece com "Menor de idade" marcado', async () => {
    const { user } = renderTela(api([]));
    await user.click(await screen.findByRole('button', { name: 'Novo Paciente' }));
    const modal = await screen.findByRole('dialog', { name: 'Novo Paciente' });
    expect(within(modal).queryByText('Responsável legal')).not.toBeInTheDocument();

    await user.click(within(modal).getByLabelText('Menor de idade'));

    expect(within(modal).getByText('Responsável legal')).toBeVisible();
    expect(within(modal).getByLabelText('Nome do responsável')).toBeVisible();
    expect(within(modal).getByLabelText('Parentesco')).toBeVisible();
    expect(within(modal).getByLabelText('Celular do responsável')).toBeVisible();

    await user.click(within(modal).getByLabelText('Menor de idade'));
    expect(within(modal).queryByText('Responsável legal')).not.toBeInTheDocument();
  });

  it('Editar: abre com o responsável e envia o celular com DDI só com dígitos', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(api([paciente({})], (c) => (corpo = c)));
    const modal = await abrirEdicao(user, 'Criança Teste');

    expect(within(modal).getByLabelText('Nome do responsável')).toHaveValue('Maria Teste');
    expect(within(modal).getByLabelText('Parentesco')).toHaveValue('Mãe');
    const celular = within(modal).getByLabelText('Celular do responsável');
    expect(celular).toHaveValue('+351912345678');

    await user.clear(within(modal).getByLabelText('Parentesco'));
    await user.type(within(modal).getByLabelText('Parentesco'), 'Tutora');
    await user.click(within(modal).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({
      menorIdade: true,
      responsavelNome: 'Maria Teste',
      responsavelParentesco: 'Tutora',
      responsavelCelular: '351912345678',
    });
  });

  it('Editar: desmarcar "Menor de idade" envia o responsável zerado', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(api([paciente({})], (c) => (corpo = c)));
    const modal = await abrirEdicao(user, 'Criança Teste');

    await user.click(within(modal).getByLabelText('Menor de idade'));
    await user.click(within(modal).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({
      menorIdade: false,
      responsavelNome: null,
      responsavelParentesco: null,
      responsavelCelular: null,
    });
  });

  it('o detalhe mostra o responsável e o telefone com DDI', async () => {
    const { user } = renderTela(api([paciente({})]));

    await user.click(await screen.findByText('Criança Teste'));

    const detalhe = await screen.findByRole('dialog');
    expect(within(detalhe).getByText('Maria Teste')).toBeVisible();
    expect(within(detalhe).getByText('Mãe')).toBeVisible();
    expect(within(detalhe).getByText('+351912345678')).toBeVisible();
  });

  it('o detalhe de um adulto não mostra o responsável', async () => {
    const { user } = renderTela(api([paciente({ menorIdade: false })]));

    await user.click(await screen.findByText('Criança Teste'));

    const detalhe = await screen.findByRole('dialog');
    expect(within(detalhe).queryByText('Responsável legal')).not.toBeInTheDocument();
    expect(within(detalhe).queryByText('Maria Teste')).not.toBeInTheDocument();
  });

  it('textos em inglês no cadastro e no detalhe', async () => {
    const ingles = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
    };
    const { user } = renderTela(api([paciente({ documento: '11111111111' })], undefined, ingles));

    await user.click(await screen.findByText('Criança Teste'));
    const detalhe = await screen.findByRole('dialog');
    expect(within(detalhe).getByText('Guardian name')).toBeVisible();
    expect(within(detalhe).getAllByText('Relationship').length).toBeGreaterThan(0);
    expect(within(detalhe).getByText(/fails the check-digit validation/)).toBeVisible();
  });
});

describe('Pacientes: CPF inválido do cadastro migrado (#292)', () => {
  const INVALIDO = '11111111111';

  it('Editar: avisa, mas salva sem bloquear quando o CPF não foi alterado', async () => {
    let corpo: Corpo = {};
    const { user } = renderTela(api([paciente({ documento: INVALIDO })], (c) => (corpo = c)));
    const modal = await abrirEdicao(user, 'Criança Teste');

    expect(within(modal).getByRole('alert')).toHaveTextContent(/não passa na validação/);
    await user.click(within(modal).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(corpo).toMatchObject({ documento: INVALIDO });
  });

  it('Editar: um CPF novo e inválido é recusado e não envia', async () => {
    const fetchMock = api([paciente({ documento: INVALIDO })]);
    const { user } = renderTela(fetchMock);
    const modal = await abrirEdicao(user, 'Criança Teste');

    const cpf = within(modal).getByLabelText('CPF');
    await user.clear(cpf);
    await user.type(cpf, '12345678900');
    await user.click(within(modal).getByRole('button', { name: 'Salvar' }));

    expect(await within(modal).findByText('CPF inválido')).toBeVisible();
    expect(within(modal).queryByRole('alert')).not.toBeInTheDocument();
    expect(chamadasPara(fetchMock, `${API}/${ID_MENOR}`)).toHaveLength(0);
  });

  it('o detalhe também mostra o aviso do CPF inválido', async () => {
    const { user } = renderTela(api([paciente({ documento: INVALIDO })]));

    await user.click(await screen.findByText('Criança Teste'));

    expect(await screen.findByText(/não passa na validação/)).toBeVisible();
  });
});

describe('máscara de telefone com DDI', () => {
  it('formata fixo, celular e número com DDI sem perder dígitos', () => {
    expect(formatarMascara('telefone-ddi', '6533330002')).toBe('(65) 3333-0002');
    expect(formatarMascara('telefone-ddi', '65999990001')).toBe('(65) 99999-0001');
    expect(formatarMascara('telefone-ddi', '351912345678')).toBe('+351912345678');
    expect(formatarMascara('telefone', '351912345678')).toBe('+351912345678');
  });
});
