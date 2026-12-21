import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type CanalParaIniciarConversa,
  type ConversaWhatsapp,
  type ConversaWhatsappDetalhe,
  type ConversaWhatsappStatus,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiFalsa,
  chamadasPara,
  json,
  renderApp,
  USUARIO_TESTE,
  type FetchFalso,
} from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

const CONVERSAS = '/api/comercial-atendimento/conversas-whatsapp';
const ID = '00000000-0000-4000-8000-0000000000d1';
const OUTRA_ID = '00000000-0000-4000-8000-0000000000d2';
const RECEPCAO = '00000000-0000-4000-8000-0000000000c1';
const GERENCIA = '00000000-0000-4000-8000-0000000000c2';
const DATA = '2026-12-21T15:00:00.000Z';
const CONTATO = {
  id: '00000000-0000-4000-8000-0000000000b1',
  nome: 'Ana Teste',
  telefone: '5565900001234',
};

function detalhe(
  id: string,
  status: ConversaWhatsappStatus,
  canal = { id: RECEPCAO, nome: 'Recepção' },
): ConversaWhatsappDetalhe {
  return {
    id,
    status,
    naoLidas: 0,
    ultimaMensagemEm: DATA,
    createdAt: DATA,
    contato: { ...CONTATO, email: null, observacoes: null, pacienteId: null, fotoUrl: null },
    canal,
    atendente: null,
    transferencia: null,
    observacaoBot: null,
    transferenciaIa: null,
    semResposta: false,
    anuncio: null,
    tags: [],
  };
}

const canal = (
  id: string,
  nome: string,
  conversaAberta: CanalParaIniciarConversa['conversaAberta'] = null,
): CanalParaIniciarConversa => ({ id, nome, numero: '5565900000010', conversaAberta });

const pagina = <T,>(data: T[]) =>
  json({ data, meta: { page: 1, pageSize: 30, total: data.length, totalPages: 1 } });

const metodoDe = (init?: RequestInit) => init?.method ?? 'GET';

function api(canais: CanalParaIniciarConversa[], usuario = USUARIO_TESTE) {
  let status: ConversaWhatsappStatus = 'FINALIZADA';
  const item: ConversaWhatsapp = {
    id: ID,
    status: 'FINALIZADA',
    naoLidas: 0,
    ultimaMensagem: 'Obrigado',
    ultimaMensagemEm: DATA,
    contato: CONTATO,
    canal: { id: RECEPCAO, nome: 'Recepção' },
    semResposta: false,
    createdAt: DATA,
  };
  return apiFalsa({
    usuario,
    rotas: {
      '/api/lookups/canais-whatsapp': () =>
        json({
          data: [
            { id: RECEPCAO, label: 'Recepção', descricao: '5565900000010' },
            { id: GERENCIA, label: 'Gerência', descricao: '5565900000020' },
          ],
          meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
        }),
      [CONVERSAS]: () => pagina([item]),
      [`${CONVERSAS}/contadores`]: () =>
        json({ BOT: 0, AGUARDANDO: 1, EM_ATENDIMENTO: 1, FINALIZADA: 1, semResposta: 0 }),
      [`${CONVERSAS}/${ID}`]: () => json(detalhe(ID, status)),
      [`${CONVERSAS}/${ID}/mensagens`]: () => pagina([]),
      [`${CONVERSAS}/${OUTRA_ID}`]: () =>
        json(detalhe(OUTRA_ID, 'EM_ATENDIMENTO', { id: GERENCIA, nome: 'Gerência' })),
      [`${CONVERSAS}/${OUTRA_ID}/mensagens`]: () => pagina([]),
      '/api/comercial-atendimento/tags-atendimento': () => pagina([]),
      [`${CONVERSAS}/${ID}/canais-para-iniciar`]: () => json({ canais }),
      [`${CONVERSAS}/${ID}/reabrir`]: () => {
        status = 'EM_ATENDIMENTO';
        return json(detalhe(ID, status));
      },
      [`${CONVERSAS}/${ID}/iniciar-em-outro-canal`]: () =>
        json(detalhe(OUTRA_ID, 'EM_ATENDIMENTO', { id: GERENCIA, nome: 'Gerência' }), 201),
    },
  });
}

async function abrir(fetchMock: FetchFalso, porCanal?: RegExp) {
  const user = userEvent.setup();
  renderApp('/atendimento', fetchMock);
  await user.click(await screen.findByRole('button', { name: /^Finalizada/ }, { timeout: 10_000 }));
  if (porCanal) await user.click(await screen.findByRole('button', { name: porCanal }));
  await user.click(await screen.findByRole('button', { name: /Ana Teste/ }));
  await screen.findByRole('region', { name: 'Conversa aberta' });
  return user;
}

const chamadas = (fetchMock: FetchFalso, caminho: string) =>
  chamadasPara(fetchMock, `${CONVERSAS}/${caminho}`);
