import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { SegredosService } from '../../src/common/crypto/segredos.service';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { COMANDO_ENVIAR_MENSAGEM } from '../../src/modules/comercial-atendimento/whatsapp/atendimento-whatsapp.service';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';
import { esperarAte } from '../utils/rabbitmq';

const BASE = '/api/configuracoes-gestao/canais-whatsapp';
const TOKEN = 'token-instancia-e2e';
const SEGREDO = 'c'.repeat(64);
const CONTATO = '5565988887777';
const JID = `${CONTATO}@s.whatsapp.net`;
/** O mesmo celular sem o 9º dígito: a forma das contas antigas no WhatsApp (#384). */
const CONTATO_SEM_NONO = '556588887777';

type Provedor = 'DINASTI_API' | 'EVOLUTION_GO';

/** Gateway falso dos dois provedores: guarda os envios de texto. */
interface Gateway {
  server: Server;
  url: string;
  /** Números que "não existem no WhatsApp": o envio responde 500, como a DinastiAPI. */
  foraDoWhatsapp: Set<string>;
  envios: {
    caminho: string;
    cabecalhos: IncomingMessage['headers'];
    corpo: Record<string, unknown>;
  }[];
}

function lerCorpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let texto = '';
    req.on('data', (parte: Buffer) => (texto += parte.toString()));
    req.on('end', () => resolve(texto ? (JSON.parse(texto) as Record<string, unknown>) : {}));
  });
}

