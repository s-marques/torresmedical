import { PREFERENCIAS_PADRAO, type IaMonitoramento } from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aplicarIdioma } from '@/lib/i18n';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';
import { formatarDuracao } from './formatar-duracao';

// A primeira renderização do arquivo carrega a página por import dinâmico.
vi.setConfig({ testTimeout: 20_000 });

const API = '/api/comercial-atendimento/ia-monitoramento';
const API_CANAIS = '/api/configuracoes-gestao/canais-whatsapp';
const CANAL_1 = '00000000-0000-4000-8000-0000000000c1';

const INDICADORES: IaMonitoramento = {
  periodo: { de: '2026-11-04T03:00:00.000Z', ate: '2026-12-04T03:00:00.000Z' },
  conversas: 120,
  resolvidasPelaIa: 80,
  transferidas: 30,
  transferidasPorMotivo: [
    { motivo: 'PEDIDO_DE_AGENDA', total: 20 },
    { motivo: 'SEM_RESPOSTA_NA_BASE', total: 9 },
    { motivo: null, total: 1 },
  ],
  agendamentos: 25,
  conversoesLead: 4,
  tempoPrimeiraRespostaSegundos: 150,
  semResposta: 3,
  lgpd: { avisosEnviados: 70, optOuts: 5, optIns: 1, contatosEmOptOut: 4 },
};

function api(indicadores: IaMonitoramento = INDICADORES, idioma: 'pt-BR' | 'en' = 'pt-BR') {
  return apiFalsa({
    usuario: { ...USUARIO_TESTE, preferencias: { ...PREFERENCIAS_PADRAO, idioma } },
    rotas: {
      [API]: () => json(indicadores),
      [API_CANAIS]: () =>
        json({
          data: [
            {
              id: CANAL_1,
              nome: 'Recepção',
              numero: '5565998500704',
              tipo: 'DINASTI_API',
              status: 'CONECTADO',
              profissionalId: null,
              profissionalNome: null,
              usuarioIds: [],
              createdAt: '2026-11-17T12:00:00.000Z',
              updatedAt: '2026-11-17T12:00:00.000Z',
            },
          ],
          meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
        }),
    },
  });
}

function indicador(rotulo: string) {
  const termo = screen.getByText(rotulo, { selector: 'dt' });
  return within(termo.closest('div') as HTMLElement);
}

afterEach(() => aplicarIdioma('pt-BR'));

describe('formatarDuracao', () => {
  it.each([
    [null, '—'],
    [45, '45 s'],
    [150, '2 min 30 s'],
    [120, '2 min'],
    [3725, '1 h 2 min'],
  ])('%s → %s', (segundos, esperado) => {
    expect(formatarDuracao(segundos)).toBe(esperado);
  });
});

describe('Monitoramento IA (seção de /agentes-ia)', () => {
  it('mostra os indicadores, as transferências por motivo e os números de LGPD', async () => {
    renderApp('/agentes-ia', api());

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Monitoramento IA' }),
    ).toBeVisible();
    expect(await screen.findByText('120', { selector: 'dd' })).toBeVisible();
    expect(indicador('Resolvidas pela IA').getByText('80')).toBeVisible();
    expect(indicador('Transferidas para a recepção').getByText('30')).toBeVisible();
    expect(indicador('Agendamentos feitos pela IA').getByText('25')).toBeVisible();
    expect(indicador('Conversões de lead').getByText('4')).toBeVisible();
    expect(indicador('Tempo médio de primeira resposta').getByText('2 min 30 s')).toBeVisible();
    expect(indicador('Conversas sem resposta').getByText('3')).toBeVisible();

    const motivos = within(screen.getByRole('region', { name: 'Transferências por motivo' }));
    expect(motivos.getByText('Pedido de agenda')).toBeVisible();
    expect(
      motivos.getByText('A IA não encontrou a resposta na base de conhecimento'),
    ).toBeVisible();
    expect(motivos.getByText('Sem motivo registrado')).toBeVisible();

    const lgpd = screen.getByRole('region', { name: 'LGPD no atendimento automatizado' });
    expect(within(lgpd).getByText('Pedidos de opt-out')).toBeVisible();
    expect(within(lgpd).getByText('70')).toBeVisible();
    expect(within(lgpd).getByText('Contatos em opt-out hoje')).toBeVisible();
  });

  it('pede o período dos últimos 30 dias e refaz a consulta ao escolher um número', async () => {
    const fetchMock = api();
    const user = userEvent.setup();
    renderApp('/agentes-ia', fetchMock);
    await screen.findByText('120', { selector: 'dd' });

    const primeira = new URL(String(chamadasPara(fetchMock, API)[0]![0]), 'http://localhost');
    expect(primeira.searchParams.get('de')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(primeira.searchParams.get('ate')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(primeira.searchParams.get('canalId')).toBeNull();

    await user.click(screen.getByRole('combobox', { name: /Número/ }));
    await user.click(await screen.findByRole('option', { name: /^Recepção/ }));

    await waitFor(() => {
      const ultima = chamadasPara(fetchMock, API).at(-1)![0];
      expect(new URL(String(ultima), 'http://localhost').searchParams.get('canalId')).toBe(CANAL_1);
    });
  });

  it('sem transferências no período mostra a mensagem e não lista motivos', async () => {
    renderApp('/agentes-ia', api({ ...INDICADORES, transferidas: 0, transferidasPorMotivo: [] }));

    expect(await screen.findByText('Nenhuma transferência no período.')).toBeVisible();
  });

  it('erro da API mostra a mensagem e permite tentar de novo', async () => {
    const fetchMock = apiFalsa({
      rotas: {
        [API]: () => json({ statusCode: 500, code: 'INTERNAL', message: 'Erro' }, 500),
        [API_CANAIS]: () =>
          json({ data: [], meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 } }),
      },
    });
    renderApp('/agentes-ia', fetchMock);

    expect(await screen.findByText('Não foi possível carregar os indicadores.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });

  it('em inglês os textos e os motivos são traduzidos', async () => {
    renderApp('/agentes-ia', api(INDICADORES, 'en'));

    expect(await screen.findByRole('heading', { level: 2, name: 'AI Monitoring' })).toBeVisible();
    expect(await screen.findByText('Resolved by the AI')).toBeVisible();
    expect(screen.getByText('Scheduling request')).toBeVisible();
    expect(screen.getByText('Opt-out requests')).toBeVisible();
  });
});
