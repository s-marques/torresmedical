import {
  agruparContatos,
  montarAnuncioLegado,
  montarConversaLegado,
  montarMensagemLegado,
  montarRegraAgenteLegado,
  montarTagLegado,
  nomeDeRegra,
  originalDaEdicao,
  telefoneForaDoPadrao,
  type ConversaLegadoLinha,
  type MensagemLegadoLinha,
  type RegraAgenteLegadoLinha,
} from './whatsapp-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
function conversa(id: number, parcial: Partial<ConversaLegadoLinha> = {}): ConversaLegadoLinha {
  return {
    id,
    cliente_id: null,
    telefone_cliente: '(65) 90000-0001',
    nome_cliente: null,
    foto_url: null,
    atendente_id: null,
    status: 'finalizada',
    ultimo_mensagem_em: '2026-06-01 10:00:00',
    transferido_de: null,
    transferido_em: null,
    observacao_bot: null,
    created_at: '2026-06-01 09:00:00',
    updated_at: null,
    ...parcial,
  };
}

function mensagem(id: number, parcial: Partial<MensagemLegadoLinha> = {}): MensagemLegadoLinha {
  return {
    id,
    conversa_id: 1,
    remetente: 'cliente',
    remetente_id: null,
    tipo: 'text',
    conteudo: 'Olá',
    media_url: null,
    whatsapp_id: 'ABC1',
    reply_to_id: null,
    status: 'received',
    metadata: null,
    created_at: '2026-06-01 10:00:00',
    ...parcial,
  };
}

const REGRA: RegraAgenteLegadoLinha = {
  id: 1,
  nome: 'nao_vender_convênio',
  descricao: ' Regra fictícia ',
  tipo: 'pos_resposta',
  gatilho: 'venda',
  condicao: { operador: 'AND', regras: [{ campo: 'resposta_contem', op: 'contains', valor: 'x' }] },
  acao: 'substituir',
  mensagem_cliente: 'Texto fictício',
  mensagem_log: null,
  ativo: true,
  ordem: 3,
  modo: 'ativo',
  created_at: new Date('2026-06-01T12:00:00Z'),
  updated_at: null,
};

