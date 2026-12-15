import { PREFERENCIAS_PADRAO, type IntegracaoWhatsapp } from '@torres/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

const URL = '/api/configuracoes-gestao/integracoes-whatsapp';
const PERMISSAO = 'configuracoes-gestao.integracoes-whatsapp.gerir';

const DINASTI: IntegracaoWhatsapp = {
  provedor: 'DINASTI_API',
  configurado: true,
  baseUrl: 'http://dinastiapi:8080',
  tokenDefinido: true,
  tokenFinal: 'abcd',
  updatedAt: '2026-12-14T12:00:00.000Z',
};
const EVOLUTION: IntegracaoWhatsapp = {
  provedor: 'EVOLUTION_GO',
  configurado: false,
  baseUrl: null,
  tokenDefinido: false,
  tokenFinal: null,
  updatedAt: null,
};

function api(
  usuario = USUARIO_TESTE,
  teste: unknown = { ok: true, resultado: 'OK', httpStatus: 200 },
) {
  return apiFalsa({
    usuario,
    rotas: {
      '/api/configuracoes-gestao/minha-empresa': () =>
        json({
          id: '00000000-0000-4000-8000-0000000000aa',
          nome: 'Empresa Teste',
          documento: '12345678000190',
          email: null,
          telefone: null,
          logoArquivoId: null,
          updatedAt: '2026-11-25T10:00:00.000Z',
        }),
      [`${URL}/DINASTI_API/testar`]: () => json(teste),
      [`${URL}/DINASTI_API`]: (init) =>
        init?.method === 'DELETE'
          ? json({ ...EVOLUTION, provedor: 'DINASTI_API' })
          : json({ ...DINASTI, updatedAt: '2026-12-14T13:00:00.000Z' }),
      [`${URL}/EVOLUTION_GO`]: (init) => {
        const corpo = JSON.parse(String(init?.body)) as { baseUrl: string };
        return json({
          ...EVOLUTION,
          configurado: true,
          baseUrl: corpo.baseUrl,
          tokenDefinido: true,
          tokenFinal: '9876',
          updatedAt: '2026-12-14T13:00:00.000Z',
        });
      },
      [URL]: () => json([DINASTI, EVOLUTION]),
    },
  });
}

async function abrirAba() {
  await userEvent.click(await screen.findByRole('tab', { name: 'Integrações' }));
}

const secao = (nome: string) => screen.findByRole('region', { name: nome });

describe('Minha Empresa: integrações do WhatsApp (issue #374)', () => {
  it('mostra os dois provedores; o token salvo aparece só pelo final', async () => {
    renderApp('/settings/empresa', api());
    await abrirAba();

    const dinasti = await secao('DinastiAPI');
    expect(within(dinasti).getByText('Configurado')).toBeInTheDocument();
    expect(within(dinasti).getByLabelText(/URL do servidor/)).toHaveValue('http://dinastiapi:8080');
    const token = within(dinasti).getByLabelText(/Token admin/);
    expect(token).toHaveValue('');
    expect(token).toHaveAttribute('placeholder', '••••abcd');
    expect(within(dinasti).getByText('Em branco, mantém o token já salvo.')).toBeInTheDocument();

    const evolution = await secao('Evolution Go');
    expect(within(evolution).getByText('Não configurado')).toBeInTheDocument();
    expect(within(evolution).getByLabelText(/Chave global/)).toBeInTheDocument();
    expect(within(evolution).queryByRole('button', { name: 'Testar conexão' })).toBeNull();
  });

  it('configura o Evolution Go: valida a URL e envia URL e chave', async () => {
    const fetchMock = api();
    renderApp('/settings/empresa', fetchMock);
    await abrirAba();
    const evolution = await secao('Evolution Go');

    await userEvent.type(within(evolution).getByLabelText(/URL do servidor/), 'sem url');
    await userEvent.click(within(evolution).getByRole('button', { name: 'Salvar' }));
    expect(await within(evolution).findByText('URL inválida')).toBeInTheDocument();

    const url = within(evolution).getByLabelText(/URL do servidor/);
    await userEvent.clear(url);
    await userEvent.type(url, 'http://evolution-go:8080/');
    await userEvent.type(within(evolution).getByLabelText(/Chave global/), 'chave-123');
    await userEvent.click(within(evolution).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Configuração do WhatsApp salva.')).toBeInTheDocument();
    const put = chamadasPara(fetchMock, `${URL}/EVOLUTION_GO`).find(
      ([, init]) => init?.method === 'PUT',
    );
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({
      baseUrl: 'http://evolution-go:8080',
      token: 'chave-123',
    });
    expect(await within(evolution).findByText('Configurado')).toBeInTheDocument();
  });

  it('testa a conexão e mostra o resultado', async () => {
    renderApp(
      '/settings/empresa',
      api(USUARIO_TESTE, { ok: false, resultado: 'NAO_AUTORIZADO', httpStatus: 401 }),
    );
    await abrirAba();
    const dinasti = await secao('DinastiAPI');

    await userEvent.click(within(dinasti).getByRole('button', { name: 'Testar conexão' }));

    expect(await within(dinasti).findByRole('status')).toHaveTextContent(
      'O servidor recusou o token (HTTP 401).',
    );
  });

  it('remove a configuração depois de confirmar', async () => {
    const fetchMock = api();
    renderApp('/settings/empresa', fetchMock);
    await abrirAba();
    const dinasti = await secao('DinastiAPI');

    await userEvent.click(within(dinasti).getByRole('button', { name: 'Remover configuração' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(within(dialogo).getByText('Remover a configuração do DinastiAPI?')).toBeInTheDocument();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Remover configuração' }));

    expect(await screen.findByText('Configuração do WhatsApp removida.')).toBeInTheDocument();
    expect(
      chamadasPara(fetchMock, `${URL}/DINASTI_API`).some(([, init]) => init?.method === 'DELETE'),
    ).toBe(true);
  });

  it('sem a permissão, o card do WhatsApp não aparece nem consulta a API', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      permissoes: USUARIO_TESTE.permissoes.filter((p) => p !== PERMISSAO),
    };
    const fetchMock = api(usuario);
    renderApp('/settings/empresa', fetchMock);
    await abrirAba();

    expect(await screen.findByText('Google Calendar')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'DinastiAPI' })).toBeNull();
    expect(chamadasPara(fetchMock, URL)).toHaveLength(0);
  });

  it('em inglês: textos do card traduzidos', async () => {
    const usuario = {
      ...USUARIO_TESTE,
      preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' as const },
    };
    renderApp('/settings/empresa', api(usuario));
    await abrirAba();

    const dinasti = await secao('DinastiAPI');
    expect(within(dinasti).getByText('Configured')).toBeInTheDocument();
    expect(within(dinasti).getByLabelText(/Server URL/)).toBeInTheDocument();
    expect(within(dinasti).getByLabelText(/Admin token/)).toBeInTheDocument();
    expect(within(dinasti).getByRole('button', { name: 'Test connection' })).toBeInTheDocument();
    expect(
      screen.getByText('Connect your Google calendar to sync appointments.'),
    ).toBeInTheDocument();
  });
});
