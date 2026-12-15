import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { integracoesWhatsappSchema, testeConexaoWhatsappSchema } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/configuracoes-gestao/integracoes-whatsapp';
const PERMISSAO = 'configuracoes-gestao.integracoes-whatsapp.gerir';
const ENTITY = 'IntegracaoWhatsapp';
const TOKEN = 'token-admin-e2e-9876';

/** Gateway falso: responde como a DinastiAPI (`/health` e `/admin/instances/status`). */
function gatewayFalso(): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200).end('{"status":"healthy"}');
    } else if (req.url === '/admin/instances/status') {
      res.writeHead(req.headers.authorization === TOKEN ? 200 : 401).end('{}');
    } else {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('Integrações WhatsApp / Minha Empresa (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let gateway: Server;
  let urlGateway: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
    gateway = await gatewayFalso();
    urlGateway = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: [PERMISSAO] });
  });

  afterAll(async () => {
    await app.close();
    await new Promise((resolve) => gateway.close(resolve));
  });

  const http = () => comUsuario(app, usuario);

  async function configurar(token = TOKEN) {
    return http()
      .put(`${BASE}/DINASTI_API`)
      .send({ baseUrl: `${urlGateway}/`, token })
      .expect(200);
  }

  describe('GET', () => {
    it('lista os dois provedores, sem configuração', async () => {
      const res = await http().get(BASE).expect(200);

      expect(integracoesWhatsappSchema.parse(res.body)).toEqual([
        expect.objectContaining({ provedor: 'DINASTI_API', configurado: false }),
        expect.objectContaining({ provedor: 'EVOLUTION_GO', configurado: false }),
      ]);
    });

    it('403 sem a permissão (nem a de Minha Empresa basta)', async () => {
      const outro = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.minha-empresa.ver'],
      });
      await comUsuario(app, outro).get(BASE).expect(403);
    });
  });

  describe('PUT /:provedor', () => {
    it('200: cria sem a barra final, cifra o token, não o devolve e audita CREATE sem token', async () => {
      const res = await configurar();

      expect(res.body).toMatchObject({
        provedor: 'DINASTI_API',
        configurado: true,
        baseUrl: urlGateway,
        tokenDefinido: true,
        tokenFinal: '9876',
      });
      expect(JSON.stringify(res.body)).not.toContain(TOKEN);
      const gravado = await prisma.integracaoWhatsapp.findUniqueOrThrow({
        where: { provedor: 'DINASTI_API' },
      });
      expect(gravado.token).not.toContain(TOKEN);

      const audit = await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY,
        entityId: gravado.id,
        before: null,
        after: { id: gravado.id, provedor: 'DINASTI_API', baseUrl: urlGateway },
        userId: usuario.id,
      });
      expect(audit.after).not.toHaveProperty('token');
    });

    it('token em branco mantém o atual e audita UPDATE', async () => {
      await configurar();
      const antes = await prisma.integracaoWhatsapp.findUniqueOrThrow({
        where: { provedor: 'DINASTI_API' },
      });

      await http()
        .put(`${BASE}/DINASTI_API`)
        .send({ baseUrl: 'http://dinastiapi:8080', token: '' })
        .expect(200);

      const depois = await prisma.integracaoWhatsapp.findUniqueOrThrow({
        where: { provedor: 'DINASTI_API' },
      });
      expect(depois).toMatchObject({ baseUrl: 'http://dinastiapi:8080', token: antes.token });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: antes.id,
        before: { baseUrl: urlGateway },
        after: { baseUrl: 'http://dinastiapi:8080' },
      });
    });

    it('400: URL inválida, protocolo não http(s), provedor inválido e token ausente na criação', async () => {
      const url = await http()
        .put(`${BASE}/DINASTI_API`)
        .send({ baseUrl: 'sem url', token: TOKEN })
        .expect(400);
      expect(url.body.details).toEqual([expect.objectContaining({ field: 'baseUrl' })]);
      await http()
        .put(`${BASE}/DINASTI_API`)
        .send({ baseUrl: 'ftp://servidor', token: TOKEN })
        .expect(400);
      await http().put(`${BASE}/CLOUD_API`).send({ baseUrl: urlGateway, token: TOKEN }).expect(400);
      const semToken = await http()
        .put(`${BASE}/EVOLUTION_GO`)
        .send({ baseUrl: urlGateway })
        .expect(400);
      expect(semToken.body).toMatchObject({ code: 'INTEGRACAO_WHATSAPP_TOKEN_OBRIGATORIO' });
      await expectNoAudit(prisma, { entity: ENTITY });
    });

    it('403 sem permissão', async () => {
      const outro = await criarUsuarioTeste(app, { permissoes: [] });
      await comUsuario(app, outro)
        .put(`${BASE}/DINASTI_API`)
        .send({ baseUrl: urlGateway, token: TOKEN })
        .expect(403);
      await expectNoAudit(prisma, { entity: ENTITY });
    });
  });

  describe('DELETE /:provedor', () => {
    it('200: remove e audita DELETE; 404 sem configuração', async () => {
      await configurar();
      const atual = await prisma.integracaoWhatsapp.findUniqueOrThrow({
        where: { provedor: 'DINASTI_API' },
      });

      const res = await http().delete(`${BASE}/DINASTI_API`).expect(200);

      expect(res.body).toMatchObject({ provedor: 'DINASTI_API', configurado: false });
      expect(await prisma.integracaoWhatsapp.count()).toBe(0);
      await expectAudit(prisma, {
        action: 'DELETE',
        entity: ENTITY,
        entityId: atual.id,
        before: { baseUrl: urlGateway },
        after: null,
      });
      await http().delete(`${BASE}/DINASTI_API`).expect(404);
    });
  });

  describe('POST /:provedor/testar', () => {
    it('OK com o token certo e NAO_AUTORIZADO com outro token', async () => {
      await configurar();
      const ok = await http().post(`${BASE}/DINASTI_API/testar`).expect(200);
      expect(testeConexaoWhatsappSchema.parse(ok.body)).toEqual({
        ok: true,
        resultado: 'OK',
        httpStatus: 200,
      });

      await configurar('outro-token-qualquer');
      const negado = await http().post(`${BASE}/DINASTI_API/testar`).expect(200);
      expect(negado.body).toEqual({ ok: false, resultado: 'NAO_AUTORIZADO', httpStatus: 401 });
    });

    it('SEM_RESPOSTA quando o servidor não responde; 404 sem configuração', async () => {
      await http()
        .put(`${BASE}/DINASTI_API`)
        .send({ baseUrl: 'http://127.0.0.1:1', token: TOKEN })
        .expect(200);

      const res = await http().post(`${BASE}/DINASTI_API/testar`).expect(200);
      expect(res.body).toEqual({ ok: false, resultado: 'SEM_RESPOSTA', httpStatus: null });

      await http().post(`${BASE}/EVOLUTION_GO/testar`).expect(404);
    });

    it('403 sem permissão', async () => {
      const outro = await criarUsuarioTeste(app, { permissoes: [] });
      await comUsuario(app, outro).post(`${BASE}/DINASTI_API/testar`).expect(403);
    });
  });
});
