import {
  PREFERENCIAS_PADRAO,
  type ContratoSala,
  type ContratoSalaReajuste,
  type Sala,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 30_000 });

const SALAS = '/api/gestao-profissionais/salas';
const API = '/api/gestao-profissionais/contratos-sala';
const SALA_ID = '00000000-0000-4000-8000-0000000000a1';
const PROF_ID = '00000000-0000-4000-8000-0000000000a2';
const ID = '00000000-0000-4000-8000-0000000000b1';
const ID_ENCERRADO = '00000000-0000-4000-8000-0000000000b2';
const REAJUSTE_ID = '00000000-0000-4000-8000-0000000000d1';

function contrato(parcial: Partial<ContratoSala> = {}): ContratoSala {
  return {
    id: ID,
    numero: 1,
    modalidade: 'MENSAL',
    salaId: SALA_ID,
    salaNome: 'Sala Azul',
    salaNumero: '07',
    skuId: null,
    skuCodigo: null,
    skuNome: null,
    locatarioTipo: 'PROFISSIONAL',
    locatarioId: PROF_ID,
    locatarioNome: 'Dra. Ana Teste',
    especialidade: null,
    valorUnitario: 1000,
    quantidadeMensal: null,
    valorTotalMensal: 1000,
    permuta: false,
    vouchersMensais: null,
    valorVoucher: null,
    vouchersAnteriores: 0,
    tipoReceita: 'FIXO',
    diaVencimento: 5,
    formaPagamentoId: null,
    formaPagamentoNome: null,
    indiceReajuste: 'IPCA',
    periodicidadeMeses: 12,
    dataBaseReajuste: '2026-01-01',
    proximoReajusteEm: '2027-01-01',
    dataInicio: '2026-01-01',
    dataFim: null,
    dias: [],
    permiteIndicacao: true,
    participaEventos: false,
    observacoes: null,
    status: 'ATIVO',
    assinadoEm: null,
    semCobrancaNoMes: false,
    encerradoEm: null,
    motivoEncerramento: null,
    pdfArquivoId: null,
    pdfNome: null,
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
    ...parcial,
  };
}

const SALA: Sala = {
  id: SALA_ID,
  nome: 'Sala Azul',
  numero: '07',
  andar: null,
  tipo: 'CONSULTORIO',
  capacidade: 1,
  metragem: null,
  valorHora: null,
  valorTurno: null,
  valorMensal: null,
  equipamentos: null,
  ativo: true,
  emUso: true,
  ocupada: true,
  locatarios: [],
  createdAt: '2026-01-01T12:00:00.000Z',
  updatedAt: '2026-01-01T12:00:00.000Z',
};

const REAJUSTE: ContratoSalaReajuste = {
  id: REAJUSTE_ID,
  contratoId: ID,
  vigenciaEm: '2026-06-01',
  percentual: 4.5,
  indice: 'IPCA',
  valorAnterior: 1000,
  valorNovo: 1045,
  observacao: null,
  usuarioId: '00000000-0000-4000-8000-0000000000e1',
  usuarioNome: 'Admin Teste',
  createdAt: '2026-06-01T12:00:00.000Z',
};

function pagina<T>(data: T[]) {
  return json({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } });
}

function api(contratos: ContratoSala[], historico: ContratoSalaReajuste[] = [], idioma?: 'en') {
  return apiFalsa({
    usuario: idioma
      ? { ...USUARIO_TESTE, preferencias: { ...PREFERENCIAS_PADRAO, idioma } }
      : USUARIO_TESTE,
    rotas: {
      [SALAS]: () => pagina([SALA]),
      [API]: () => pagina(contratos),
      [`${API}/${ID}/reajustes`]: (init) =>
        init?.method === 'POST'
          ? json({ ...REAJUSTE, id: '00000000-0000-4000-8000-0000000000d2' }, 201)
          : json({ data: historico }),
      [`${API}/${ID_ENCERRADO}/reajustes`]: () => json({ data: [] }),
    },
  });
}

async function abrirDetalhes(fetchMock: ReturnType<typeof api>, nome = 'Dra. Ana Teste') {
  const user = userEvent.setup();
  renderApp('/salas', fetchMock);
  await user.click(await screen.findByRole('tab', { name: 'Contratos' }));
  await screen.findByText(nome);
  await user.click(screen.getByRole('button', { name: `Detalhes do contrato de ${nome}` }));
  const modal = await screen.findByRole('dialog', { name: 'Detalhes do Contrato' });
  return { user, modal };
}

afterEach(() => {
  aplicarIdioma('pt-BR');
});

