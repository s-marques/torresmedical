import type { TransactionHost } from '@nestjs-cls/transactional';
import { Logger } from '@nestjs/common';
import type { ClsService } from 'nestjs-cls';
import type { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ArquivosService } from '../../../common/storage/arquivos.service';
import { AssinaturaEventosWhatsapp } from './assinatura-eventos-whatsapp';
import type { ConexaoCanalWhatsappService } from './conexao-canal-whatsapp.service';
import {
  EVENTO_WHATSAPP_RECEBIDO,
  EventosWhatsappRecebidosService,
  MAX_MIDIA_BYTES,
} from './eventos-whatsapp-recebidos.service';
import type { MensagemProvedor } from './provedores/eventos-provedor';

jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const CANAL = 'canal-1';
const QUANDO = new Date('2026-12-15T12:00:00Z');

function mensagem(dados: Partial<MensagemProvedor> = {}): MensagemProvedor {
  return {
    tipo: 'MENSAGEM',
    idExterno: '3EB0AAA',
    telefone: '5565988887777',
    deMim: false,
    nomePerfil: null,
    enviadaEm: QUANDO,
    tipoMensagem: 'TEXTO',
    conteudo: 'Oi',
    duracaoSegundos: null,
    respondeAIdExterno: null,
    midia: null,
    ...dados,
  };
}

function setup(registro: unknown = null) {
  const eventoWhatsappRecebido = {
    create: jest.fn().mockResolvedValue({ id: 'ev-1' }),
    findUnique: jest.fn().mockResolvedValue(registro),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const txHost = { tx: { eventoWhatsappRecebido } } as unknown as TransactionHost<PrismaAdapter>;
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const arquivos = { salvarGerado: jest.fn().mockResolvedValue({ id: 'arq-1' }) };
  const service = new EventosWhatsappRecebidosService(
    txHost,
    events as unknown as EventPublisher,
    arquivos as unknown as ArquivosService,
  );
  return { service, eventoWhatsappRecebido, events, arquivos };
}

describe('EventosWhatsappRecebidosService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('registrar: guarda o evento e publica só o id', async () => {
    const { service, eventoWhatsappRecebido, events } = setup();

    await expect(service.registrar(CANAL, mensagem())).resolves.toBe('ev-1');

    expect(eventoWhatsappRecebido.create).toHaveBeenCalledWith({
      data: {
        canalId: CANAL,
        dados: expect.objectContaining({ idExterno: '3EB0AAA', enviadaEm: QUANDO.toISOString() }),
      },
      select: { id: true },
    });
    expect(events.publish).toHaveBeenCalledWith(EVENTO_WHATSAPP_RECEBIDO, { eventoId: 'ev-1' });
  });

  it('mídia em base64 (ou data URL): guardada em whatsapp-midia; o base64 não fica no evento', async () => {
    const { service, eventoWhatsappRecebido, arquivos } = setup();

    await service.registrar(
      CANAL,
      mensagem({
        tipoMensagem: 'AUDIO',
        midia: {
          base64: 'data:audio/ogg;base64,T2dnUw==',
          url: 'https://s3/x',
          contentType: 'audio/ogg; codecs=opus',
          nomeArquivo: null,
        },
      }),
    );

    expect(arquivos.salvarGerado).toHaveBeenCalledWith({
      uso: 'whatsapp-midia',
      nomeOriginal: 'midia.ogg',
      contentType: 'audio/ogg',
      conteudo: Buffer.from('OggS'),
      criadoPor: null,
    });
    const dados = eventoWhatsappRecebido.create.mock.calls[0]![0].data.dados;
    expect(dados.midia).toEqual({
      arquivoId: 'arq-1',
      url: null,
      contentType: 'audio/ogg; codecs=opus',
      nomeArquivo: null,
    });
    expect(JSON.stringify(dados)).not.toContain('T2dnUw');
  });

  it('mídia maior que o limite: não guarda (fica indisponível)', async () => {
    const { service, arquivos, eventoWhatsappRecebido } = setup();
    const grande = 'A'.repeat(Math.ceil((MAX_MIDIA_BYTES * 4) / 3) + 8);

    await service.registrar(
      CANAL,
      mensagem({
        tipoMensagem: 'VIDEO',
        midia: { base64: grande, url: null, contentType: 'video/mp4', nomeArquivo: 'v.mp4' },
      }),
    );

    expect(arquivos.salvarGerado).not.toHaveBeenCalled();
    expect(eventoWhatsappRecebido.create.mock.calls[0]![0].data.dados.midia.arquivoId).toBeNull();
  });

  it('ler: devolve o evento validado; inexistente ou malformado, null', async () => {
    const guardado = { ...mensagem(), enviadaEm: QUANDO.toISOString() };
    await expect(
      setup({ id: 'ev-1', canalId: CANAL, dados: guardado }).service.ler('ev-1'),
    ).resolves.toEqual({ id: 'ev-1', canalId: CANAL, evento: mensagem() });

    await expect(setup(null).service.ler('ev-1')).resolves.toBeNull();

    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await expect(
      setup({ id: 'ev-1', canalId: CANAL, dados: { tipo: 'OUTRO' } }).service.ler('ev-1'),
    ).resolves.toBeNull();
  });

  it('remover: apaga a linha (sem erro se já foi)', async () => {
    const { service, eventoWhatsappRecebido } = setup();
    await service.remover('ev-1');
    expect(eventoWhatsappRecebido.deleteMany).toHaveBeenCalledWith({ where: { id: 'ev-1' } });
  });

  describe('baixarMidia', () => {
    const midia = {
      arquivoId: null,
      url: 'https://s3/laudo.pdf',
      contentType: null,
      nomeArquivo: 'laudo.pdf',
    };

    it('baixa do S3 do provedor e guarda', async () => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
        );
      const { service, arquivos } = setup();

      await expect(service.baixarMidia(midia)).resolves.toBe('arq-1');

      expect(arquivos.salvarGerado).toHaveBeenCalledWith(
        expect.objectContaining({ nomeOriginal: 'laudo.pdf', contentType: 'application/pdf' }),
      );
    });

    it('link inválido, erro HTTP, arquivo grande ou falha de rede: null', async () => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const { service, arquivos } = setup();
      const fetch = jest.spyOn(globalThis, 'fetch');

      await expect(
        service.baixarMidia({ ...midia, url: 'file:///etc/passwd' }),
      ).resolves.toBeNull();
      fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
      await expect(service.baixarMidia(midia)).resolves.toBeNull();
      fetch.mockResolvedValueOnce(
        new Response('x', {
          status: 200,
          headers: { 'content-length': String(MAX_MIDIA_BYTES + 1) },
        }),
      );
      await expect(service.baixarMidia(midia)).resolves.toBeNull();
      fetch.mockRejectedValueOnce(new Error('timeout'));
      await expect(service.baixarMidia(midia)).resolves.toBeNull();

      expect(arquivos.salvarGerado).not.toHaveBeenCalled();
    });
  });
});

