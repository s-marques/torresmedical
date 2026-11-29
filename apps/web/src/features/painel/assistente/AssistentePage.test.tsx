import {
  PERMISSOES,
  PREFERENCIAS_PADRAO,
  type ConversaAssistente,
  type ConversaAssistenteDetalhe,
  type MensagemAssistente,
} from '@torres/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiFalsa, chamadasPara, json, renderApp, USUARIO_TESTE } from '@/test/render-app';

vi.setConfig({ testTimeout: 20_000 });

const BASE = '/api/painel/assistente';
const ID_CONVERSA = '00000000-0000-4000-8000-0000000000a1';
const ID_OUTRA = '00000000-0000-4000-8000-0000000000a2';
const PERGUNTA = 'Quantos agendamentos temos hoje?';
const RESPOSTA = 'Hoje temos um total de 7 agendamentos.';
const PLACEHOLDER = 'Pergunte sobre seus dados... (Enter para enviar)';

const agora = () => new Date().toISOString();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function conversa(id: string, titulo: string): ConversaAssistente {
  return { id, titulo, criadaEm: agora(), atualizadaEm: agora() };
}

function mensagem(id: string, papel: MensagemAssistente['papel'], conteudo: string) {
  return { id, papel, conteudo, criadaEm: agora() } satisfies MensagemAssistente;
}

interface Estado {
  conversas: ConversaAssistente[];
  mensagens: Record<string, MensagemAssistente[]>;
}

/** API do assistente em memória: perguntar e excluir alteram o que a lista devolve depois. */
function api(
  inicial: Estado = { conversas: [], mensagens: {} },
  { permissoes = PERMISSOES, falhaPergunta = false } = {},
) {
  const estado: Estado = structuredClone(inicial);
  let totalMensagens = 0;
  const rotas: Record<string, (init?: RequestInit) => Response | Promise<Response>> = {
    [`${BASE}/conversas`]: () => json({ data: estado.conversas }),
    [`${BASE}/perguntas`]: async (init) => {
      if (falhaPergunta) {
        return json(
          { statusCode: 503, code: 'ASSISTENTE_INDISPONIVEL', message: 'Indisponível' },
          503,
        );
      }
      const corpo = JSON.parse(String(init?.body)) as { conversaId?: string; pergunta: string };
      const nova = !corpo.conversaId;
      const id = corpo.conversaId ?? ID_CONVERSA;
      if (nova) estado.conversas.unshift(conversa(id, corpo.pergunta));
      const pergunta = mensagem(uuid(100 + totalMensagens++), 'USUARIO', corpo.pergunta);
      const resposta = mensagem(uuid(100 + totalMensagens++), 'ASSISTENTE', RESPOSTA);
      estado.mensagens[id] = [...(estado.mensagens[id] ?? []), pergunta, resposta];
      const atual = estado.conversas.find((c) => c.id === id)!;
      return json({ conversa: atual, pergunta, resposta }, 201);
    },
  };
  for (const id of [ID_CONVERSA, ID_OUTRA]) {
    rotas[`${BASE}/conversas/${id}`] = (init) => {
      if (init?.method === 'DELETE') {
        estado.conversas = estado.conversas.filter((c) => c.id !== id);
        return new Response(null, { status: 204 });
      }
      const atual = estado.conversas.find((c) => c.id === id)!;
      return json({
        ...atual,
        mensagens: estado.mensagens[id] ?? [],
      } satisfies ConversaAssistenteDetalhe);
    };
  }
  return apiFalsa({ usuario: { ...USUARIO_TESTE, permissoes: [...permissoes] }, rotas });
}

const COM_CONVERSA: Estado = {
  conversas: [conversa(ID_CONVERSA, PERGUNTA), conversa(ID_OUTRA, 'Qual o faturamento deste mes?')],
  mensagens: {
    [ID_CONVERSA]: [
      mensagem(uuid(1), 'USUARIO', PERGUNTA),
      mensagem(uuid(2), 'ASSISTENTE', RESPOSTA),
    ],
    [ID_OUTRA]: [
      mensagem(uuid(3), 'USUARIO', 'Qual o faturamento deste mes?'),
      mensagem(uuid(4), 'ASSISTENTE', 'R$ 15.000,50'),
    ],
  },
};

