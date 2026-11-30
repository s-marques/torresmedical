import { PERMISSOES, PREFERENCIAS_PADRAO } from '@torres/shared';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const CATALOGO = '/api/consultorio-assistencial/relatorios';

const RELATORIOS = [
  { id: 'ASS-01', nome: 'Saldo de Pacotes' },
  { id: 'ASS-02', nome: 'Aplicações por Protocolo' },
  { id: 'ASS-04', nome: 'Tempo Médio de Consulta' },
  { id: 'ASS-05', nome: 'No-show e Faltas' },
].map((r) => ({ ...r, colunas: [], filtros: [] }));

describe('Relatórios Assistenciais (/assistencial/relatorios)', () => {
  it('abre a ReportPage com os relatórios assistenciais no seletor', async () => {
    const fetchMock = apiFalsa({ rotas: { [CATALOGO]: () => json({ data: RELATORIOS }) } });
    renderApp('/assistencial/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Relatórios Assistenciais' })).toBeVisible();
    expect(
      screen.getByText(
        'Saldo de pacotes, aplicações, tempo de consulta, faltas e tempos de atendimento.',
      ),
    ).toBeVisible();
    expect(await screen.findByText('Selecione um relatório')).toBeInTheDocument();
    expect(chamadasPara(fetchMock, CATALOGO)).toHaveLength(1);
  });

  it('textos da tela no idioma do usuário (en)', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
    };
    const fetchMock = apiFalsa({ usuario, rotas: { [CATALOGO]: () => json({ data: [] }) } });
    renderApp('/assistencial/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Care Reports' })).toBeVisible();
    expect(
      screen.getByText(
        'Package balance, applications, consultation time, no-shows and waiting times.',
      ),
    ).toBeVisible();
  });

  it('sem consultorio-assistencial.relatorios.ver, mostra "Sem permissão" e não chama a API', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      permissoes: PERMISSOES.filter((p) => p !== 'consultorio-assistencial.relatorios.ver'),
    };
    const fetchMock = apiFalsa({ usuario });
    renderApp('/assistencial/relatorios', fetchMock);

    expect(await screen.findByRole('heading', { name: 'Sem permissão' })).toBeInTheDocument();
    expect(chamadasPara(fetchMock, CATALOGO)).toHaveLength(0);
  });
});
