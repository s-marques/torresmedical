import { PREFERENCIAS_PADRAO, type Atividade, type CrmVisaoGeral } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const API = '/api/comercial-atendimento/crm-visao-geral';
const ATIVIDADES = '/api/comercial-atendimento/atividades';
const PIPELINE = '/api/comercial-atendimento/pipeline';
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const RESUMO: CrmVisaoGeral = {
  leads: 12,
  emNegociacao: 5,
  valorNoFunil: '84500.00',
  fechados: 3,
  atividadeRecente: [
    { id: 'a', tipo: 'PROPOSTA', titulo: 'Lead Alfa', ocorridoEm: '2026-12-20T13:00:00.000Z' },
  ],
};

function retorno(parcial: Partial<Atividade> = {}): Atividade {
  return {
    id: ID(1),
    negocioId: null,
    tipo: 'TAREFA',
    titulo: 'Retornar ligação',
    descricao: null,
    dataHora: '2026-12-28T13:00:00.000Z',
    responsavelId: null,
    responsavel: null,
    status: 'PENDENTE',
    exigeProximaAcao: false,
    negocio: null,
    negocioStatus: null,
    concluidaEm: null,
    canceladaEm: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    ...parcial,
  };
}

function api(retornos: Atividade[] = [retorno()], usuario = USUARIO_TESTE) {
  return apiFalsa({
    usuario,
    rotas: {
      [API]: () => json(RESUMO),
      [ATIVIDADES]: () =>
        json({ data: retornos, meta: { page: 1, pageSize: 6, total: 1, totalPages: 1 } }),
      [`${ATIVIDADES}/${ID(1)}/concluir`]: () => json(retorno({ status: 'CONCLUIDA' })),
      [`${ATIVIDADES}/responsaveis`]: () => json([]),
      [`${PIPELINE}/pipelines`]: () => json([]),
    },
  });
}

function renderTela(fetchMock = api()) {
  return { user: userEvent.setup(), ...renderApp('/crm/visao-geral', fetchMock), fetchMock };
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('Visão Geral do CRM (/crm/visao-geral)', { timeout: 20_000 }, () => {
  it('mostra os indicadores, a atividade recente e os retornos pendentes', async () => {
    const { fetchMock } = renderTela();

    const leads = await screen.findByTestId('indicador-leads');
    await waitFor(() => expect(within(leads).getByText('12')).toBeVisible());
    expect(screen.getByTestId('indicador-funil')).toHaveTextContent(/R\$\s84\.500,00/);
    expect(screen.getByText('Proposta enviada: Lead Alfa')).toBeVisible();
    expect(await screen.findByText('Retornar ligação')).toBeVisible();
    const [url] = chamadasPara(fetchMock, ATIVIDADES)[0] ?? [''];
    const query = new URL(url, 'http://x').searchParams;
    expect(query.get('status')).toBe('PENDENTE');
    expect(query.get('sort')).toBe('dataHora:asc');
  });

  it('muda o período e consulta de novo', async () => {
    const { user, fetchMock } = renderTela();

    await user.click(await screen.findByRole('combobox', { name: 'Período' }));
    await user.click(await screen.findByRole('option', { name: 'Últimos 90 dias' }));

    await waitFor(() =>
      expect(chamadasPara(fetchMock, API).some(([url]) => url.includes('dias=90'))).toBe(true),
    );
  });

  it('marcar o retorno conclui a atividade', async () => {
    const { user, fetchMock } = renderTela();

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir: Retornar ligação' }));

    await waitFor(() =>
      expect(chamadasPara(fetchMock, `${ATIVIDADES}/${ID(1)}/concluir`)).toHaveLength(1),
    );
  });

  it('última pendente de negócio aberto pede a próxima atividade antes', async () => {
    const { user, fetchMock } = renderTela(
      api([retorno({ exigeProximaAcao: true, negocioId: ID(2), negocio: 'Lead Alfa' })]),
    );

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir: Retornar ligação' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('Agendar próxima atividade');
    expect(chamadasPara(fetchMock, `${ATIVIDADES}/${ID(1)}/concluir`)).toHaveLength(0);
  });

  it('só com a permissão da tela, não mostra funil nem retornos', async () => {
    renderTela(
      api([], {
        ...USUARIO_TESTE,
        permissoes: ['comercial-atendimento.crm-visao-geral.ver'],
      }),
    );

    expect(await screen.findByText('Atividade recente')).toBeVisible();
    expect(screen.queryByText('Funil de vendas')).not.toBeInTheDocument();
    expect(screen.queryByText('Retornos marcados')).not.toBeInTheDocument();
  });

  it('traduz para inglês', async () => {
    renderTela(
      api(undefined, { ...USUARIO_TESTE, preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' } }),
    );

    expect(await screen.findByRole('heading', { name: 'CRM Overview' })).toBeVisible();
    expect(await screen.findByText('Proposal sent: Lead Alfa')).toBeVisible();
    expect(screen.getByText('Scheduled follow-ups')).toBeVisible();
  });
});