const painel = () => within(screen.getByRole('region', { name: 'Conversa aberta' }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Iniciar conversa com contato finalizado (#404)', () => {
  it('canal conectado: reabre a mesma conversa, libera o campo e vai para Em Atendimento', async () => {
    const fetchMock = api([canal(RECEPCAO, 'Recepção')]);
    const user = await abrir(fetchMock);

    await user.click(painel().getByRole('button', { name: 'Iniciar conversa' }));

    expect(await screen.findByText('Conversa iniciada.')).toBeVisible();
    expect(metodoDe(chamadas(fetchMock, `${ID}/reabrir`)[0]?.[1])).toBe('POST');
    await waitFor(() => expect(painel().getByRole('textbox', { name: 'Mensagem' })).toBeEnabled());
    expect(painel().queryByRole('button', { name: 'Iniciar conversa' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Em Atendimento/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(chamadas(fetchMock, `${ID}/iniciar-em-outro-canal`)).toHaveLength(0);
  });

  it('outra conversa aberta no canal: oferece abrir a existente, sem reabrir', async () => {
    const fetchMock = api([
      canal(RECEPCAO, 'Recepção', { id: OUTRA_ID, status: 'EM_ATENDIMENTO' }),
    ]);
    const user = await abrir(fetchMock);

    await user.click(painel().getByRole('button', { name: 'Iniciar conversa' }));
    const dialogo = await screen.findByRole('alertdialog', {
      name: 'Já existe uma conversa em andamento',
    });
    expect(within(dialogo).getByText(/no canal Recepção/)).toBeVisible();
    await user.click(within(dialogo).getByRole('button', { name: 'Abrir conversa' }));

    await waitFor(() => expect(chamadas(fetchMock, OUTRA_ID).length).toBeGreaterThan(0));
    expect(chamadas(fetchMock, `${ID}/reabrir`)).toHaveLength(0);
  });

  it('canal desconectado: exige escolher outro, abre nele e mostra todos os canais', async () => {
    const fetchMock = api([canal(GERENCIA, 'Gerência')]);
    const user = await abrir(fetchMock, /^Recepção \(/);

    await user.click(painel().getByRole('button', { name: 'Iniciar conversa' }));
    const modal = await screen.findByRole('dialog', { name: 'Iniciar conversa' });
    expect(within(modal).getByText(/O canal Recepção não está conectado/)).toBeVisible();

    await user.click(within(modal).getByRole('button', { name: 'Iniciar conversa' }));
    expect(await within(modal).findByText('Canal é obrigatório.')).toBeVisible();
    expect(chamadas(fetchMock, `${ID}/iniciar-em-outro-canal`)).toHaveLength(0);

    await user.click(within(modal).getByRole('button', { name: /^Gerência/ }));
    await user.click(within(modal).getByRole('button', { name: 'Iniciar conversa' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [, init] = chamadas(fetchMock, `${ID}/iniciar-em-outro-canal`)[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ canalId: GERENCIA });
    await waitFor(() => expect(painel().getByText('Gerência')).toBeVisible());
    // O filtro era o canal antigo: passa para "Todos", senão a conversa nova não apareceria.
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('canal escolhido já tem conversa aberta: abre a existente, sem criar outra', async () => {
    const fetchMock = api([
      canal(GERENCIA, 'Gerência', { id: OUTRA_ID, status: 'EM_ATENDIMENTO' }),
    ]);
    const user = await abrir(fetchMock);

    await user.click(painel().getByRole('button', { name: 'Iniciar conversa' }));
    const modal = await screen.findByRole('dialog', { name: 'Iniciar conversa' });
    await user.click(within(modal).getByRole('button', { name: /^Gerência/ }));
    expect(
      within(modal).getByText('Este contato já tem uma conversa em andamento neste canal.'),
    ).toBeVisible();
    await user.click(within(modal).getByRole('button', { name: 'Abrir conversa' }));

    await waitFor(() => expect(painel().getByText('Gerência')).toBeVisible());
    expect(chamadas(fetchMock, `${ID}/iniciar-em-outro-canal`)).toHaveLength(0);
  });

  it('nenhum canal conectado: avisa e só permite cancelar', async () => {
    const user = await abrir(api([]));

    await user.click(painel().getByRole('button', { name: 'Iniciar conversa' }));
    const modal = await screen.findByRole('dialog', { name: 'Iniciar conversa' });
    expect(within(modal).getByText('Nenhum canal do WhatsApp está conectado.')).toBeVisible();
    expect(
      within(modal).queryByRole('button', { name: 'Iniciar conversa' }),
    ).not.toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sem a permissão de criar, o botão não aparece', async () => {
    await abrir(
      api([], {
        ...USUARIO_TESTE,
        permissoes: PERMISSOES.filter((p) => p !== 'comercial-atendimento.whatsapp.criar'),
      }),
    );

    expect(painel().getByText('Conversa finalizada.')).toBeVisible();
    expect(painel().queryByRole('button', { name: 'Iniciar conversa' })).not.toBeInTheDocument();
  });

  it('textos em inglês', async () => {
    const user = await abrir(
      api([canal(GERENCIA, 'Gerência')], {
        ...USUARIO_TESTE,
        preferencias: { ...PREFERENCIAS_PADRAO, idioma: 'en' },
      }),
    );

    await user.click(painel().getByRole('button', { name: 'Start conversation' }));
    const modal = await screen.findByRole('dialog', { name: 'Start conversation' });
    expect(within(modal).getByText(/The Recepção channel is not connected/)).toBeVisible();
  });
});
