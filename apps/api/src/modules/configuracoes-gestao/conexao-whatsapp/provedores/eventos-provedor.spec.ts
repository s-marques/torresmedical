import {
  converterEvento,
  converterEventoDinasti,
  converterEventoEvolution,
  telefoneDoJid,
  type MensagemProvedor,
} from './eventos-provedor';

const CONTATO = '5565988887777';
const JID = `${CONTATO}@s.whatsapp.net`;
const QUANDO = '2026-12-15T12:00:00Z';

function info(dados: Record<string, unknown> = {}) {
  return {
    ID: '3EB0AAA',
    Chat: JID,
    Sender: JID,
    IsFromMe: false,
    IsGroup: false,
    PushName: 'Contato Teste',
    Timestamp: QUANDO,
    ...dados,
  };
}

/** Corpo do webhook da DinastiAPI para uma mensagem. */
function dinasti(
  mensagem: Record<string, unknown>,
  dados: Record<string, unknown> = {},
  infoExtra: Record<string, unknown> = {},
) {
  return {
    eventType: 'Message',
    userID: 'inst-1',
    data: { type: 'Message', event: { Info: info(infoExtra), Message: mensagem }, ...dados },
  };
}

/** Corpo do webhook do Evolution Go para uma mensagem. */
function evolution(mensagem: Record<string, unknown>, infoExtra: Record<string, unknown> = {}) {
  return {
    event: 'Message',
    instanceId: 'inst-1',
    data: { Info: info(infoExtra), Message: mensagem, IsEdit: false },
  };
}

function comoMensagem(evento: unknown): MensagemProvedor {
  expect(evento).toMatchObject({ tipo: 'MENSAGEM' });
  return evento as MensagemProvedor;
}