async function gatewayFalso(): Promise<Gateway> {
  const envios: Gateway['envios'] = [];
  const foraDoWhatsapp = new Set<string>();
  const server = createServer((req, res) => {
    void (async () => {
      const corpo = await lerCorpo(req);
      const json = (status: number, dados: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(dados));
      if (req.method === 'POST' && req.url === '/chat/send/text' && req.headers.token === TOKEN) {
        envios.push({ caminho: req.url, cabecalhos: req.headers, corpo });
        if (foraDoWhatsapp.has(String(corpo.Phone))) {
          return json(500, { code: 500, error: 'recipient is not on WhatsApp', success: false });
        }
        return json(200, { code: 200, data: { Details: 'Sent', Id: corpo.Id }, success: true });
      }
      if (req.method === 'POST' && req.url === '/send/text' && req.headers.apikey === TOKEN) {
        envios.push({ caminho: req.url, cabecalhos: req.headers, corpo });
        return json(200, { message: 'success', data: { Info: { ID: corpo.id } } });
      }
      return json(404, {});
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { server, url, envios, foraDoWhatsapp };
}

function mensagemDinasti(
  id: string,
  mensagem: Record<string, unknown>,
  info: Record<string, unknown> = {},
) {
  return {
    eventType: 'Message',
    userID: 'inst-e2e',
    data: {
      type: 'Message',
      event: {
        Info: {
          ID: id,
          Chat: JID,
          Sender: JID,
          IsFromMe: false,
          IsGroup: false,
          PushName: 'Contato Teste',
          Timestamp: '2026-12-15T12:00:00Z',
          ...info,
        },
        Message: mensagem,
      },
    },
  };
}

describe('Mensagens do WhatsApp pelo provedor do canal (e2e, #376)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let gw: Gateway;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    gw = await gatewayFalso();
    const segredos = app.get(SegredosService);
    for (const provedor of ['DINASTI_API', 'EVOLUTION_GO'] as const) {
      await prisma.integracaoWhatsapp.create({
        data: { provedor, baseUrl: gw.url, token: segredos.cifrar('token-admin') },
      });
    }
  });

  afterEach(async () => {
    await new Promise((resolve) => gw.server.close(resolve));
  });

  afterAll(async () => {
    await app.close();
  });

  async function criarCanal(
    tipo: Provedor = 'DINASTI_API',
    status: 'CONECTADO' | 'DESCONECTADO' = 'CONECTADO',
  ) {
    const segredos = app.get(SegredosService);
    return prisma.canalWhatsapp.create({
      data: {
        nome: 'Recepção',
        numero: '5565900000000',
        tipo,
        status,
        instanciaId: 'inst-e2e',
        instanciaToken: segredos.cifrar(TOKEN),
        webhookToken: segredos.cifrar(SEGREDO),
      },
    });
  }

  const webhook = (canalId: string, corpo: unknown, segredo = SEGREDO) =>
    request(app.getHttpServer())
      .post(`${BASE}/${canalId}/webhook/${segredo}`)
      .send(corpo as object);

  const mensagemGravada = (idExterno: string) =>
    esperarAte(() => prisma.mensagemWhatsapp.findFirst({ where: { idExterno } }));

  describe('receber', () => {
    it('texto do cliente: entra na conversa com a IA, aciona a IA e é auditado como system', async () => {
      const canal = await criarCanal();

      await webhook(canal.id, mensagemDinasti('3EB0E2E1', { conversation: 'Quero marcar' })).expect(
        204,
      );

      // A fila leva só o id do evento: nada de telefone ou texto.
      const mensagem = await mensagemGravada('3EB0E2E1');
      expect(mensagem).toMatchObject({
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        tipo: 'TEXTO',
        conteudo: 'Quero marcar',
        enviadaEm: new Date('2026-12-15T12:00:00Z'),
      });
      const conversa = await prisma.conversaWhatsapp.findUniqueOrThrow({
        where: { id: mensagem.conversaId },
        include: { contato: true },
      });
      expect(conversa).toMatchObject({ canalId: canal.id, status: 'BOT', naoLidas: 1 });
      expect(conversa.contato).toMatchObject({ telefone: CONTATO, nome: 'Contato Teste' });
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'MensagemWhatsapp',
        entityId: mensagem.id,
        after: { conversaId: conversa.id, direcao: 'RECEBIDA', autor: 'CLIENTE' },
        userId: 'system',
      });
      // Caixa de entrada esvaziada.
      await esperarAte(async () => (await prisma.eventoWhatsappRecebido.count()) === 0);
    });

    it('contato salvo com o 9º dígito passa a ter o número do WhatsApp (#384)', async () => {
      const canal = await criarCanal();
      const contato = await prisma.contatoWhatsapp.create({
        data: { telefone: CONTATO, nome: 'Paciente' },
      });

      await webhook(
        canal.id,
        mensagemDinasti(
          '3EB0SEMNONO',
          { conversation: 'Oi' },
          {
            Chat: `${CONTATO_SEM_NONO}@s.whatsapp.net`,
            Sender: `${CONTATO_SEM_NONO}@s.whatsapp.net`,
          },
        ),
      ).expect(204);
      await mensagemGravada('3EB0SEMNONO');

      const contatos = await prisma.contatoWhatsapp.findMany();
      expect(contatos).toEqual([
        expect.objectContaining({ id: contato.id, telefone: CONTATO_SEM_NONO }),
      ]);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: contato.id,
        before: { nonoDigito: true },
        after: { nonoDigito: false },
      });
    });

    it('a mesma mensagem reenviada pelo provedor não duplica', async () => {
      const canal = await criarCanal();
      const corpo = mensagemDinasti('3EB0E2E2', { conversation: 'Oi' });

      await webhook(canal.id, corpo).expect(204);
      await mensagemGravada('3EB0E2E2');
      await webhook(canal.id, corpo).expect(204);
      await esperarAte(async () => (await prisma.eventoWhatsappRecebido.count()) === 0);

      expect(await prisma.mensagemWhatsapp.count({ where: { idExterno: '3EB0E2E2' } })).toBe(1);
      const conversa = await prisma.conversaWhatsapp.findFirstOrThrow();
      expect(conversa.naoLidas).toBe(1);
    });

    it('Evolution Go: áudio com o arquivo em base64 (corpo acima de 100 KB) vira mídia guardada', async () => {
      const canal = await criarCanal('EVOLUTION_GO');
      const audio = Buffer.alloc(150 * 1024, 7);

      await webhook(canal.id, {
        event: 'Message',
        instanceId: 'inst-e2e',
        data: {
          Info: { ID: '3EB0E2E3', Chat: JID, Sender: JID, IsFromMe: false, IsGroup: false },
          Message: {
            audioMessage: { seconds: 5, mimetype: 'audio/ogg; codecs=opus' },
            base64: audio.toString('base64'),
          },
        },
      }).expect(204);

      const mensagem = await mensagemGravada('3EB0E2E3');
      expect(mensagem).toMatchObject({
        tipo: 'AUDIO',
        duracaoSegundos: 5,
        midiaIndisponivel: false,
      });
      const arquivo = await prisma.arquivo.findUniqueOrThrow({
        where: { id: mensagem.arquivoId! },
      });
      expect(arquivo).toMatchObject({
        uso: 'whatsapp-midia',
        contentType: 'audio/ogg',
        tamanho: audio.length,
      });
    });

    it('mensagem do próprio celular: autor CELULAR, sem acionar a IA nem contar como não lida', async () => {
      const canal = await criarCanal();

      await webhook(
        canal.id,
        mensagemDinasti(
          '3EB0E2E4',
          { conversation: 'Já te ligo' },
          { IsFromMe: true, Sender: '5565900000000@s.whatsapp.net' },
        ),
      ).expect(204);

      const mensagem = await mensagemGravada('3EB0E2E4');
      expect(mensagem).toMatchObject({ direcao: 'ENVIADA', autor: 'CELULAR' });
      const conversa = await prisma.conversaWhatsapp.findUniqueOrThrow({
        where: { id: mensagem.conversaId },
      });
      expect(conversa).toMatchObject({ status: 'FINALIZADA', naoLidas: 0 });
    });

    it('grupo: aceito pelo webhook e descartado', async () => {
      const canal = await criarCanal();

      await webhook(
        canal.id,
        mensagemDinasti(
          '3EB0E2E5',
          { conversation: 'Oi grupo' },
          { Chat: '120363@g.us', IsGroup: true },
        ),
      ).expect(204);

      expect(await prisma.eventoWhatsappRecebido.count()).toBe(0);
      expect(
        await prisma.outboxEvent.count({
          where: { type: 'configuracoes-gestao.evento-whatsapp.recebido' },
        }),
      ).toBe(0);
    });

    it('segredo errado: 404, nada guardado', async () => {
      const canal = await criarCanal();

      await webhook(
        canal.id,
        mensagemDinasti('3EB0E2E6', { conversation: 'Oi' }),
        'd'.repeat(64),
      ).expect(404);

      expect(await prisma.eventoWhatsappRecebido.count()).toBe(0);
    });
  });

  describe('enviar', () => {
    async function pendente(
      tipo: Provedor = 'DINASTI_API',
      status: 'CONECTADO' | 'DESCONECTADO' = 'CONECTADO',
    ) {
      const canal = await criarCanal(tipo, status);
      const contato = await prisma.contatoWhatsapp.create({ data: { telefone: CONTATO } });
      const conversa = await prisma.conversaWhatsapp.create({
        data: { canalId: canal.id, contatoId: contato.id, status: 'EM_ATENDIMENTO' },
      });
      const mensagem = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: conversa.id,
          direcao: 'ENVIADA',
          autor: 'ATENDENTE',
          status: 'PENDENTE',
          conteudo: 'Seu horário está confirmado',
          enviadaEm: new Date(),
        },
      });
      // Como o envio pela tela: o comando vai para a outbox e a fila.
      await prisma.outboxEvent.create({
        data: {
          id: randomUUID(),
          type: COMANDO_ENVIAR_MENSAGEM,
          envelope: {
            eventId: randomUUID(),
            type: COMANDO_ENVIAR_MENSAGEM,
            occurredAt: new Date().toISOString(),
            userId: 'system',
            payload: { mensagemId: mensagem.id },
            version: 1,
          },
        },
      });
      return { canal, mensagem };
    }

    const statusFinal = (id: string) =>
      esperarAte(async () => {
        const m = await prisma.mensagemWhatsapp.findUniqueOrThrow({ where: { id } });
        return m.status === 'PENDENTE' ? null : m;
      });

    it('DinastiAPI: envia o texto e marca como enviada, com o id do provedor', async () => {
      const { mensagem } = await pendente();

      const enviada = await statusFinal(mensagem.id);

      expect(enviada.status).toBe('ENVIADA');
      expect(enviada.idExterno).toMatch(/^3EB0[0-9A-F]{18}$/);
      expect(gw.envios).toEqual([
        {
          caminho: '/chat/send/text',
          cabecalhos: expect.objectContaining({ token: TOKEN }),
          corpo: { Phone: CONTATO, Body: 'Seu horário está confirmado', Id: enviada.idExterno },
        },
      ]);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'MensagemWhatsapp',
        entityId: mensagem.id,
        before: { status: 'PENDENTE' },
        after: { status: 'ENVIADA', idExterno: enviada.idExterno },
      });
    });

    it('Evolution Go: envia pelo /send/text com a apikey da instância', async () => {
      const { mensagem } = await pendente('EVOLUTION_GO');

      const enviada = await statusFinal(mensagem.id);

      expect(enviada.status).toBe('ENVIADA');
      expect(gw.envios[0]).toMatchObject({
        caminho: '/send/text',
        cabecalhos: expect.objectContaining({ apikey: TOKEN }),
        corpo: { number: CONTATO, text: 'Seu horário está confirmado' },
      });
    });

    it('número fora do WhatsApp com o 9º dígito: envia sem o 9 e grava no contato (#384)', async () => {
      gw.foraDoWhatsapp.add(CONTATO);
      const { mensagem } = await pendente();

      const enviada = await statusFinal(mensagem.id);

      expect(enviada.status).toBe('ENVIADA');
      expect(gw.envios.map((e) => e.corpo.Phone)).toEqual([CONTATO, CONTATO_SEM_NONO]);
      const contato = await prisma.contatoWhatsapp.findFirstOrThrow();
      expect(contato.telefone).toBe(CONTATO_SEM_NONO);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: contato.id,
        before: { nonoDigito: true },
        after: { nonoDigito: false },
      });
    });

    it('recusado nas duas formas: a mensagem fica com falha e o contato não muda', async () => {
      gw.foraDoWhatsapp.add(CONTATO).add(CONTATO_SEM_NONO);
      const { mensagem } = await pendente();

      expect((await statusFinal(mensagem.id)).status).toBe('FALHA');
      expect(gw.envios).toHaveLength(2);
      expect((await prisma.contatoWhatsapp.findFirstOrThrow()).telefone).toBe(CONTATO);
    });

    it('canal desconectado: a mensagem fica com falha, sem chamar o provedor', async () => {
      const { mensagem } = await pendente('DINASTI_API', 'DESCONECTADO');

      expect((await statusFinal(mensagem.id)).status).toBe('FALHA');
      expect(gw.envios).toHaveLength(0);
    });

    it('a confirmação de leitura do provedor atualiza o ✓✓', async () => {
      const { canal, mensagem } = await pendente();
      const enviada = await statusFinal(mensagem.id);

      await webhook(canal.id, {
        eventType: 'ReadReceipt',
        data: {
          type: 'ReadReceipt',
          state: 'Read',
          event: { MessageIDs: [enviada.idExterno], Chat: JID },
        },
      }).expect(204);

      await esperarAte(async () => {
        const m = await prisma.mensagemWhatsapp.findUniqueOrThrow({ where: { id: mensagem.id } });
        return m.status === 'LIDA';
      });
      const auditorias = await prisma.auditLog.findMany({
        where: { action: 'UPDATE', entity: 'MensagemWhatsapp', entityId: mensagem.id },
        orderBy: { occurredAt: 'asc' },
      });
      expect(auditorias.at(-1)).toMatchObject({
        before: { status: 'ENVIADA' },
        after: { status: 'LIDA' },
        userId: 'system',
      });
    });
  });
});
