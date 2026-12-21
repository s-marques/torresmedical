import type { INestApplication } from '@nestjs/common';
import { canaisParaIniciarConversaSchema, conversaWhatsappDetalheSchema } from '@torres/shared';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import type {
  CanalWhatsappStatus,
  ConversaWhatsappStatus,
} from '../../src/generated/prisma/client';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const CONVERSAS = '/api/comercial-atendimento/conversas-whatsapp';
const PERMISSOES = [
  'comercial-atendimento.whatsapp.ver',
  'comercial-atendimento.whatsapp.criar',
  'comercial-atendimento.whatsapp.editar',
] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('WhatsApp: iniciar conversa com contato finalizado (e2e, #404)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let recepcao: { id: string };
  let legado: { id: string };
  let contatoId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    recepcao = await criarCanal('Recepção', '5565900000001');
    legado = await criarCanal('Legado', '', 'DESCONECTADO');
    // Contato sem paciente: "Nova conversa" não atende este caso.
    ({ id: contatoId } = await prisma.contatoWhatsapp.create({
      data: { nome: null, telefone: '5565911110000' },
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);

  function criarCanal(nome: string, numero: string, status: CanalWhatsappStatus = 'CONECTADO') {
    return prisma.canalWhatsapp.create({ data: { nome, numero, status } });
  }

  function criarConversa(canalId: string, status: ConversaWhatsappStatus = 'FINALIZADA') {
    return prisma.conversaWhatsapp.create({ data: { canalId, contatoId, status } });
  }

  describe('GET /:id/canais-para-iniciar', () => {
    it('200: só canais conectados e com acesso, com a conversa aberta do contato', async () => {
      const gerencia = await criarCanal('Gerência', '5565900000002');
      const restrito = await criarCanal('Restrito', '5565900000003');
      const outro = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      await prisma.canalWhatsappUsuario.create({
        data: { canalId: restrito.id, usuarioId: outro.id },
      });
      const finalizada = await criarConversa(legado.id);
      const aberta = await criarConversa(gerencia.id, 'AGUARDANDO');

      const res = await http().get(`${CONVERSAS}/${finalizada.id}/canais-para-iniciar`).expect(200);

      expect(canaisParaIniciarConversaSchema.parse(res.body)).toEqual({
        canais: [
          {
            id: gerencia.id,
            nome: 'Gerência',
            numero: '5565900000002',
            conversaAberta: { id: aberta.id, status: 'AGUARDANDO' },
          },
          {
            id: recepcao.id,
            nome: 'Recepção',
            numero: '5565900000001',
            conversaAberta: null,
          },
        ],
      });
    });

    it('404 para conversa inexistente e 400 para id inválido', async () => {
      await http().get(`${CONVERSAS}/${INEXISTENTE}/canais-para-iniciar`).expect(404);
      await http().get(`${CONVERSAS}/abc/canais-para-iniciar`).expect(400);
    });
  });

  describe('POST /:id/reabrir', () => {
    it('200: volta para Em Atendimento com o usuário, audita e aceita mensagem', async () => {
      const conversa = await criarConversa(recepcao.id);

      const res = await http().post(`${CONVERSAS}/${conversa.id}/reabrir`).expect(200);

      expect(conversaWhatsappDetalheSchema.parse(res.body)).toMatchObject({
        id: conversa.id,
        status: 'EM_ATENDIMENTO',
        atendente: { id: usuario.id },
      });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: conversa.id,
        before: { status: 'FINALIZADA', atendenteId: null },
        after: { status: 'EM_ATENDIMENTO', atendente: { id: usuario.id } },
        userId: usuario.id,
      });
      expect(await prisma.conversaWhatsapp.count()).toBe(1);
      expect(await prisma.mensagemWhatsapp.count()).toBe(0);

      await http()
        .post(`${CONVERSAS}/${conversa.id}/mensagens`)
        .send({ conteudo: 'Olá' })
        .expect(201);
    });

    it('409 fora de Finalizada, com canal desconectado ou outra conversa aberta, sem auditar', async () => {
      const aberta = await criarConversa(recepcao.id, 'BOT');
      const finalizada = await criarConversa(recepcao.id);
      const doLegado = await criarConversa(legado.id);

      const casos = [
        [aberta.id, 'CONVERSA_NAO_FINALIZADA'],
        [finalizada.id, 'CONVERSA_CONTATO_EM_ANDAMENTO'],
        [doLegado.id, 'CANAL_WHATSAPP_DESCONECTADO'],
      ] as const;
      for (const [id, code] of casos) {
        const res = await http().post(`${CONVERSAS}/${id}/reabrir`).expect(409);
        expect(res.body.code).toBe(code);
      }
      await http().post(`${CONVERSAS}/${INEXISTENTE}/reabrir`).expect(404);
      await http().post(`${CONVERSAS}/abc/reabrir`).expect(400);
      await expectNoAudit(prisma, { entity: 'ConversaWhatsapp' });
    });
  });

  describe('POST /:id/iniciar-em-outro-canal', () => {
    it('201: abre no canal escolhido com o mesmo contato, audita CREATE e mantém a antiga', async () => {
      const antiga = await criarConversa(legado.id);

      const res = await http()
        .post(`${CONVERSAS}/${antiga.id}/iniciar-em-outro-canal`)
        .send({ canalId: recepcao.id })
        .expect(201);

      const nova = conversaWhatsappDetalheSchema.parse(res.body);
      expect(nova).toMatchObject({
        status: 'EM_ATENDIMENTO',
        contato: { id: contatoId, pacienteId: null },
        canal: { id: recepcao.id },
        atendente: { id: usuario.id },
      });
      expect(nova.id).not.toBe(antiga.id);
      expect(
        await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: antiga.id } }),
      ).toMatchObject({ status: 'FINALIZADA', canalId: legado.id, atendenteId: null });
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'ConversaWhatsapp',
        entityId: nova.id,
        before: null,
        after: { status: 'EM_ATENDIMENTO', canal: { id: recepcao.id } },
        userId: usuario.id,
      });

      const repetida = await http()
        .post(`${CONVERSAS}/${antiga.id}/iniciar-em-outro-canal`)
        .send({ canalId: recepcao.id })
        .expect(409);
      expect(repetida.body).toMatchObject({
        code: 'CONVERSA_CONTATO_EM_ANDAMENTO',
        message: 'Já existe uma conversa em andamento com este contato neste canal.',
      });
    });

    it('400 sem canal; 409 em canal desconectado ou sem acesso; 404 sem a conversa', async () => {
      const antiga = await criarConversa(legado.id);
      const url = `${CONVERSAS}/${antiga.id}/iniciar-em-outro-canal`;
      const restrito = await criarCanal('Restrito', '5565900000003');
      const outro = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      await prisma.canalWhatsappUsuario.create({
        data: { canalId: restrito.id, usuarioId: outro.id },
      });

      const vazio = await http().post(url).send({}).expect(400);
      expect(vazio.body.details).toEqual([
        expect.objectContaining({ field: 'canalId', message: 'Canal é obrigatório.' }),
      ]);
      for (const canalId of [legado.id, restrito.id, INEXISTENTE]) {
        const res = await http().post(url).send({ canalId }).expect(409);
        expect(res.body.code).toBe('CANAL_WHATSAPP_DESCONECTADO');
      }
      await http()
        .post(`${CONVERSAS}/${INEXISTENTE}/iniciar-em-outro-canal`)
        .send({ canalId: recepcao.id })
        .expect(404);
      await expectNoAudit(prisma, { entity: 'ConversaWhatsapp' });
    });
  });

  describe('acesso', () => {
    const ROTAS = [
      ['get', 'canais-para-iniciar'],
      ['post', 'reabrir'],
      ['post', 'iniciar-em-outro-canal'],
    ] as const;

    it.each(ROTAS)(
      '%s /:id/%s: 401 sem token e 403 sem a permissão criar',
      async (metodo, acao) => {
        const conversa = await criarConversa(recepcao.id);
        const url = `${CONVERSAS}/${conversa.id}/${acao}`;
        const semPermissao = await criarUsuarioTeste(app, {
          permissoes: PERMISSOES.filter((p) => !p.endsWith('.criar')),
        });

        await request(app.getHttpServer())[metodo](url).expect(401);
        const res = await comUsuario(app, semPermissao)[metodo](url).expect(403);

        expect(res.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
        await expectNoAudit(prisma, { entity: 'ConversaWhatsapp' });
      },
    );

    it.each(ROTAS)('%s /:id/%s: 404 na conversa de canal sem acesso', async (metodo, acao) => {
      const conversa = await criarConversa(recepcao.id);
      const outro = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      await prisma.canalWhatsappUsuario.create({
        data: { canalId: recepcao.id, usuarioId: outro.id },
      });

      await http()
        [metodo](`${CONVERSAS}/${conversa.id}/${acao}`)
        .send({ canalId: recepcao.id })
        .expect(404);
    });
  });
});