describe('conversão dos eventos do webhook (#376)', () => {
  describe('texto', () => {
    it.each([
      ['DinastiAPI', converterEventoDinasti(dinasti({ conversation: 'Quero marcar' }))],
      ['Evolution Go', converterEventoEvolution(evolution({ conversation: 'Quero marcar' }))],
    ])('%s: mensagem do cliente', (_provedor, evento) => {
      expect(evento).toEqual({
        tipo: 'MENSAGEM',
        idExterno: '3EB0AAA',
        telefone: CONTATO,
        deMim: false,
        nomePerfil: 'Contato Teste',
        enviadaEm: new Date(QUANDO),
        tipoMensagem: 'TEXTO',
        conteudo: 'Quero marcar',
        duracaoSegundos: null,
        respondeAIdExterno: null,
        midia: null,
      });
    });

    it('texto estendido com citação', () => {
      const evento = comoMensagem(
        converterEventoEvolution(
          evolution({
            extendedTextMessage: { text: 'Sim', contextInfo: { stanzaID: '3EB0ORIG' } },
          }),
        ),
      );
      expect(evento).toMatchObject({ conteudo: 'Sim', respondeAIdExterno: '3EB0ORIG' });
    });

    it('mensagem temporária vem embrulhada', () => {
      const evento = comoMensagem(
        converterEventoDinasti(
          dinasti({ ephemeralMessage: { message: { extendedTextMessage: { text: 'Oi' } } } }),
        ),
      );
      expect(evento.conteudo).toBe('Oi');
    });
  });

  describe('mídia', () => {
    it('DinastiAPI: imagem com legenda e o arquivo em base64 no data', () => {
      const evento = comoMensagem(
        converterEventoDinasti(
          dinasti(
            { imageMessage: { caption: 'Exame', mimetype: 'image/jpeg' } },
            { base64: 'QUJD', mimeType: 'image/jpeg', fileName: 'foto.jpg' },
          ),
        ),
      );
      expect(evento).toMatchObject({
        tipoMensagem: 'IMAGEM',
        conteudo: 'Exame',
        midia: { base64: 'QUJD', url: null, contentType: 'image/jpeg', nomeArquivo: 'foto.jpg' },
      });
    });

    it('DinastiAPI: mídia no S3 do provedor', () => {
      const evento = comoMensagem(
        converterEventoDinasti(
          dinasti(
            { documentMessage: { fileName: 'laudo.pdf', mimetype: 'application/pdf' } },
            { s3: { url: 'https://s3.exemplo/laudo.pdf', mimeType: 'application/pdf' } },
          ),
        ),
      );
      expect(evento).toMatchObject({
        tipoMensagem: 'DOCUMENTO',
        conteudo: '',
        midia: {
          base64: null,
          url: 'https://s3.exemplo/laudo.pdf',
          contentType: 'application/pdf',
          nomeArquivo: 'laudo.pdf',
        },
      });
    });

    it('Evolution Go: áudio com duração e base64 dentro do Message', () => {
      const evento = comoMensagem(
        converterEventoEvolution(
          evolution({
            audioMessage: { seconds: 7, mimetype: 'audio/ogg; codecs=opus', PTT: true },
            base64: 'T2dn',
          }),
        ),
      );
      expect(evento).toMatchObject({
        tipoMensagem: 'AUDIO',
        duracaoSegundos: 7,
        midia: { base64: 'T2dn', url: null, contentType: 'audio/ogg; codecs=opus' },
      });
    });

    it('Evolution Go: documento com legenda (embrulhado) e mídia no MinIO', () => {
      const evento = comoMensagem(
        converterEventoEvolution(
          evolution({
            documentWithCaptionMessage: {
              message: { documentMessage: { caption: 'Segue', fileName: 'a.pdf' } },
            },
            mediaUrl: 'http://minio/a.pdf',
            mimetype: 'application/pdf',
          }),
        ),
      );
      expect(evento).toMatchObject({
        tipoMensagem: 'DOCUMENTO',
        conteudo: 'Segue',
        midia: { url: 'http://minio/a.pdf', contentType: 'application/pdf', nomeArquivo: 'a.pdf' },
      });
    });

    it('vídeo e figurinha', () => {
      expect(
        comoMensagem(converterEventoEvolution(evolution({ videoMessage: { seconds: 3.6 } })))
          .duracaoSegundos,
      ).toBe(4);
      expect(
        comoMensagem(converterEventoEvolution(evolution({ stickerMessage: {} }))).tipoMensagem,
      ).toBe('FIGURINHA');
    });
  });

  it('localização e cartão de contato', () => {
    expect(
      comoMensagem(
        converterEventoDinasti(
          dinasti({ locationMessage: { degreesLatitude: -15.6, degreesLongitude: -56.1 } }),
        ),
      ),
    ).toMatchObject({ tipoMensagem: 'LOCALIZACAO', conteudo: 'lat:-15.6,lng:-56.1' });
    expect(
      comoMensagem(
        converterEventoDinasti(
          dinasti({
            contactMessage: {
              displayName: 'Fulano',
              vcard: 'BEGIN:VCARD\nTEL;type=CELL;waid=5511999990000:+55 11 99999-0000\nEND:VCARD',
            },
          }),
        ),
      ),
    ).toMatchObject({ tipoMensagem: 'CONTATO', conteudo: 'Fulano 5511999990000' });
  });

  describe('número do contato', () => {
    it('enviada pelo próprio celular: deMim, número do destinatário, sem nome de perfil', () => {
      const evento = comoMensagem(
        converterEventoEvolution(
          evolution(
            { conversation: 'Já te ligo' },
            {
              IsFromMe: true,
              Chat: '1000@lid',
              Sender: '5565911112222@s.whatsapp.net',
              RecipientAlt: JID,
            },
          ),
        ),
      );
      expect(evento).toMatchObject({ deMim: true, telefone: CONTATO, nomePerfil: null });
    });

    it('conta com LID: o número vem no SenderAlt', () => {
      const evento = comoMensagem(
        converterEventoDinasti(
          dinasti(
            { conversation: 'Oi' },
            {},
            { Chat: '1000@lid', Sender: '1000@lid', SenderAlt: `${CONTATO}:2@s.whatsapp.net` },
          ),
        ),
      );
      expect(evento.telefone).toBe(CONTATO);
    });

    it('sem número de telefone: ignorada', () => {
      expect(
        converterEventoDinasti(
          dinasti({ conversation: 'Oi' }, {}, { Chat: '1@lid', Sender: '1@lid' }),
        ),
      ).toEqual({ tipo: 'IGNORADO', motivo: 'SEM_NUMERO' });
    });
  });

  describe('descartes', () => {
    it.each([
      ['grupo', dinasti({ conversation: 'Oi' }, {}, { Chat: '1203@g.us', IsGroup: true }), 'GRUPO'],
      [
        'status (broadcast)',
        dinasti(
          { conversation: 'Oi' },
          {},
          { Chat: 'status@broadcast', Sender: 'status@broadcast' },
        ),
        'SEM_NUMERO',
      ],
      [
        'canal (newsletter)',
        dinasti({ conversation: 'Oi' }, {}, { Chat: '1203@newsletter', Sender: '1203@newsletter' }),
        'SEM_NUMERO',
      ],
      [
        'eco do que a API enviou',
        dinasti({ conversation: 'Oi' }, {}, { IsFromAPI: true }),
        'ECO_DA_API',
      ],
      ['reação', dinasti({ reactionMessage: { text: '👍' } }), 'NAO_SUPORTADO'],
      ['sem id', dinasti({ conversation: 'Oi' }, {}, { ID: '' }), 'FORMATO_INVALIDO'],
    ])('%s', (_caso, corpo, motivo) => {
      expect(converterEventoDinasti(corpo)).toEqual({ tipo: 'IGNORADO', motivo });
    });

    it('edição (Evolution Go) e corpo sem evento', () => {
      expect(
        converterEventoEvolution({
          event: 'Message',
          data: { Info: info(), IsEdit: true, Message: {} },
        }),
      ).toEqual({ tipo: 'IGNORADO', motivo: 'NAO_SUPORTADO' });
      expect(converterEventoDinasti(null)).toEqual({
        tipo: 'IGNORADO',
        motivo: 'FORMATO_INVALIDO',
      });
      expect(converterEventoEvolution({ data: {} })).toEqual({
        tipo: 'IGNORADO',
        motivo: 'FORMATO_INVALIDO',
      });
    });
  });

  describe('confirmações de entrega e leitura', () => {
    it('DinastiAPI: ReadReceipt lido e entregue', () => {
      expect(
        converterEventoDinasti({
          eventType: 'ReadReceipt',
          data: {
            type: 'ReadReceipt',
            state: 'Read',
            event: { MessageIDs: ['A', 'B'], Type: 'read' },
          },
        }),
      ).toEqual({ tipo: 'RECIBO', idsExternos: ['A', 'B'], estado: 'LIDA' });
      expect(
        converterEventoDinasti({
          eventType: 'ReadReceipt',
          data: { event: { MessageIDs: ['A'], Type: '' } },
        }),
      ).toEqual({ tipo: 'RECIBO', idsExternos: ['A'], estado: 'ENTREGUE' });
    });

    it('Evolution Go: Receipt com state; leitura no próprio aparelho e grupo não contam', () => {
      expect(
        converterEventoEvolution({
          event: 'Receipt',
          state: 'Delivered',
          data: { MessageIDs: ['A'] },
        }),
      ).toEqual({ tipo: 'RECIBO', idsExternos: ['A'], estado: 'ENTREGUE' });
      expect(
        converterEventoEvolution({ event: 'Receipt', state: 'Read', data: { MessageIDs: ['A'] } }),
      ).toMatchObject({ estado: 'LIDA' });
      expect(
        converterEventoEvolution({
          event: 'Receipt',
          state: 'ReadSelf',
          data: { MessageIDs: ['A'] },
        }),
      ).toEqual({ tipo: 'IGNORADO', motivo: 'NAO_SUPORTADO' });
      expect(
        converterEventoEvolution({
          event: 'Receipt',
          state: 'Read',
          data: { MessageIDs: ['A'], IsGroup: true },
        }),
      ).toEqual({ tipo: 'IGNORADO', motivo: 'GRUPO' });
      expect(converterEventoEvolution({ event: 'Receipt', data: {} })).toMatchObject({
        tipo: 'IGNORADO',
      });
    });
  });

  it('eventos de conexão seguem pelo nome', () => {
    expect(converterEvento('DINASTI_API', { eventType: 'LoggedOut', data: {} })).toEqual({
      tipo: 'CONEXAO',
      nome: 'LoggedOut',
    });
    expect(converterEvento('EVOLUTION_GO', { event: 'QRCode', data: {} })).toEqual({
      tipo: 'CONEXAO',
      nome: 'QRCode',
    });
  });

  it('data/hora: texto ISO, segundos ou milissegundos; inválida vira agora', () => {
    const em = (Timestamp: unknown) =>
      comoMensagem(converterEventoDinasti(dinasti({ conversation: 'x' }, {}, { Timestamp })))
        .enviadaEm;
    expect(em(1_765_800_000)).toEqual(new Date(1_765_800_000_000));
    expect(em(1_765_800_000_000)).toEqual(new Date(1_765_800_000_000));
    const antes = Date.now();
    expect(em('0001-01-01T00:00:00Z').getTime()).toBeGreaterThanOrEqual(antes);
  });

  it('telefoneDoJid: só conversa individual', () => {
    expect(telefoneDoJid(`${CONTATO}:12@s.whatsapp.net`)).toBe(CONTATO);
    expect(telefoneDoJid(`${CONTATO}@c.us`)).toBe(CONTATO);
    expect(telefoneDoJid('1203@g.us')).toBeNull();
    expect(telefoneDoJid('1000@lid')).toBeNull();
    expect(telefoneDoJid(42)).toBeNull();
  });
});