describe('whatsapp-legado (#178)', () => {
  it('tag: inativa entra excluída; sem nome é recusada', () => {
    expect(
      montarTagLegado({ id: 1, nome: ' VIP ', cor: '#ff0000', ativo: true, created_at: null }),
    ).toEqual({ nome: 'VIP', cor: '#ff0000', deletedAt: null });
    expect(
      montarTagLegado({
        id: 2,
        nome: 'Antiga',
        cor: null,
        ativo: false,
        created_at: '2026-06-01 09:00:00',
      }),
    ).toMatchObject({ cor: '#64748b', deletedAt: new Date('2026-06-01T12:00:00.000Z') });
    expect(
      montarTagLegado({ id: 3, nome: ' ', cor: null, ativo: true, created_at: null }),
    ).toBeNull();
  });

  it('um contato por número, com os dados da conversa mais recente que os tem', () => {
    const contatos = agruparContatos([
      conversa(3, { telefone_cliente: '65900000001', nome_cliente: 'Nome B', cliente_id: 9 }),
      conversa(1, { nome_cliente: 'Nome A', foto_url: 'https://foto' }),
      conversa(2, { telefone_cliente: '' }),
      conversa(4, { telefone_cliente: '+44 7000 000000' }),
    ]);
    expect([...contatos.values()]).toEqual([
      {
        legadoId: 1,
        telefone: '5565900000001',
        nome: 'Nome B',
        fotoUrl: 'https://foto',
        clienteId: 9,
      },
      { legadoId: 4, telefone: '447000000000', nome: null, fotoUrl: null, clienteId: null },
    ]);
    expect(telefoneForaDoPadrao('5565900000001')).toBe(false);
    expect(telefoneForaDoPadrao('447000000000')).toBe(true);
  });

  it('conversa: status e datas no fuso da clínica; status desconhecido é recusado', () => {
    expect(
      montarConversaLegado(
        conversa(1, { status: 'em_atendimento', transferido_em: '2026-06-01 11:00:00' }),
      ),
    ).toEqual({
      status: 'EM_ATENDIMENTO',
      naoLidas: 0,
      ultimaMensagemEm: new Date('2026-06-01T13:00:00.000Z'),
      transferidaEm: new Date('2026-06-01T14:00:00.000Z'),
      observacaoBot: null,
      createdAt: new Date('2026-06-01T12:00:00.000Z'),
    });
    expect(montarConversaLegado(conversa(1, { status: 'arquivada' }))).toBeNull();
  });

  it('mensagem: direção, autor, tipo e status (`received` depende da direção)', () => {
    expect(montarMensagemLegado(mensagem(1))?.dados).toMatchObject({
      direcao: 'RECEBIDA',
      autor: 'CLIENTE',
      tipo: 'TEXTO',
      status: 'ENTREGUE',
      conteudo: 'Olá',
      idExterno: 'ABC1',
      midiaIndisponivel: false,
      enviadaEm: new Date('2026-06-01T13:00:00.000Z'),
    });
    expect(
      montarMensagemLegado(mensagem(2, { remetente: 'bot', tipo: 'interactive' }))?.dados,
    ).toMatchObject({ direcao: 'ENVIADA', autor: 'ASSISTENTE_VIRTUAL', status: 'ENVIADA' });
    expect(
      montarMensagemLegado(mensagem(3, { remetente: 'celular', status: 'read', tipo: 'location' }))
        ?.dados,
    ).toMatchObject({ autor: 'CELULAR', status: 'LIDA', tipo: 'LOCALIZACAO' });
    expect(montarMensagemLegado(mensagem(4, { remetente: 'robo' }))).toBeNull();
    expect(montarMensagemLegado(mensagem(5, { tipo: 'enquete' }))).toBeNull();
    expect(montarMensagemLegado(mensagem(6, { status: 'queued' }))).toBeNull();
  });

  it('mídia sem arquivo, placeholders, reação e revogada (dev, 03/12/2026)', () => {
    const audio = montarMensagemLegado(mensagem(1, { tipo: 'audio', media_url: 'r2://a' }));
    expect(audio).toMatchObject({
      avisos: ['MIDIA_NAO_MIGRADA'],
      dados: { tipo: 'AUDIO', midiaIndisponivel: true },
    });
    expect(montarMensagemLegado(mensagem(2, { tipo: 'document' }))?.dados).toMatchObject({
      midiaIndisponivel: true,
    });
    expect(
      montarMensagemLegado(mensagem(3, { tipo: 'media', conteudo: '[Mensagem nao disponivel]' }))
        ?.dados,
    ).toMatchObject({
      tipo: 'TEXTO',
      midiaIndisponivel: true,
      conteudo: '[Mensagem nao disponivel]',
    });
    expect(montarMensagemLegado(mensagem(4, { media_url: 'r2://b' }))?.dados).toMatchObject({
      tipo: 'TEXTO',
      midiaIndisponivel: true,
    });
    expect(montarMensagemLegado(mensagem(5, { tipo: 'reaction' }))?.dados).toMatchObject({
      tipo: 'REACAO',
      midiaIndisponivel: false,
    });
    expect(
      montarMensagemLegado(mensagem(6, { tipo: 'revogacao', conteudo: null }))?.dados,
    ).toMatchObject({ tipo: 'REVOGADA', conteudo: '' });
  });

  it('apagada: conteúdo vira "[Mensagem apagada]" e o texto vai para conteudoOriginal', () => {
    expect(
      montarMensagemLegado(
        mensagem(1, {
          conteudo: '[Mensagem apagada]',
          metadata: { apagada: true, conteudo_original: 'Antes' },
        }),
      )?.dados,
    ).toMatchObject({
      conteudo: '[Mensagem apagada]',
      conteudoOriginal: 'Antes',
      apagadaEm: new Date('2026-06-01T13:00:00.000Z'),
    });
    expect(
      montarMensagemLegado(
        mensagem(2, { conteudo: 'Texto', metadata: { deleted_at: '2026-06-02T10:00:00+00:00' } }),
      )?.dados,
    ).toMatchObject({
      conteudo: '[Mensagem apagada]',
      conteudoOriginal: 'Texto',
      apagadaEm: new Date('2026-06-02T10:00:00.000Z'),
    });
  });

  it('edições: array `edits` vai como está; eventos entram na original com o texto novo', () => {
    expect(
      montarMensagemLegado(
        mensagem(1, {
          remetente: 'atendente',
          conteudo: 'Atual',
          metadata: {
            edits: [
              { text: 'Primeira', edited_at: '2026-06-01T14:00:00+00:00' },
              { text: 'Segunda', edited_at: '2026-06-01T15:00:00+00:00' },
            ],
          },
        }),
      )?.dados,
    ).toMatchObject({
      conteudo: 'Atual',
      editadaEm: new Date('2026-06-01T15:00:00.000Z'),
      edicoes: [
        { texto: 'Primeira', editadaEm: '2026-06-01T14:00:00.000Z' },
        { texto: 'Segunda', editadaEm: '2026-06-01T15:00:00.000Z' },
      ],
    });

    const eventos = [
      mensagem(12, {
        conteudo: 'Versão 3',
        created_at: '2026-06-01 10:20:00',
        metadata: { edicao_de: 1 },
      }),
      mensagem(11, {
        conteudo: 'Versão 2',
        created_at: '2026-06-01 10:10:00',
        metadata: { edicao_de: 1 },
      }),
    ];
    expect(originalDaEdicao(eventos[0]!)).toBe(1);
    expect(originalDaEdicao(mensagem(2))).toBeNull();
    expect(
      montarMensagemLegado(
        mensagem(1, { conteudo: 'Versão 1', metadata: { editada: true } }),
        eventos,
      )?.dados,
    ).toMatchObject({
      conteudo: 'Versão 3',
      editadaEm: new Date('2026-06-01T13:20:00.000Z'),
      edicoes: [
        { texto: 'Versão 1', editadaEm: '2026-06-01T13:10:00.000Z' },
        { texto: 'Versão 2', editadaEm: '2026-06-01T13:20:00.000Z' },
      ],
    });
  });

  it('origem de anúncio: campos vazios viram texto vazio; sem id externo é recusada', () => {
    const linha = {
      id: '1',
      mensagem_id: 5,
      conversa_id: 1,
      wa_message_id: 'WA1',
      source_app: 'instagram',
      source_type: 'ad',
      source_id: null,
      source_url: 'https://anuncio',
      media_url: null,
      titulo: 'Título',
      corpo: null,
      ctwa_clid: 'C1',
      conversion_source: null,
      criado_em: new Date('2026-06-01T12:00:00Z'),
    };
    expect(montarAnuncioLegado(linha)).toEqual({
      idExternoMensagem: 'WA1',
      origemApp: 'instagram',
      tipo: 'ad',
      anuncioId: '',
      url: 'https://anuncio',
      midiaUrl: '',
      titulo: 'Título',
      corpo: '',
      ctwaClid: 'C1',
      fonteConversao: '',
      cliqueEm: new Date('2026-06-01T12:00:00Z'),
      createdAt: new Date('2026-06-01T12:00:00Z'),
    });
    expect(montarAnuncioLegado({ ...linha, wa_message_id: null })).toBeNull();
  });

  it('regra do agente: nome sem acento, enums e condição validada', () => {
    expect(nomeDeRegra('nao_vender_convênio')).toBe('nao_vender_convenio');
    const regra = montarRegraAgenteLegado(REGRA);
    expect(regra).toEqual({
      ok: true,
      avisos: ['NOME_SEM_ACENTO'],
      dados: expect.objectContaining({
        nome: 'nao_vender_convenio',
        descricao: 'Regra fictícia',
        tipo: 'POS_RESPOSTA',
        gatilho: 'venda',
        acao: 'SUBSTITUIR',
        modo: 'ATIVO',
        ordem: 3,
        mensagemCliente: 'Texto fictício',
        mensagemLog: null,
        createdAt: new Date('2026-06-01T12:00:00Z'),
      }),
    });
    expect(montarRegraAgenteLegado({ ...REGRA, nome: 'uma_regra' })).toMatchObject({ avisos: [] });
    expect(montarRegraAgenteLegado({ ...REGRA, acao: 'ignorar' })).toEqual({
      ok: false,
      codigo: 'REGRA_INVALIDA',
    });
    expect(
      montarRegraAgenteLegado({
        ...REGRA,
        condicao: { operador: 'AND', regras: [{ campo: 'idade', op: '>', valor: 1 }] },
      }),
    ).toEqual({ ok: false, codigo: 'CONDICAO_INVALIDA' });
  });
});