describe('Contratos de sala: reajuste (#168)', () => {
  it('detalhes mostram periodicidade, data-base, próxima data e o histórico de valores', async () => {
    const { modal } = await abrirDetalhes(api([contrato()], [REAJUSTE]));

    const secao = within(modal).getByRole('region', { name: 'Reajuste' });
    expect(within(secao).getByText('12 meses')).toBeVisible();
    expect(within(secao).getByText('01/01/2026')).toBeVisible();
    expect(within(secao).getByText('01/01/2027')).toBeVisible();

    const linha = (await within(secao).findByText('01/06/2026')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('4,5%')).toBeVisible();
    expect(within(linha).getByText(/1\.000,00/)).toBeVisible();
    expect(within(linha).getByText(/1\.045,00/)).toBeVisible();
    expect(within(linha).getByText('Admin Teste')).toBeVisible();
  });

  it('sem periodicidade mostra "Sem previsão" e histórico vazio', async () => {
    const { modal } = await abrirDetalhes(
      api([contrato({ periodicidadeMeses: null, proximoReajusteEm: null })]),
    );

    const secao = within(modal).getByRole('region', { name: 'Reajuste' });
    expect(within(secao).getAllByText('Sem previsão')).toHaveLength(2);
    expect(await within(secao).findByText('Nenhum reajuste aplicado.')).toBeVisible();
  });

  it('só o contrato ativo tem o botão Aplicar reajuste', async () => {
    const { modal } = await abrirDetalhes(
      api([contrato({ id: ID_ENCERRADO, status: 'ENCERRADO' })]),
    );

    expect(within(modal).queryByRole('button', { name: 'Aplicar reajuste' })).toBeNull();
  });

  it('aplica o reajuste: mostra o novo valor, valida o percentual e envia o corpo', async () => {
    const fetchMock = api([contrato()], [REAJUSTE]);
    const { user, modal } = await abrirDetalhes(fetchMock);

    await user.click(within(modal).getByRole('button', { name: 'Aplicar reajuste' }));
    const reajuste = await screen.findByRole('dialog', { name: 'Aplicar reajuste' });
    expect(within(reajuste).getByText(/Valor atual: .*1\.000,00/)).toBeVisible();

    // Vigência já vem na próxima data de reajuste do contrato.
    expect(within(reajuste).getByLabelText(/Vigência/)).toHaveValue('2027-01-01');

    await user.click(within(reajuste).getByRole('button', { name: 'Aplicar' }));
    expect(await within(reajuste).findByText('Percentual é obrigatório.')).toBeVisible();
    expect(
      chamadasPara(fetchMock, `${API}/${ID}/reajustes`).some(([, i]) => i?.method === 'POST'),
    ).toBe(false);

    await user.type(within(reajuste).getByLabelText(/Percentual/), '5');
    expect(await within(reajuste).findByText(/Novo valor: .*1\.050,00/)).toBeVisible();
    await user.type(within(reajuste).getByLabelText(/Observação/), 'Anual');
    await user.click(within(reajuste).getByRole('button', { name: 'Aplicar' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Aplicar reajuste' })).toBeNull(),
    );
    const envio = chamadasPara(fetchMock, `${API}/${ID}/reajustes`).find(
      ([, init]) => init?.method === 'POST',
    );
    expect(JSON.parse(String(envio?.[1]?.body))).toEqual({
      percentual: 5,
      indice: 'IPCA',
      vigenciaEm: '2027-01-01',
      observacao: 'Anual',
    });
  });

  it('Editar Contrato traz a periodicidade e a data-base do reajuste', async () => {
    const { user, modal } = await abrirDetalhes(api([contrato()]));

    await user.click(within(modal).getByRole('button', { name: 'Editar' }));
    const edicao = await screen.findByRole('dialog', { name: 'Editar Contrato' });

    expect(within(edicao).getByLabelText(/Periodicidade do reajuste/)).toHaveDisplayValue('12');
    expect(within(edicao).getByLabelText(/Data-base do reajuste/)).toHaveValue('2026-01-01');
  });

  it('mostra os textos em inglês', async () => {
    const { user, modal } = await abrirDetalhes(api([contrato()], [REAJUSTE], 'en'));

    const secao = within(modal).getByRole('region', { name: 'Adjustment' });
    expect(within(secao).getByText('12 months')).toBeVisible();
    expect(within(secao).getByText('Next adjustment')).toBeVisible();
    expect(await within(secao).findByText('Amount history')).toBeVisible();

    await user.click(within(secao).getByRole('button', { name: 'Apply adjustment' }));
    const reajuste = await screen.findByRole('dialog', { name: 'Apply adjustment' });
    expect(within(reajuste).getByText(/Current amount:/)).toBeVisible();
    expect(within(reajuste).getByLabelText(/Percentage/)).toBeVisible();
  });
});
