import { TransactionHost } from '@nestjs-cls/transactional';
import type { INestApplication } from '@nestjs/common';
import {
  AVISO_ATENDIMENTO_AUTOMATIZADO,
  iaMonitoramentoSchema,
  optOutContatoSchema,
} from '@torres/shared';
import { ClsService } from 'nestjs-cls';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import type { PrismaAdapter } from '../../src/common/prisma/prisma-transaction';
import { PrimeiroAtendimentoIaService } from '../../src/modules/comercial-atendimento/whatsapp/ia/primeiro-atendimento-ia.service';
import { MensagensSaidaWhatsappService } from '../../src/modules/comercial-atendimento/whatsapp/mensagens-saida-whatsapp.service';
import { PROVEDOR_IA } from '../../src/modules/painel/assistente/provedor-ia';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/comercial-atendimento/ia-monitoramento';
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const PERMISSOES = [
  'configuracoes-gestao.agentes-ia.ver',
  'configuracoes-gestao.agentes-ia.editar',
] as const;

const segundosAtras = (segundos: number) => new Date(Date.now() - segundos * 1000);

/** Painel de monitoramento da IA e controles de LGPD (issue #177). */
describe('IA: monitoramento e LGPD (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: UsuarioTeste;
  let profissionalId: string;
  let canalA: string;
  let canalB: string;
  let contador = 0;
  const responder = jest.fn();

  beforeAll(async () => {
    app = await createE2eApp({}, (builder) =>
      builder.overrideProvider(PROVEDOR_IA).useValue({ responder }),
    );
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    responder.mockReset();
    contador = 0;
    admin = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Profissional Teste' } }))
      .id;
    canalA = (
      await prisma.canalWhatsapp.create({
        data: { nome: 'Número A', numero: '5565900000001', status: 'CONECTADO', profissionalId },
      })
    ).id;
    canalB = (
      await prisma.canalWhatsapp.create({
        data: { nome: 'Número B', numero: '5565900000002', status: 'CONECTADO' },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, admin);

  const noContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    app
      .get(ClsService)
      .run(() => app.get<TransactionHost<PrismaAdapter>>(TransactionHost).withTransaction(fn));

  async function novoContato(extra: { pacienteId?: string; avisoIaEm?: Date } = {}) {
    contador += 1;
    return prisma.contatoWhatsapp.create({
      data: { nome: 'Contato Teste', telefone: `55659111100${contador}`, ...extra },
    });
  }

  /** Conversa com uma mensagem recebida há `recebidaHa` s; resposta opcional `respostaEm` s depois. */
  async function conversa(
    canalId: string,
    recebidaHa: number,
    extra: {
      respostaEm?: { depoisDe: number; autor: 'ASSISTENTE_VIRTUAL' | 'ATENDENTE' };
      decisao?: {
        decisao: 'RESPONDEU' | 'TRANSFERIU' | 'AGENDOU';
        motivoTransferencia?: 'PEDIDO_DE_AGENDA' | 'SEM_RESPOSTA_NA_BASE';
        negocioId?: string;
      };
      alertaSemRespostaEm?: Date;
      avisoIaEm?: Date;
    } = {},
  ) {
    const contato = await novoContato({ avisoIaEm: extra.avisoIaEm });
    const criada = await prisma.conversaWhatsapp.create({
      data: {
        canalId,
        contatoId: contato.id,
        status: 'AGUARDANDO',
        alertaSemRespostaEm: extra.alertaSemRespostaEm,
      },
    });
    const recebida = await prisma.mensagemWhatsapp.create({
      data: {
        conversaId: criada.id,
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        conteudo: 'Mensagem fictícia',
        enviadaEm: segundosAtras(recebidaHa),
      },
    });
    if (extra.respostaEm) {
      await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: criada.id,
          direcao: 'ENVIADA',
          autor: extra.respostaEm.autor,
          conteudo: 'Resposta fictícia',
          enviadaEm: segundosAtras(recebidaHa - extra.respostaEm.depoisDe),
        },
      });
    }
    if (extra.decisao) {
      await prisma.decisaoIaWhatsapp.create({
        data: {
          conversaId: criada.id,
          mensagemId: recebida.id,
          intencao: 'OUTRO',
          createdAt: segundosAtras(recebidaHa - 1),
          ...extra.decisao,
        },
      });
    }
    return { conversa: criada, contato };
  }

  async function popular() {
    // Número A: resolvida pela IA (30 s), transferida e respondida pela recepção (600 s, com alerta),
    // agendada pela IA com lead (90 s). Número B: transferida e sem resposta.
    await conversa(canalA, 3000, {
      respostaEm: { depoisDe: 30, autor: 'ASSISTENTE_VIRTUAL' },
      decisao: { decisao: 'RESPONDEU' },
      avisoIaEm: segundosAtras(2990),
    });
    await conversa(canalA, 2000, {
      respostaEm: { depoisDe: 600, autor: 'ATENDENTE' },
      decisao: { decisao: 'TRANSFERIU', motivoTransferencia: 'PEDIDO_DE_AGENDA' },
      alertaSemRespostaEm: segundosAtras(1000),
    });
    await conversa(canalA, 1000, {
      respostaEm: { depoisDe: 90, autor: 'ASSISTENTE_VIRTUAL' },
      decisao: { decisao: 'AGENDOU', negocioId: '00000000-0000-4000-8000-0000000000aa' },
    });
    await conversa(canalB, 500, {
      decisao: { decisao: 'TRANSFERIU', motivoTransferencia: 'SEM_RESPOSTA_NA_BASE' },
    });
    // Fora do período padrão (30 dias): não entra em nada.
    const antiga = await conversa(canalA, 40 * 86_400, {
      decisao: { decisao: 'TRANSFERIU', motivoTransferencia: 'PEDIDO_DE_AGENDA' },
    });
    expect(antiga.conversa.id).toBeDefined();
  }

  describe('GET /ia-monitoramento', () => {
    it('conta conversas, resolvidas, transferências por motivo, agendamentos, leads, tempo e sem resposta', async () => {
      await popular();

      const res = await http().get(BASE).expect(200);
      const dados = iaMonitoramentoSchema.parse(res.body);

      expect(dados.conversas).toBe(4);
      expect(dados.resolvidasPelaIa).toBe(2);
      expect(dados.transferidas).toBe(2);
      expect(dados.transferidasPorMotivo).toEqual(
        expect.arrayContaining([
          { motivo: 'PEDIDO_DE_AGENDA', total: 1 },
          { motivo: 'SEM_RESPOSTA_NA_BASE', total: 1 },
        ]),
      );
      expect(dados.agendamentos).toBe(1);
      expect(dados.conversoesLead).toBe(1);
      // (30 + 600 + 90) / 3 conversas respondidas; a do número B não entra.
      expect(dados.tempoPrimeiraRespostaSegundos).toBe(240);
      expect(dados.semResposta).toBe(1);
      expect(dados.lgpd.avisosEnviados).toBe(1);
    });

    it('filtra por número e por profissional', async () => {
      await popular();

      const porNumero = iaMonitoramentoSchema.parse(
        (await http().get(BASE).query({ canalId: canalB }).expect(200)).body,
      );
      expect(porNumero).toMatchObject({ conversas: 1, transferidas: 1, agendamentos: 0 });
      expect(porNumero.tempoPrimeiraRespostaSegundos).toBeNull();

      const porProfissional = iaMonitoramentoSchema.parse(
        (await http().get(BASE).query({ profissionalId }).expect(200)).body,
      );
      expect(porProfissional.conversas).toBe(3);
      expect(porProfissional.resolvidasPelaIa).toBe(2);
    });

    it('respeita o período informado', async () => {
      await popular();
      const hoje = new Date();
      // A API lê De/Até no dia da clínica: o dia em UTC erra entre 21h e 24h em São Paulo. O
      // período começa ontem porque, logo depois da meia-noite, as mensagens de até 50 min atrás
      // ainda são do dia anterior.
      const dia = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
      const ontem = new Date(hoje.getTime() - 86_400_000);
      const amanha = new Date(hoje.getTime() + 86_400_000);

      const passado = iaMonitoramentoSchema.parse(
        (await http().get(BASE).query({ de: '2020-01-01', ate: '2020-01-31' }).expect(200)).body,
      );
      expect(passado).toMatchObject({ conversas: 0, transferidas: 0, semResposta: 0 });
      expect(passado.tempoPrimeiraRespostaSegundos).toBeNull();

      const atual = iaMonitoramentoSchema.parse(
        (
          await http()
            .get(BASE)
            .query({ de: dia(ontem), ate: dia(amanha) })
            .expect(200)
        ).body,
      );
      expect(atual.conversas).toBeGreaterThan(0);
      expect(atual.conversas).toBeLessThanOrEqual(4);
    });

    it('400 para período invertido e filtros inválidos', async () => {
      const invertido = await http()
        .get(BASE)
        .query({ de: '2026-12-10', ate: '2026-12-01' })
        .expect(400);
      expect(invertido.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      await http().get(BASE).query({ canalId: 'nao-uuid' }).expect(400);
    });

    it('401 sem token e 403 sem permissão', async () => {
      await request(app.getHttpServer()).get(BASE).expect(401);
      const semPermissao = await criarUsuarioTeste(app, {
        permissoes: ['comercial-atendimento.whatsapp.ver'],
      });
      const res = await comUsuario(app, semPermissao).get(BASE).expect(403);
      expect(res.body).toMatchObject({ message: 'Sem permissão' });
    });

    it('perfil restrito vê só o número do seu profissional; outro profissional é 403', async () => {
      await popular();
      const restrito = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.agentes-ia.ver'],
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [profissionalId],
      });
      const semVinculo = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.agentes-ia.ver'],
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
      });

      const meu = iaMonitoramentoSchema.parse(
        (await comUsuario(app, restrito).get(BASE).expect(200)).body,
      );
      expect(meu.conversas).toBe(3);
      const vazio = iaMonitoramentoSchema.parse(
        (await comUsuario(app, semVinculo).get(BASE).expect(200)).body,
      );
      expect(vazio).toMatchObject({ conversas: 0, transferidas: 0, semResposta: 0 });
      await comUsuario(app, restrito).get(BASE).query({ profissionalId: INEXISTENTE }).expect(403);
    });
  });

  describe('POST /ia-monitoramento/contatos/:id/opt-out', () => {
    it('registra o opt-out, revoga o consentimento do paciente, audita e aparece nos números', async () => {
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Teste' } });
      const contato = await novoContato({ pacienteId: paciente.id });

      const res = await http()
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: true })
        .expect(201);

      expect(optOutContatoSchema.parse(res.body).optOutEm).not.toBeNull();
      expect(
        (await prisma.contatoWhatsapp.findUniqueOrThrow({ where: { id: contato.id } })).optOutEm,
      ).not.toBeNull();
      const depois = await prisma.paciente.findUniqueOrThrow({ where: { id: paciente.id } });
      expect(depois).toMatchObject({ aceitaComunicacao: false, aceitaCampanhasWhatsapp: false });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: contato.id,
        before: { optOut: false },
        after: { optOut: true, origem: 'RECEPCAO' },
        userId: admin.id,
      });
      // O contato precisa ter conversa para entrar nos números por número.
      await prisma.conversaWhatsapp.create({
        data: { canalId: canalA, contatoId: contato.id, status: 'FINALIZADA' },
      });
      const painel = iaMonitoramentoSchema.parse((await http().get(BASE).expect(200)).body);
      expect(painel.lgpd).toMatchObject({ optOuts: 1, contatosEmOptOut: 1 });

      const mensagens = app.get(MensagensSaidaWhatsappService);
      expect(await noContexto(() => mensagens.contatoEmOptOut(contato.telefone))).toBe(true);
    });

    it('ativo=false desfaz o opt-out e devolve a comunicação do paciente', async () => {
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Teste' } });
      const contato = await novoContato({ pacienteId: paciente.id });
      await http().post(`${BASE}/contatos/${contato.id}/opt-out`).send({ ativo: true }).expect(201);

      const res = await http()
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: false })
        .expect(201);

      expect(optOutContatoSchema.parse(res.body).optOutEm).toBeNull();
      const depois = await prisma.paciente.findUniqueOrThrow({ where: { id: paciente.id } });
      expect(depois).toMatchObject({ aceitaComunicacao: true, aceitaCampanhasWhatsapp: false });
      const trilha = await prisma.auditLog.findMany({
        where: { entity: 'ContatoWhatsapp', entityId: contato.id },
        orderBy: { occurredAt: 'asc' },
      });
      expect(trilha.map((x) => x.after)).toEqual([
        { optOut: true, origem: 'RECEPCAO' },
        { optOut: false, origem: 'RECEPCAO' },
      ]);
      expect(trilha.every((x) => x.userId === admin.id)).toBe(true);
    });

    it('400 sem o campo ou com campo extra; 404 para contato inexistente; sem auditar', async () => {
      const contato = await novoContato();
      await http().post(`${BASE}/contatos/${contato.id}/opt-out`).send({}).expect(400);
      await http()
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: true, outro: 1 })
        .expect(400);
      await http()
        .post(`${BASE}/contatos/${INEXISTENTE}/opt-out`)
        .send({ ativo: true })
        .expect(404);
      await http().post(`${BASE}/contatos/nao-uuid/opt-out`).send({ ativo: true }).expect(404);
      await expectNoAudit(prisma, { entity: 'ContatoWhatsapp' });
    });

    it('401 sem token; 403 só com "ver" e para perfil restrito', async () => {
      const contato = await novoContato();
      await request(app.getHttpServer())
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: true })
        .expect(401);
      const sohVer = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.agentes-ia.ver'],
      });
      await comUsuario(app, sohVer)
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: true })
        .expect(403);
      const restrito = await criarUsuarioTeste(app, {
        permissoes: PERMISSOES,
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [profissionalId],
      });
      await comUsuario(app, restrito)
        .post(`${BASE}/contatos/${contato.id}/opt-out`)
        .send({ ativo: true })
        .expect(403);
      await expectNoAudit(prisma, { entity: 'ContatoWhatsapp' });
    });
  });

  describe('IA no WhatsApp: aviso, consentimento e opt-out', () => {
    async function cenarioIa(texto: string, status: 'BOT' | 'EM_ATENDIMENTO' = 'BOT') {
      await prisma.agenteInstrucao.create({
        data: {
          nome: 'Script de teste',
          modelo: 'modelo-teste',
          temperatura: 0.2,
          maxTokens: 400,
          systemPrompt: 'Atenda com cordialidade.',
          status: 'PUBLICADO',
          ativo: true,
        },
      });
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Teste' } });
      const contato = await novoContato({ pacienteId: paciente.id });
      const criada = await prisma.conversaWhatsapp.create({
        data: { canalId: canalA, contatoId: contato.id, status },
      });
      const mensagem = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: criada.id,
          direcao: 'RECEBIDA',
          autor: 'CLIENTE',
          conteudo: texto,
          enviadaEm: new Date(),
        },
      });
      return { paciente, contato, conversa: criada, mensagem };
    }

    const processar = (conversaId: string, mensagemId: string) =>
      noContexto(() => app.get(PrimeiroAtendimentoIaService).processar({ conversaId, mensagemId }));

    it('"PARAR" registra o opt-out, confirma, encerra a conversa e bloqueia envios automáticos', async () => {
      const { paciente, contato, conversa: c, mensagem } = await cenarioIa('PARAR');

      expect(await processar(c.id, mensagem.id)).toBe('OPT_OUT');

      expect(responder).not.toHaveBeenCalled();
      expect(
        (await prisma.contatoWhatsapp.findUniqueOrThrow({ where: { id: contato.id } })).optOutEm,
      ).not.toBeNull();
      expect(
        (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: c.id } })).status,
      ).toBe('FINALIZADA');
      const saida = await prisma.mensagemWhatsapp.findMany({
        where: { conversaId: c.id, direcao: 'ENVIADA' },
      });
      expect(saida).toHaveLength(1);
      expect(saida[0]!.conteudo).toContain('não receberá mais mensagens');
      const depois = await prisma.paciente.findUniqueOrThrow({ where: { id: paciente.id } });
      expect(depois).toMatchObject({ aceitaComunicacao: false, aceitaCampanhasWhatsapp: false });
      const consentimentos = await prisma.consentimentoPaciente.findMany({
        where: { pacienteId: paciente.id },
      });
      expect(consentimentos.map((x) => [x.tipo, x.aceito, x.canal]).sort()).toEqual([
        ['CAMPANHAS', false, 'WHATSAPP'],
        ['COMUNICACAO', false, 'WHATSAPP'],
      ]);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: contato.id,
        before: { optOut: false },
        after: { optOut: true, origem: 'WHATSAPP' },
      });
      expect(
        await noContexto(() =>
          app.get(MensagensSaidaWhatsappService).contatoEmOptOut(contato.telefone),
        ),
      ).toBe(true);
    });

    it('depois do opt-out, nova mensagem do contato não é respondida pela IA', async () => {
      const { contato, conversa: c, mensagem } = await cenarioIa('PARAR');
      await processar(c.id, mensagem.id);
      await prisma.conversaWhatsapp.update({ where: { id: c.id }, data: { status: 'BOT' } });
      const nova = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: c.id,
          direcao: 'RECEBIDA',
          autor: 'CLIENTE',
          conteudo: 'Quanto custa a consulta?',
          enviadaEm: new Date(Date.now() + 1000),
        },
      });

      expect(await processar(c.id, nova.id)).toBe('TRANSFERIU');

      expect(responder).not.toHaveBeenCalled();
      expect(
        await prisma.mensagemWhatsapp.count({
          where: { conversaId: c.id, direcao: 'ENVIADA', autor: 'ASSISTENTE_VIRTUAL' },
        }),
      ).toBe(1);
      const decisao = await prisma.decisaoIaWhatsapp.findUniqueOrThrow({
        where: { mensagemId: nova.id },
      });
      expect(decisao.motivoTransferencia).toBe('CONTATO_OPT_OUT');
      expect(contato.id).toBeDefined();
    });

    it('"VOLTAR" reativa a comunicação (campanhas continuam revogadas)', async () => {
      const { paciente, contato, conversa: c, mensagem } = await cenarioIa('PARAR');
      await processar(c.id, mensagem.id);
      const voltar = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: c.id,
          direcao: 'RECEBIDA',
          autor: 'CLIENTE',
          conteudo: 'voltar',
          enviadaEm: new Date(Date.now() + 1000),
        },
      });

      expect(await processar(c.id, voltar.id)).toBe('RESPONDEU');

      expect(
        (await prisma.contatoWhatsapp.findUniqueOrThrow({ where: { id: contato.id } })).optOutEm,
      ).toBeNull();
      expect(await prisma.paciente.findUniqueOrThrow({ where: { id: paciente.id } })).toMatchObject(
        {
          aceitaComunicacao: true,
          aceitaCampanhasWhatsapp: false,
        },
      );
    });

    it('a primeira resposta leva o aviso de atendimento automatizado; a segunda não', async () => {
      const { contato, conversa: c, mensagem } = await cenarioIa('Qual o endereço?');
      responder.mockResolvedValue(
        JSON.stringify({
          intencao: 'LOCALIZACAO',
          resposta: 'Ficamos na Rua Fictícia, 100.',
          sabeResponder: true,
        }),
      );

      expect(await processar(c.id, mensagem.id)).toBe('RESPONDEU');

      const primeira = await prisma.mensagemWhatsapp.findFirstOrThrow({
        where: { conversaId: c.id, direcao: 'ENVIADA' },
      });
      expect(primeira.conteudo).toBe(
        `${AVISO_ATENDIMENTO_AUTOMATIZADO}\n\nFicamos na Rua Fictícia, 100.`,
      );
      const registrado = await prisma.contatoWhatsapp.findUniqueOrThrow({
        where: { id: contato.id },
      });
      expect(registrado.avisoIaEm).not.toBeNull();
      expect(registrado.avisoIaVersao).toBeTruthy();
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'AvisoAtendimentoAutomatizado',
        entityId: contato.id,
        before: null,
        after: { canal: 'WHATSAPP' },
      });

      const segunda = await prisma.mensagemWhatsapp.create({
        data: {
          conversaId: c.id,
          direcao: 'RECEBIDA',
          autor: 'CLIENTE',
          conteudo: 'E o horário?',
          enviadaEm: new Date(Date.now() + 1000),
        },
      });
      await processar(c.id, segunda.id);
      const enviadas = await prisma.mensagemWhatsapp.findMany({
        where: { conversaId: c.id, direcao: 'ENVIADA' },
        orderBy: { enviadaEm: 'asc' },
      });
      expect(enviadas).toHaveLength(2);
      expect(enviadas[1]!.conteudo).not.toContain('assistente virtual da clínica');
    });
  });
});
