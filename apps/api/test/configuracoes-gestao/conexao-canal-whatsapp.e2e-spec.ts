import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { conexaoCanalWhatsappSchema } from '@torres/shared';
import request from 'supertest';
import { SegredosService } from '../../src/common/crypto/segredos.service';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

const BASE = '/api/configuracoes-gestao/canais-whatsapp';
const ADMIN = 'token-admin-e2e';
const NUMERO = '5565999990000';
const QR = `data:image/png;base64,${'Q'.repeat(120)}`;
const PERMISSOES = [
  'configuracoes-gestao.agentes-ia.ver',
  'configuracoes-gestao.agentes-ia.editar',
] as const;

/** Estado do gateway falso (uma instância por vez basta aqui). */
interface Gateway {
  server: Server;
  url: string;
  criadas: Record<string, unknown>[];
  tokenInstancia: string | null;
  logado: string | null;
  excluidas: string[];
  logouts: number;
}

function lerCorpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let texto = '';
    req.on('data', (parte: Buffer) => (texto += parte.toString()));
    req.on('end', () => resolve(texto ? (JSON.parse(texto) as Record<string, unknown>) : {}));
  });
}

/** Responde como a DinastiAPI: admin com `Authorization`, instância com `token`. */
async function gatewayFalso(): Promise<Gateway> {
  const estado = {
    criadas: [] as Record<string, unknown>[],
    tokenInstancia: null as string | null,
    logado: null as string | null,
    excluidas: [] as string[],
    logouts: 0,
  };
  const server = createServer((req, res) => {
    void (async () => {
      const corpo = await lerCorpo(req);
      const json = (status: number, dados: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(dados));
      const admin = req.headers.authorization === ADMIN;
      const instancia = !!estado.tokenInstancia && req.headers.token === estado.tokenInstancia;

      if (req.method === 'POST' && req.url === '/admin/users' && admin) {
        estado.criadas.push(corpo);
        estado.tokenInstancia = String(corpo.token);
        return json(201, { code: 201, data: { id: 'inst-e2e' }, success: true });
      }
      if (req.method === 'DELETE' && req.url?.startsWith('/admin/users/') && admin) {
        estado.excluidas.push(req.url);
        return json(202, { success: true });
      }
      if (!instancia) return json(401, { error: 'unauthorized' });
      if (req.url === '/session/connect') return json(200, { data: { details: 'ok' } });
      if (req.url === '/session/qr') {
        return estado.logado ? json(500, { error: 'logged' }) : json(200, { data: { QRCode: QR } });
      }
      if (req.url === '/session/status') {
        return json(200, {
          data: {
            connected: true,
            loggedIn: !!estado.logado,
            jid: estado.logado ? `${estado.logado}:7@s.whatsapp.net` : '',
          },
        });
      }
      if (req.url === '/session/logout') {
        estado.logouts += 1;
        estado.logado = null;
        return json(200, { data: { details: 'Logged out' } });
      }
      return json(404, {});
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign(estado, { server, url });
}

describe('Conexão do canal WhatsApp / Agentes IA (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let gw: Gateway;
  const envOriginal = process.env.WHATSAPP_WEBHOOK_BASE_URL;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    gw = await gatewayFalso();
    process.env.WHATSAPP_WEBHOOK_BASE_URL = 'http://api-teste:3000';
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    await prisma.integracaoWhatsapp.create({
      data: {
        provedor: 'DINASTI_API',
        baseUrl: gw.url,
        token: app.get(SegredosService).cifrar(ADMIN),
      },
    });
  });

  afterEach(async () => {
    await new Promise((resolve) => gw.server.close(resolve));
  });

  afterAll(async () => {
    process.env.WHATSAPP_WEBHOOK_BASE_URL = envOriginal;
    await app.close();
  });

  const http = () => comUsuario(app, usuario);

  async function criarCanal(tipo: 'DINASTI_API' | 'EVOLUTION_GO' | 'CLOUD_API' = 'DINASTI_API') {
    return prisma.canalWhatsapp.create({ data: { nome: 'Recepção', numero: NUMERO, tipo } });
  }

  /** Segredo do webhook, tirado da URL que a API mandou ao gateway. */
  function segredoDoWebhook(): string {
    const url = String(gw.criadas[0]?.webhook);
    return url.slice(url.lastIndexOf('/') + 1);
  }

  async function auditorias(canalId: string) {
    return prisma.auditLog.findMany({
      where: { entity: 'CanalWhatsapp', entityId: canalId },
      orderBy: { occurredAt: 'asc' },
    });
  }

  describe('POST /:id/conectar', () => {
    it('cria a instância com webhook, devolve o QR Code e audita sem tokens', async () => {
      const canal = await criarCanal();

      const res = await http().post(`${BASE}/${canal.id}/conectar`).expect(200);

      expect(conexaoCanalWhatsappSchema.parse(res.body)).toEqual({
        status: 'AGUARDANDO_QR',
        qrCode: QR,
        numeroDiferente: false,
      });
      expect(gw.criadas).toEqual([
        expect.objectContaining({
          name: `torres-${canal.id}`,
          webhook: expect.stringMatching(
            new RegExp(`^http://api-teste:3000${BASE}/${canal.id}/webhook/[0-9a-f]{64}$`),
          ),
          events: 'Connected,LoggedOut,PairSuccess,QR,Message,ReadReceipt',
        }),
      ]);
      const gravado = await prisma.canalWhatsapp.findUniqueOrThrow({ where: { id: canal.id } });
      expect(gravado).toMatchObject({ status: 'AGUARDANDO_QR', instanciaId: 'inst-e2e' });
      expect(gravado.instanciaToken).not.toBe(gw.tokenInstancia);

      const logs = await auditorias(canal.id);
      expect(logs.map((l) => [l.action, l.userId, l.after])).toEqual([
        ['UPDATE', usuario.id, { instanciaId: 'inst-e2e' }],
        ['UPDATE', usuario.id, { status: 'AGUARDANDO_QR' }],
      ]);
      expect(JSON.stringify(logs)).not.toContain(String(gw.tokenInstancia));
      expect(JSON.stringify(logs)).not.toContain(segredoDoWebhook());
    });

    it('sem a integração do provedor: 422 com o código próprio', async () => {
      const canal = await criarCanal('EVOLUTION_GO');

      const res = await http().post(`${BASE}/${canal.id}/conectar`).expect(422);

      expect(res.body).toMatchObject({
        code: 'CANAL_WHATSAPP_SEM_INTEGRACAO',
        message: 'Configure a conexão do Evolution Go em Minha Empresa › Integrações.',
      });
    });

    it('Cloud API: 422; id inválido: 400; inexistente: 404', async () => {
      const cloud = await criarCanal('CLOUD_API');
      await http().post(`${BASE}/${cloud.id}/conectar`).expect(422);
      await http().post(`${BASE}/nao-e-uuid/conectar`).expect(400);
      await http().post(`${BASE}/00000000-0000-4000-8000-000000000999/conectar`).expect(404);
    });

    it('403 só com a permissão de ver', async () => {
      const canal = await criarCanal();
      const leitor = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.agentes-ia.ver'],
      });

      await comUsuario(app, leitor).post(`${BASE}/${canal.id}/conectar`).expect(403);
      await comUsuario(app, leitor).get(`${BASE}/${canal.id}/conexao`).expect(403);
      await comUsuario(app, leitor).post(`${BASE}/${canal.id}/desconectar`).expect(403);
    });
  });

  describe('GET /:id/conexao', () => {
    it('celular do número do canal leu: conectado', async () => {
      const canal = await criarCanal();
      await http().post(`${BASE}/${canal.id}/conectar`).expect(200);
      gw.logado = NUMERO;

      const res = await http().get(`${BASE}/${canal.id}/conexao`).expect(200);

      expect(res.body).toEqual({ status: 'CONECTADO', qrCode: null, numeroDiferente: false });
      expect(await prisma.canalWhatsapp.findUnique({ where: { id: canal.id } })).toMatchObject({
        status: 'CONECTADO',
      });
    });

    it('outro número leu: desvincula e avisa', async () => {
      const canal = await criarCanal();
      await http().post(`${BASE}/${canal.id}/conectar`).expect(200);
      gw.logado = '5511988887777';

      const res = await http().get(`${BASE}/${canal.id}/conexao`).expect(200);

      expect(res.body).toEqual({ status: 'DESCONECTADO', qrCode: null, numeroDiferente: true });
      expect(gw.logouts).toBe(1);
    });

    it('canal nunca conectado: status gravado, sem chamar o gateway', async () => {
      const canal = await criarCanal();

      const res = await http().get(`${BASE}/${canal.id}/conexao`).expect(200);

      expect(res.body).toEqual({ status: 'DESCONECTADO', qrCode: null, numeroDiferente: false });
      expect(gw.criadas).toHaveLength(0);
    });
  });

  it('POST /:id/desconectar: desvincula e audita', async () => {
    const canal = await criarCanal();
    await http().post(`${BASE}/${canal.id}/conectar`).expect(200);
    gw.logado = NUMERO;
    await http().get(`${BASE}/${canal.id}/conexao`).expect(200);

    const res = await http().post(`${BASE}/${canal.id}/desconectar`).expect(200);

    expect(res.body).toEqual({ status: 'DESCONECTADO', qrCode: null, numeroDiferente: false });
    expect(gw.logouts).toBe(1);
    const ultimo = (await auditorias(canal.id)).at(-1);
    expect(ultimo).toMatchObject({
      before: { status: 'CONECTADO' },
      after: { status: 'DESCONECTADO' },
    });
  });

  describe('POST /:id/webhook/:segredo (público)', () => {
    it('LoggedOut desconecta o canal, auditado como system', async () => {
      const canal = await criarCanal();
      await http().post(`${BASE}/${canal.id}/conectar`).expect(200);
      gw.logado = NUMERO;
      await http().get(`${BASE}/${canal.id}/conexao`).expect(200);

      await request(app.getHttpServer())
        .post(`${BASE}/${canal.id}/webhook/${segredoDoWebhook()}`)
        .send({ userID: 'inst-e2e', eventType: 'LoggedOut', data: { event: { Reason: 1 } } })
        .expect(204);

      expect(await prisma.canalWhatsapp.findUnique({ where: { id: canal.id } })).toMatchObject({
        status: 'DESCONECTADO',
      });
      expect((await auditorias(canal.id)).at(-1)).toMatchObject({ userId: 'system' });
    });

    it('Connected confere o número no gateway e conecta', async () => {
      const canal = await criarCanal();
      await http().post(`${BASE}/${canal.id}/conectar`).expect(200);
      gw.logado = NUMERO;

      await request(app.getHttpServer())
        .post(`${BASE}/${canal.id}/webhook/${segredoDoWebhook()}`)
        .send({ eventType: 'Connected', data: {} })
        .expect(204);

      expect(await prisma.canalWhatsapp.findUnique({ where: { id: canal.id } })).toMatchObject({
        status: 'CONECTADO',
      });
    });

    it('segredo errado: 404; segredo mal formado: 400', async () => {
      const canal = await criarCanal();
      await http().post(`${BASE}/${canal.id}/conectar`).expect(200);

      await request(app.getHttpServer())
        .post(`${BASE}/${canal.id}/webhook/${'0'.repeat(64)}`)
        .send({ eventType: 'LoggedOut' })
        .expect(404);
      await request(app.getHttpServer())
        .post(`${BASE}/${canal.id}/webhook/curto`)
        .send({ eventType: 'LoggedOut' })
        .expect(400);
    });
  });

  it('excluir o canal remove a instância no gateway', async () => {
    const excluidor = await criarUsuarioTeste(app, {
      permissoes: [...PERMISSOES, 'configuracoes-gestao.agentes-ia.excluir'],
    });
    const canal = await criarCanal();
    await http().post(`${BASE}/${canal.id}/conectar`).expect(200);

    await comUsuario(app, excluidor).delete(`${BASE}/${canal.id}`).expect(200);

    expect(gw.excluidas).toEqual(['/admin/users/inst-e2e/full']);
  });
});