describe('AssinaturaEventosWhatsapp', () => {
  const env = process.env.WHATSAPP_WEBHOOK_BASE_URL;
  afterEach(() => {
    process.env.WHATSAPP_WEBHOOK_BASE_URL = env;
    jest.restoreAllMocks();
  });

  function setupAssinatura(total: Promise<number>) {
    const cls = { run: jest.fn((fn: () => unknown) => fn()) } as unknown as ClsService;
    const conexao = { assinarEventosDosCanais: jest.fn(() => total) };
    return {
      assinatura: new AssinaturaEventosWhatsapp(
        cls,
        conexao as unknown as ConexaoCanalWhatsappService,
      ),
      conexao,
    };
  }

  it('sem WHATSAPP_WEBHOOK_BASE_URL não faz nada na subida', () => {
    delete process.env.WHATSAPP_WEBHOOK_BASE_URL;
    const { assinatura, conexao } = setupAssinatura(Promise.resolve(0));

    assinatura.onApplicationBootstrap();

    expect(conexao.assinarEventosDosCanais).not.toHaveBeenCalled();
  });

  it('com a URL, atualiza em segundo plano; erro só vai para o log', async () => {
    process.env.WHATSAPP_WEBHOOK_BASE_URL = 'http://api:3000';
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const logErro = jest.spyOn(Logger.prototype, 'error').mockImplementation();

    const ok = setupAssinatura(Promise.resolve(2));
    ok.assinatura.onApplicationBootstrap();
    expect(ok.conexao.assinarEventosDosCanais).toHaveBeenCalled();
    await expect(ok.assinatura.rodar()).resolves.toBe(2);

    const falha = setupAssinatura(Promise.reject(new TypeError('x')));
    await expect(falha.assinatura.rodar()).resolves.toBe(0);
    expect(JSON.stringify(logErro.mock.calls)).toContain('TypeError');
  });
});
