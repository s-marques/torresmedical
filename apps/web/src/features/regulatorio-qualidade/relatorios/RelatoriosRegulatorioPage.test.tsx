import { PERMISSOES, PREFERENCIAS_PADRAO } from '@torres/shared';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const CATALOGO = '/api/regulatorio-qualidade/relatorios';

const RELATORIOS = [
  { id: 'REG-01', nome: 'Documentos a Vencer' },
  { id: 'REG-02', nome: 'Treinamentos Pendentes' },
  { id: 'REG-03', nome: 'Rastreabilidade de Lote' },
  { id: 'REG-04', nome: 'Coletas de Resíduo' },
].map((r) => ({ ...r, colunas: [], filtros: [] }));

describe('Relatórios Regulatórios (/regulatorio/relatorios)', () => {
  it('abre a ReportPage com os relatórios regulatórios no seletor', async () => {
    const fetchMock = apiFalsa({ rotas: { [CATALOGO]: () => json({ data: RELATORIOS }) } });
    renderApp('/regulatorio/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Relatórios Regulatórios' })).toBeVisible();
    expect(screen.getByText('Documentos, treinamentos, rastreabilidade e coletas.')).toBeVisible();
    expect(await screen.findByText('Selecione um relatório')).toBeInTheDocument();
    expect(chamadasPara(fetchMock, CATALOGO)).toHaveLength(1);
  });

  it('textos da tela no idioma do usuário (en)', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
    };
    const fetchMock = apiFalsa({ usuario, rotas: { [CATALOGO]: () => json({ data: [] }) } });
    renderApp('/regulatorio/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Regulatory Reports' })).toBeVisible();
    expect(screen.getByText('Documents, trainings, traceability and collections.')).toBeVisible();
  });

  it('textos da tela no idioma do usuário (es)', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'es' as const },
    };
    const fetchMock = apiFalsa({ usuario, rotas: { [CATALOGO]: () => json({ data: [] }) } });
    renderApp('/regulatorio/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Informes Regulatorios' })).toBeVisible();
  });

  it('sem regulatorio-qualidade.relatorios.ver, mostra "Sem permissão" e não chama a API', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      permissoes: PERMISSOES.filter((p) => p !== 'regulatorio-qualidade.relatorios.ver'),
    };
    const fetchMock = apiFalsa({ usuario });
    renderApp('/regulatorio/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Sem permissão' })).toBeInTheDocument();
    expect(chamadasPara(fetchMock, CATALOGO)).toHaveLength(0);
  });
});
