import type { INestApplication } from '@nestjs/common';
import {
  atendimentoHumanoConfigSchema,
  contadoresConversasWhatsappSchema,
  conversaWhatsappDetalheSchema,
  conversaWhatsappPageSchema,
} from '@torres/shared';
import request from 'supertest';
import type { ConversaWhatsappStatus } from '../../src/generated/prisma/client';
import { SYSTEM_USER_ID } from '../../src/common/audit/audit.constants';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { AtendimentoHumanoAgendador } from '../../src/modules/comercial-atendimento/whatsapp/atendimento-humano.agendador';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';

const CONFIG = '/api/comercial-atendimento/atendimento-humano/configuracao';
const CONVERSAS = '/api/comercial-atendimento/conversas-whatsapp';
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const PERMISSOES = [
  'comercial-atendimento.whatsapp.ver',
  'comercial-atendimento.whatsapp.criar',
  'comercial-atendimento.whatsapp.editar',
  'configuracoes-gestao.agentes-ia.ver',
  'configuracoes-gestao.agentes-ia.editar',
] as const;

const minutosAtras = (minutos: number) => new Date(Date.now() - minutos * 60_000);

/** Transferência da IA para a recepção (issue #176): devolver à IA, encerrar e alerta sem resposta. */
describe('Atendimento humano: transferência e alerta de sem resposta (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let canalId: string;
  let contador = 0;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    contador = 0;
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    canalId = (
      await prisma.canalWhatsapp.create({
        data: { nome: 'Recepção', numero: '5565900000000', status: 'CONECTADO' },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);

  async function novaConversa(
    status: ConversaWhatsappStatus,
    extra: { aguardandoHumanoDesde?: Date; alertaSemRespostaEm?: Date } = {},
  ) {
    contador += 1;
    const contato = await prisma.contatoWhatsapp.create({
      data: { nome: 'Contato Teste', telefone: `55659000000${contador}0` },
    });
    return prisma.conversaWhatsapp.create({
      data: {
        canalId,
        contatoId: contato.id,
        status,
        motivoTransferencia: extra.aguardandoHumanoDesde ? 'PEDIDO_DE_AGENDA' : undefined,
        observacaoBot: extra.aguardandoHumanoDesde ? 'Resumo da IA' : undefined,
        ...extra,
      },
    });
  }

  const rodarAgendador = () => app.get(AtendimentoHumanoAgendador).rodar(new Date());

  describe('GET e PUT /atendimento-humano/configuracao', () => {
    it('GET: sem nada salvo, o padrão de 15 minutos', async () => {
      const res = await http().get(CONFIG).expect(200);

      expect(atendimentoHumanoConfigSchema.parse(res.body)).toEqual({
        minutosSemResposta: 15,
        atualizadoEm: null,
      });
    });

    it('PUT: grava o limite e audita antes e depois', async () => {
      const res = await http().put(CONFIG).send({ minutosSemResposta: 30 }).expect(200);

      expect(atendimentoHumanoConfigSchema.parse(res.body).minutosSemResposta).toBe(30);
      expect((await http().get(CONFIG).expect(200)).body.minutosSemResposta).toBe(30);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConfiguracaoAtendimentoHumano',
        entityId: '1',
        before: { minutosSemResposta: 15 },
        after: { minutosSemResposta: 30 },
        userId: usuario.id,
      });
    });

    it.each([{ minutosSemResposta: 0 }, { minutosSemResposta: 1441 }, { minutosSemResposta: 1.5 }])(
      'PUT 400 para %j, sem gravar nem auditar',
      async (corpo) => {
        const res = await http().put(CONFIG).send(corpo).expect(400);

        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
        expect(await prisma.configuracaoAtendimentoHumano.count()).toBe(0);
        await expectNoAudit(prisma, { entity: 'ConfiguracaoAtendimentoHumano' });
      },
    );

    it('PUT 400 sem o campo ou com campo desconhecido', async () => {
      const semCampo = await http().put(CONFIG).send({}).expect(400);
      const comExtra = await http()
        .put(CONFIG)
        .send({ minutosSemResposta: 5, outro: 1 })
        .expect(400);
      expect(semCampo.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(comExtra.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('401 sem token e 403 sem a permissão, sem auditar', async () => {
      await request(app.getHttpServer()).get(CONFIG).expect(401);
      await request(app.getHttpServer()).put(CONFIG).send({}).expect(401);
      const sohVer = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.agentes-ia.ver'],
      });
      await comUsuario(app, sohVer).get(CONFIG).expect(200);
      const negada = await comUsuario(app, sohVer)
        .put(CONFIG)
        .send({ minutosSemResposta: 5 })
        .expect(403);
      expect(negada.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
      const semNada = await criarUsuarioTeste(app, { permissoes: [] });
      await comUsuario(app, semNada).get(CONFIG).expect(403);
      await expectNoAudit(prisma, { entity: 'ConfiguracaoAtendimentoHumano' });
    });
  });

  describe('POST /conversas-whatsapp/:id/devolver-ia', () => {
    it.each(['AGUARDANDO', 'EM_ATENDIMENTO'] as const)(
      '200: %s → Bot, sem atendente, com aviso no histórico, auditando UPDATE',
      async (status) => {
        const conversa = await novaConversa(status, {
          aguardandoHumanoDesde: minutosAtras(5),
          alertaSemRespostaEm: new Date(),
        });
        await prisma.conversaWhatsapp.update({
          where: { id: conversa.id },
          data: { atendenteId: usuario.id },
        });

        const res = await http().post(`${CONVERSAS}/${conversa.id}/devolver-ia`).expect(200);

        expect(conversaWhatsappDetalheSchema.parse(res.body)).toMatchObject({
          status: 'BOT',
          atendente: null,
          semResposta: false,
          transferenciaIa: null,
        });
        const gravada = await prisma.conversaWhatsapp.findUniqueOrThrow({
          where: { id: conversa.id },
        });
        expect(gravada).toMatchObject({
          aguardandoHumanoDesde: null,
          alertaSemRespostaEm: null,
        });
        expect(
          await prisma.mensagemWhatsapp.findFirst({
            where: { conversaId: conversa.id, autor: 'SISTEMA' },
          }),
        ).toMatchObject({ conteudo: 'Conversa devolvida ao assistente virtual.' });
        await expectAudit(prisma, {
          action: 'UPDATE',
          entity: 'ConversaWhatsapp',
          entityId: conversa.id,
          before: { status },
          after: { status: 'BOT' },
          userId: usuario.id,
        });
      },
    );

    it('409 no Bot ou Finalizada e 404, sem gravar aviso nem auditar', async () => {
      for (const status of ['BOT', 'FINALIZADA'] as const) {
        const conversa = await novaConversa(status);
        const res = await http().post(`${CONVERSAS}/${conversa.id}/devolver-ia`).expect(409);
        expect(res.body).toMatchObject({ code: 'CONVERSA_STATUS_INVALIDO' });
      }
      await http().post(`${CONVERSAS}/${INEXISTENTE}/devolver-ia`).expect(404);
      await http().post(`${CONVERSAS}/id-invalido/devolver-ia`).expect(400);
      expect(await prisma.mensagemWhatsapp.count()).toBe(0);
      await expectNoAudit(prisma, { entity: 'ConversaWhatsapp' });
    });
  });

  describe('POST /conversas-whatsapp/:id/encerrar', () => {
    it('200: a recepção encerra uma conversa Aguardando e a espera é zerada', async () => {
      const conversa = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(40),
        alertaSemRespostaEm: new Date(),
      });

      const res = await http().post(`${CONVERSAS}/${conversa.id}/encerrar`).expect(200);

      expect(res.body).toMatchObject({ status: 'FINALIZADA', semResposta: false });
      expect(
        await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } }),
      ).toMatchObject({ aguardandoHumanoDesde: null, alertaSemRespostaEm: null });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: conversa.id,
        before: { status: 'AGUARDANDO' },
        after: { status: 'FINALIZADA' },
        userId: usuario.id,
      });
    });
  });

  describe('contexto da transferência', () => {
    it('GET /:id traz resumo, motivo, intenção, dados coletados e desde quando aguarda', async () => {
      const desde = minutosAtras(3);
      const conversa = await novaConversa('AGUARDANDO', { aguardandoHumanoDesde: desde });
      const mensagem = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: conversa.id,
          direcao: 'RECEBIDA',
          autor: 'CLIENTE',
          conteudo: 'Quero marcar com a Dra. Fictícia',
          enviadaEm: new Date(),
        },
      });
      await prisma.decisaoIaWhatsapp.create({
        data: {
          conversaId: conversa.id,
          mensagemId: mensagem.id,
          intencao: 'AGENDAR',
          decisao: 'TRANSFERIU',
          motivoTransferencia: 'PEDIDO_DE_AGENDA',
          profissionalDesejado: 'Dra. Fictícia',
          servico: 'Consulta',
        },
      });

      const res = await http().get(`${CONVERSAS}/${conversa.id}`).expect(200);

      expect(conversaWhatsappDetalheSchema.parse(res.body)).toMatchObject({
        status: 'AGUARDANDO',
        observacaoBot: 'Resumo da IA',
        semResposta: false,
        transferenciaIa: {
          motivo: 'PEDIDO_DE_AGENDA',
          intencao: 'AGENDAR',
          profissionalDesejado: 'Dra. Fictícia',
          servico: 'Consulta',
          aguardandoDesde: desde.toISOString(),
        },
      });
      // O histórico completo continua disponível para o atendente.
      const historico = await http().get(`${CONVERSAS}/${conversa.id}/mensagens`).expect(200);
      expect(historico.body.data).toHaveLength(1);
    });

    it('assumir zera a espera, mas mantém o resumo e o motivo para o atendente', async () => {
      const conversa = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(20),
        alertaSemRespostaEm: new Date(),
      });

      const res = await http().post(`${CONVERSAS}/${conversa.id}/assumir`).expect(200);

      expect(res.body).toMatchObject({
        status: 'EM_ATENDIMENTO',
        semResposta: false,
        observacaoBot: 'Resumo da IA',
        transferenciaIa: { motivo: 'PEDIDO_DE_AGENDA', aguardandoDesde: null },
      });
      expect(
        await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } }),
      ).toMatchObject({ aguardandoHumanoDesde: null, alertaSemRespostaEm: null });
    });
  });

  describe('alerta de conversa sem resposta', () => {
    it('avisa só as Aguardando além do limite, uma vez, auditando como sistema', async () => {
      const atrasada = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(20),
      });
      const recente = await novaConversa('AGUARDANDO', { aguardandoHumanoDesde: minutosAtras(5) });
      const emAtendimento = await novaConversa('EM_ATENDIMENTO', {
        aguardandoHumanoDesde: minutosAtras(60),
      });
      const jaAvisada = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(90),
        alertaSemRespostaEm: minutosAtras(30),
      });

      expect(await rodarAgendador()).toBe(1);
      expect(await rodarAgendador()).toBe(0);

      const alertaDe = async (id: string) =>
        (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id } })).alertaSemRespostaEm;
      expect(await alertaDe(atrasada.id)).toBeInstanceOf(Date);
      expect(await alertaDe(recente.id)).toBeNull();
      expect(await alertaDe(emAtendimento.id)).toBeNull();
      expect(await alertaDe(jaAvisada.id)).toBeInstanceOf(Date);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: atrasada.id,
        before: { semResposta: false },
        after: { semResposta: true },
        userId: SYSTEM_USER_ID,
      });
      await expectNoAudit(prisma, { entity: 'ConversaWhatsapp', entityId: recente.id });
    });

    it('respeita o limite configurado', async () => {
      await http().put(CONFIG).send({ minutosSemResposta: 30 }).expect(200);
      const conversa = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(20),
      });

      expect(await rodarAgendador()).toBe(0);
      await http().put(CONFIG).send({ minutosSemResposta: 10 }).expect(200);
      expect(await rodarAgendador()).toBe(1);
      expect(
        (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } }))
          .alertaSemRespostaEm,
      ).toBeInstanceOf(Date);
    });

    it('a lista, o filtro semResposta e os contadores mostram o alerta', async () => {
      const atrasada = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(20),
      });
      await novaConversa('AGUARDANDO', { aguardandoHumanoDesde: minutosAtras(2) });
      await rodarAgendador();

      const lista = await http().get(CONVERSAS).expect(200);
      const itens = conversaWhatsappPageSchema.parse(lista.body).data;
      expect(itens.find((c) => c.id === atrasada.id)?.semResposta).toBe(true);
      expect(itens.filter((c) => c.semResposta)).toHaveLength(1);

      const filtradas = await http().get(CONVERSAS).query({ semResposta: 'true' }).expect(200);
      expect(filtradas.body.data.map((c: { id: string }) => c.id)).toEqual([atrasada.id]);
      await http().get(CONVERSAS).query({ semResposta: 'false' }).expect(400);

      const contadores = await http().get(`${CONVERSAS}/contadores`).expect(200);
      expect(contadoresConversasWhatsappSchema.parse(contadores.body)).toMatchObject({
        AGUARDANDO: 2,
        semResposta: 1,
      });
    });

    it('depois de assumir, devolver ou encerrar, o alerta some e uma nova espera volta a contar', async () => {
      const conversa = await novaConversa('AGUARDANDO', {
        aguardandoHumanoDesde: minutosAtras(20),
      });
      await rodarAgendador();
      expect((await http().get(`${CONVERSAS}/${conversa.id}`).expect(200)).body.semResposta).toBe(
        true,
      );

      await http().post(`${CONVERSAS}/${conversa.id}/devolver-ia`).expect(200);
      expect((await http().get(`${CONVERSAS}/contadores`).expect(200)).body.semResposta).toBe(0);

      // A IA transfere de novo: a espera recomeça, sem o alerta anterior.
      await prisma.conversaWhatsapp.update({
        where: { id: conversa.id },
        data: { status: 'AGUARDANDO', aguardandoHumanoDesde: minutosAtras(1) },
      });
      expect(await rodarAgendador()).toBe(0);
      expect((await http().get(`${CONVERSAS}/${conversa.id}`).expect(200)).body.semResposta).toBe(
        false,
      );
    });
  });

  describe('GET e PUT /atendimento-humano/leads (#407)', () => {
    const LEADS = '/api/comercial-atendimento/atendimento-humano/leads';

    it('grava, devolve com os usuários ativos e audita; vazio remove', async () => {
      expect((await http().get(LEADS).expect(200)).body.responsavelId).toBeNull();

      const res = await http().put(LEADS).send({ responsavelId: usuario.id }).expect(200);
      expect(res.body.responsavelId).toBe(usuario.id);
      expect(res.body.responsaveis.map((r: { id: string }) => r.id)).toContain(usuario.id);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConfiguracaoAtendimentoHumano',
        entityId: '1',
        before: { responsavelLeadsId: null },
        after: { responsavelLeadsId: usuario.id },
        userId: usuario.id,
      });

      const limpo = await http().put(LEADS).send({ responsavelId: '' }).expect(200);
      expect(limpo.body.responsavelId).toBeNull();
    });

    it('400 inválido, 404 usuário inexistente e 403 sem permissão, sem auditar', async () => {
      await http().put(LEADS).send({ responsavelId: 'x' }).expect(400);
      await http().put(LEADS).send({ responsavelId: INEXISTENTE }).expect(404);
      const sem = comUsuario(app, await criarUsuarioTeste(app, { permissoes: [] }));
      await sem.get(LEADS).expect(403);
      await sem.put(LEADS).send({ responsavelId: '' }).expect(403);
      await expectNoAudit(prisma, { entity: 'ConfiguracaoAtendimentoHumano' });
    });
  });
});