describe('Busca Inteligente (Assistente)', () => {
  it('estado vazio: boas-vindas, 4 sugestões, lista sem conversas e envio desabilitado', async () => {
    renderApp('/busca', api());

    expect(
      await screen.findByRole('heading', { name: 'Assistente Inteligente' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pergunte sobre seus dados — consulta o banco em tempo real'),
    ).toBeInTheDocument();
    expect(screen.getByText('Como posso ajudar?')).toBeInTheDocument();
    for (const sugestao of [
      PERGUNTA,
      'Quais pacientes tem contas em aberto?',
      'Me faz um relatorio dos 10 maiores devedores',
      'Qual o faturamento deste mes?',
    ]) {
      expect(screen.getByRole('button', { name: sugestao })).toBeInTheDocument();
    }
    expect(await screen.findByText('Nenhuma conversa ainda')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  it('clicar numa sugestão envia a pergunta, mostra a resposta e cria a conversa em "Hoje"', async () => {
    const fetchMock = api();
    renderApp('/busca', fetchMock);

    await userEvent.click(await screen.findByRole('button', { name: PERGUNTA }));

    expect(await screen.findByText(RESPOSTA)).toBeInTheDocument();
    const [, init] = chamadasPara(fetchMock, `${BASE}/perguntas`)[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ pergunta: PERGUNTA });
    const lista = screen.getByRole('complementary', { name: 'Conversas' });
    expect(await within(lista).findByText('Hoje')).toBeInTheDocument();
    expect(within(lista).getByRole('button', { name: PERGUNTA })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.queryByText('Como posso ajudar?')).not.toBeInTheDocument();
  });

  it('Enter envia; Shift+Enter não; a pergunta seguinte continua a mesma conversa', async () => {
    const fetchMock = api();
    renderApp('/busca', fetchMock);
    const campo = await screen.findByPlaceholderText(PLACEHOLDER);

    await userEvent.type(campo, 'Primeira{Shift>}{Enter}{/Shift}linha');
    expect(chamadasPara(fetchMock, `${BASE}/perguntas`)).toHaveLength(0);
    expect(campo).toHaveValue('Primeira\nlinha');

    await userEvent.type(campo, '{Enter}');
    expect(await screen.findByText(RESPOSTA)).toBeInTheDocument();
    expect(campo).toHaveValue('');

    await userEvent.type(campo, 'Segunda{Enter}');
    await waitFor(() => expect(chamadasPara(fetchMock, `${BASE}/perguntas`)).toHaveLength(2));
    const [, init] = chamadasPara(fetchMock, `${BASE}/perguntas`)[1]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      conversaId: ID_CONVERSA,
      pergunta: 'Segunda',
    });
    expect(await screen.findAllByText(RESPOSTA)).toHaveLength(2);
  });

  it('abre uma conversa da lista com as mensagens e "Nova conversa" volta ao início', async () => {
    renderApp('/busca', api(COM_CONVERSA));

    const lista = await screen.findByRole('complementary', { name: 'Conversas' });
    await userEvent.click(
      await within(lista).findByRole('button', { name: 'Qual o faturamento deste mes?' }),
    );
    expect(await screen.findByText('R$ 15.000,50')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(await screen.findByText('Como posso ajudar?')).toBeInTheDocument();
  });

  it('exclui a conversa só depois da confirmação', async () => {
    const fetchMock = api(COM_CONVERSA);
    renderApp('/busca', fetchMock);
    const lista = await screen.findByRole('complementary', { name: 'Conversas' });
    await userEvent.click(await within(lista).findByRole('button', { name: PERGUNTA }));
    await screen.findByText(RESPOSTA);

    await userEvent.click(within(lista).getAllByRole('button', { name: 'Excluir conversa' })[0]!);
    const dialogo = await screen.findByRole('alertdialog');
    expect(within(dialogo).getByText('Excluir conversa?')).toBeInTheDocument();
    expect(
      chamadasPara(fetchMock, `${BASE}/conversas/${ID_CONVERSA}`).filter(
        ([, i]) => i?.method === 'DELETE',
      ),
    ).toHaveLength(0);

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Excluir' }));

    await waitFor(() =>
      expect(within(lista).queryByRole('button', { name: PERGUNTA })).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('Como posso ajudar?')).toBeInTheDocument();
    expect(
      within(lista).getByRole('button', { name: 'Qual o faturamento deste mes?' }),
    ).toBeInTheDocument();
  });

  it('cancelar a confirmação mantém a conversa', async () => {
    const fetchMock = api(COM_CONVERSA);
    renderApp('/busca', fetchMock);
    const lista = await screen.findByRole('complementary', { name: 'Conversas' });

    await userEvent.click(
      (await within(lista).findAllByRole('button', { name: 'Excluir conversa' }))[0]!,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(within(lista).getByRole('button', { name: PERGUNTA })).toBeInTheDocument();
    expect(chamadasPara(fetchMock, `${BASE}/conversas/${ID_CONVERSA}`)).toHaveLength(0);
  });

  it('recolhe e expande o painel lateral', async () => {
    renderApp('/busca', api());

    await userEvent.click(await screen.findByRole('button', { name: 'Recolher painel lateral' }));
    expect(screen.queryByRole('complementary', { name: 'Conversas' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Expandir painel lateral' }));
    expect(await screen.findByRole('complementary', { name: 'Conversas' })).toBeInTheDocument();
  });

  it('se o assistente falha, a pergunta volta para o campo e nada é gravado na tela', async () => {
    renderApp('/busca', api(undefined, { falhaPergunta: true }));
    const campo = await screen.findByPlaceholderText(PLACEHOLDER);

    await userEvent.type(campo, 'Quanto faturamos?{Enter}');

    await waitFor(() => expect(campo).toHaveValue('Quanto faturamos?'));
    expect(screen.getByText('Como posso ajudar?')).toBeInTheDocument();
    expect(screen.queryByText(RESPOSTA)).not.toBeInTheDocument();
  });

  it('sem permissão de criar não há campo nem sugestões; sem excluir não há lixeira', async () => {
    renderApp(
      '/busca',
      api(COM_CONVERSA, {
        permissoes: PERMISSOES.filter(
          (p) => p !== 'painel.busca-inteligente.criar' && p !== 'painel.busca-inteligente.excluir',
        ),
      }),
    );

    const lista = await screen.findByRole('complementary', { name: 'Conversas' });
    await within(lista).findByRole('button', { name: PERGUNTA });
    expect(screen.queryByPlaceholderText(PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir conversa' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: PERGUNTA })).toHaveLength(1);
  });

  it.each([
    [
      'en',
      'Smart Assistant',
      'How can I help?',
      'No conversations yet',
      'Ask about your data... (Enter to send)',
      'How many appointments do we have today?',
    ],
    [
      'es',
      'Asistente Inteligente',
      '¿Cómo puedo ayudar?',
      'Aún no hay conversaciones',
      'Pregunta sobre tus datos... (Enter para enviar)',
      '¿Cuántas citas tenemos hoy?',
    ],
  ] as const)(
    'textos em %s',
    async (idioma, titulo, boasVindas, semConversas, placeholder, sugestao) => {
      renderApp(
        '/busca',
        apiFalsa({
          usuario: { ...USUARIO_TESTE, preferencias: { ...PREFERENCIAS_PADRAO, idioma } },
          rotas: { [`${BASE}/conversas`]: () => json({ data: [] }) },
        }),
      );

      expect(await screen.findByRole('heading', { name: titulo })).toBeInTheDocument();
      expect(screen.getByText(boasVindas)).toBeInTheDocument();
      expect(await screen.findByText(semConversas)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(placeholder)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: sugestao })).toBeInTheDocument();
    },
  );
});
