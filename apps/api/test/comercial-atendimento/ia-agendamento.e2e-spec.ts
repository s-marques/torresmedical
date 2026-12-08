import { TransactionHost } from '@nestjs-cls/transactional';
import type { INestApplication } from '@nestjs/common';
import { agendamentoListaSchema, horariosLivresSchema } from '@torres/shared';
import { ClsService } from 'nestjs-cls';
import { SYSTEM_USER_ID } from '../../src/common/audit/audit.constants';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import type { PrismaAdapter } from '../../src/common/prisma/prisma-transaction';
import { dataHoraLocal } from '../../src/modules/comercial-atendimento/agenda/agenda-tempo';
import { somarDias } from '../../src/modules/comercial-atendimento/confirmacoes/envio-confirmacao.service';
import {
  MOTIVO_CANCELAMENTO_IA,
  OBSERVACAO_CANCELAMENTO_IA,
} from '../../src/modules/comercial-atendimento/whatsapp/ia/agendamento-ia.service';
import { PrimeiroAtendimentoIaService } from '../../src/modules/comercial-atendimento/whatsapp/ia/primeiro-atendimento-ia.service';
import { PROVEDOR_IA } from '../../src/modules/painel/assistente/provedor-ia';
import { comUsuario, criarUsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';
import { criarMotivo } from '../utils/motivos-cancelamento';

const BASE = '/api/comercial-atendimento/agendamentos';
const ENTITY = 'Agendamento';

/** Amanhã no fuso da clínica: os horários oferecidos começam às 08:00 desse dia. */
const amanha = () => somarDias(dataHoraLocal(new Date()).data, 1);
const horaLocal = (iso: Date | string) => dataHoraLocal(new Date(iso)).hora;

/**
 * Agenda automática da IA no WhatsApp (issue #175) com o banco de teste e o modelo falso. O motor
 * roda como o consumidor de fila (transação própria, sem request HTTP). Cobre o roteiro do aceite
 * ponta a ponta (mensagem → script → horário → agendamento → paciente confirmado) e dois pacientes
 * conversando ao mesmo tempo.
 */
describe('IA do WhatsApp: agendamento automático (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const responder = jest.fn();
  let relogio = Date.now();

  beforeAll(async () => {
    app = await createE2eApp({}, (builder) =>
      builder.overrideProvider(PROVEDOR_IA).useValue({ responder }),
    );
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    responder.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  const noContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    app
      .get(ClsService)
      .run(() => app.get<TransactionHost<PrismaAdapter>>(TransactionHost).withTransaction(fn));

  /** Resposta do modelo para a próxima mensagem (o JSON combinado no prompt). */
  const modelo = (intencao: string, agenda: Record<string, unknown> | null, resposta = '') =>
    responder.mockResolvedValueOnce(
      JSON.stringify({ intencao, resposta, sabeResponder: true, risco: false, agenda }),
    );

  /** A pessoa escreve e o motor processa, como o consumidor da fila faria. */
  async function escrever(conversaId: string, texto: string) {
    relogio += 1000;
    const mensagem = await prisma.mensagemWhatsapp.create({
      data: {
        conversaId,
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        conteudo: texto,
        enviadaEm: new Date(relogio),
      },
    });
    return noContexto(() =>
      app.get(PrimeiroAtendimentoIaService).processar({ conversaId, mensagemId: mensagem.id }),
    );
  }

  async function ultimaResposta(conversaId: string): Promise<string> {
    const msg = await prisma.mensagemWhatsapp.findFirst({
      where: { conversaId, autor: 'ASSISTENTE_VIRTUAL' },
      orderBy: { createdAt: 'desc' },
    });
    return msg?.conteudo ?? '';
  }

  /** Clínica com script publicado, um profissional que atende 08–18h e a sala do contrato dele. */
  async function clinica() {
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
    const profissional = await prisma.profissional.create({
      data: { nome: 'Dra. Fictícia', corCalendario: 'verde' },
    });
    await prisma.horarioAtendimento.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
        profissionalId: profissional.id,
        tipo: 'SEMANAL' as const,
        diaSemana,
        inicio: '08:00',
        fim: '18:00',
      })),
    });
    const sala = await prisma.sala.create({ data: { nome: 'Sala Fictícia 1' } });
    await prisma.contratoSala.create({
      data: {
        salaId: sala.id,
        modalidade: 'TURNO',
        locatarioTipo: 'PROFISSIONAL',
        profissionalId: profissional.id,
        dataInicio: new Date('2026-01-01'),
        dias: {
          create: [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
            diaSemana,
            inicio: '08:00',
            fim: '18:00',
          })),
        },
      },
    });
    const consulta = await prisma.tipoAgendamento.create({
      data: { nome: 'Consulta', duracaoMinutos: 60, agendavelIa: true },
    });
    // Tipo interno: nunca vai para o paciente.
    await prisma.tipoAgendamento.create({ data: { nome: 'Reunião', duracaoMinutos: 30 } });
    const canal = await prisma.canalWhatsapp.create({
      data: { nome: 'Recepção', numero: '5565900000000', status: 'CONECTADO' },
    });
    return { profissional, sala, consulta, canal };
  }

  async function conversaDePaciente(canalId: string, telefone: string, cadastrado = true) {
    const paciente = cadastrado
      ? await prisma.paciente.create({ data: { nome: `Paciente ${telefone.slice(-4)}` } })
      : null;
    const contato = await prisma.contatoWhatsapp.create({
      data: { nome: 'Contato Teste', telefone, pacienteId: paciente?.id ?? null },
    });
    const conversa = await prisma.conversaWhatsapp.create({
      data: { canalId, contatoId: contato.id, status: 'BOT' },
    });
    return { paciente, conversa };
  }

  const pedidoDeConsulta = { profissional: 'P1', tipo: 'T1', data: null, periodo: null };

  describe('roteiro do aceite da IA', () => {
    it('mensagem → script → horário disponível → agendamento registrado → paciente confirmado', async () => {
      const { profissional, sala, consulta, canal } = await clinica();
      const { paciente, conversa } = await conversaDePaciente(canal.id, '5565911110001');
      const dia = amanha();

      // 1. Mensagem recebida: a IA identifica o pedido e o sistema oferece um horário (só um).
      modelo('AGENDAR', { ...pedidoDeConsulta, data: dia });
      expect(await escrever(conversa.id, 'Quero marcar uma consulta para amanhã')).toBe(
        'OFERECEU_HORARIO',
      );

      // O prompt leva o script, os profissionais e só os tipos marcados para a IA.
      const prompt = responder.mock.calls[0]![0].instrucoes as string;
      expect(prompt).toContain('Atenda com cordialidade.');
      expect(prompt).toContain('P1: Dra. Fictícia');
      expect(prompt).toContain('T1: Consulta');
      expect(prompt).not.toContain('Reunião');
      expect(prompt).not.toContain(paciente!.nome);

      const oferta = await ultimaResposta(conversa.id);
      expect(oferta).toContain('08:00');
      expect(oferta).toContain('Posso confirmar?');
      const reserva = await prisma.propostaAgendaIa.findFirstOrThrow({
        where: { conversaId: conversa.id },
      });
      expect(reserva).toMatchObject({ acao: 'AGENDAR', status: 'OFERECIDA', salaId: sala.id });
      expect(reserva.expiraEm.getTime()).toBeGreaterThan(Date.now());
      expect(await prisma.agendamento.count()).toBe(0);

      // 2. A pessoa confirma: o agendamento é gravado já confirmado, com a origem da IA.
      modelo('AGENDAR', { ...pedidoDeConsulta, respostaAOferta: 'ACEITA' });
      expect(await escrever(conversa.id, 'Sim, pode confirmar')).toBe('AGENDOU');

      const agendamento = await prisma.agendamento.findFirstOrThrow();
      expect(agendamento).toMatchObject({
        pacienteId: paciente!.id,
        profissionalId: profissional.id,
        salaId: sala.id,
        tipoAgendamentoId: consulta.id,
        duracaoMinutos: 60,
        status: 'CONFIRMADO',
        confirmacao: 'CONFIRMADO',
        origem: 'IA_WHATSAPP',
      });
      expect(agendamento.confirmadoEm).not.toBeNull();
      expect(dataHoraLocal(agendamento.inicio)).toEqual({ data: dia, hora: '08:00' });
      expect(await ultimaResposta(conversa.id)).toContain('está confirmado');

      // Auditado pelo sistema (sem request HTTP) e ligado à decisão da IA.
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY,
        entityId: agendamento.id,
        before: null,
        after: { origem: 'IA_WHATSAPP', status: 'CONFIRMADO' },
        userId: SYSTEM_USER_ID,
      });
      const decisao = await prisma.decisaoIaWhatsapp.findFirstOrThrow({
        where: { decisao: 'AGENDOU' },
      });
      expect(decisao.agendamentoId).toBe(agendamento.id);
      expect(
        await prisma.propostaAgendaIa.findUniqueOrThrow({ where: { id: reserva.id } }),
      ).toMatchObject({ status: 'CONFIRMADA', agendamentoId: agendamento.id });

      // A conversa segue com a IA e o agendamento aparece na agenda na hora, com o selo.
      const atual = await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } });
      expect(atual.status).toBe('BOT');
      const usuario = await criarUsuarioTeste(app, {
        permissoes: ['comercial-atendimento.agenda.ver'],
      });
      const res = await comUsuario(app, usuario)
        .get(BASE)
        .query({ inicio: dia, fim: dia })
        .expect(200);
      const lista = agendamentoListaSchema.parse(res.body).data;
      expect(lista).toHaveLength(1);
      expect(lista[0]).toMatchObject({ id: agendamento.id, origem: 'IA_WHATSAPP' });
    });

    it('nada é gravado sem o "sim": a recusa libera o horário e oferece o próximo', async () => {
      const { canal } = await clinica();
      const { conversa } = await conversaDePaciente(canal.id, '5565911110002');

      modelo('AGENDAR', { ...pedidoDeConsulta, data: amanha() });
      await escrever(conversa.id, 'Quero marcar consulta');
      modelo('AGENDAR', { ...pedidoDeConsulta, respostaAOferta: 'RECUSA' });
      expect(await escrever(conversa.id, 'Esse não dá')).toBe('OFERECEU_HORARIO');

      expect(await ultimaResposta(conversa.id)).toContain('09:00');
      const propostas = await prisma.propostaAgendaIa.findMany({ orderBy: { createdAt: 'asc' } });
      expect(propostas.map((p) => [p.status, horaLocal(p.inicio!)])).toEqual([
        ['LIBERADA', '08:00'],
        ['OFERECIDA', '09:00'],
      ]);
      expect(await prisma.agendamento.count()).toBe(0);
    });

    it('horário ocupado pela recepção antes do "sim": avisa e oferece outro', async () => {
      const { profissional, sala, canal } = await clinica();
      const { conversa } = await conversaDePaciente(canal.id, '5565911110003');
      const dia = amanha();

      modelo('AGENDAR', { ...pedidoDeConsulta, data: dia });
      await escrever(conversa.id, 'Quero marcar consulta');
      // A reserva da IA não bloqueia a recepção (decisão da #175).
      const outro = await prisma.paciente.create({ data: { nome: 'Paciente Balcão' } });
      const reserva = await prisma.propostaAgendaIa.findFirstOrThrow();
      await prisma.agendamento.create({
        data: {
          pacienteId: outro.id,
          profissionalId: profissional.id,
          salaId: sala.id,
          inicio: reserva.inicio!,
          duracaoMinutos: 60,
        },
      });

      modelo('AGENDAR', { ...pedidoDeConsulta, respostaAOferta: 'ACEITA' });
      expect(await escrever(conversa.id, 'Sim')).toBe('OFERECEU_HORARIO');

      const texto = await ultimaResposta(conversa.id);
      expect(texto).toContain('Esse horário acabou de ser ocupado.');
      expect(texto).toContain('09:00');
      expect(await prisma.agendamento.count({ where: { origem: 'IA_WHATSAPP' } })).toBe(0);
    });
  });

  describe('dois pacientes conversando ao mesmo tempo', () => {
    it('não recebem o mesmo horário: cada um confirma o seu', async () => {
      const { canal } = await clinica();
      const a = await conversaDePaciente(canal.id, '5565911110011');
      const b = await conversaDePaciente(canal.id, '5565911110012');
      const pedido = { ...pedidoDeConsulta, data: amanha() };

      modelo('AGENDAR', pedido);
      modelo('AGENDAR', pedido);
      const ofertas = await Promise.all([
        escrever(a.conversa.id, 'Quero marcar consulta'),
        escrever(b.conversa.id, 'Quero marcar consulta'),
      ]);
      expect(ofertas).toEqual(['OFERECEU_HORARIO', 'OFERECEU_HORARIO']);
      const reservas = await prisma.propostaAgendaIa.findMany({ where: { status: 'OFERECIDA' } });
      expect(reservas).toHaveLength(2);
      expect(new Set(reservas.map((r) => r.inicio!.toISOString())).size).toBe(2);

      modelo('AGENDAR', { ...pedidoDeConsulta, respostaAOferta: 'ACEITA' });
      modelo('AGENDAR', { ...pedidoDeConsulta, respostaAOferta: 'ACEITA' });
      const confirmacoes = await Promise.all([
        escrever(a.conversa.id, 'Sim'),
        escrever(b.conversa.id, 'Sim'),
      ]);
      expect(confirmacoes).toEqual(['AGENDOU', 'AGENDOU']);

      const agendamentos = await prisma.agendamento.findMany({ orderBy: { inicio: 'asc' } });
      expect(agendamentos).toHaveLength(2);
      expect(agendamentos.map((ag) => horaLocal(ag.inicio))).toEqual(['08:00', '09:00']);
      expect(new Set(agendamentos.map((ag) => ag.pacienteId)).size).toBe(2);
    });

    it('a reserva vencida de outra conversa não segura o horário', async () => {
      const { canal } = await clinica();
      const a = await conversaDePaciente(canal.id, '5565911110021');
      const b = await conversaDePaciente(canal.id, '5565911110022');

      modelo('AGENDAR', { ...pedidoDeConsulta, data: amanha() });
      await escrever(a.conversa.id, 'Quero marcar consulta');
      await prisma.propostaAgendaIa.updateMany({ data: { expiraEm: new Date(Date.now() - 1000) } });

      modelo('AGENDAR', { ...pedidoDeConsulta, data: amanha() });
      await escrever(b.conversa.id, 'Quero marcar consulta');
      expect(await ultimaResposta(b.conversa.id)).toContain('08:00');
    });
  });

  describe('remarcar e cancelar pela conversa', () => {
    async function agendamentoFuturo(pacienteId: string, profissionalId: string, salaId: string) {
      const tipo = await prisma.tipoAgendamento.findFirstOrThrow({ where: { nome: 'Consulta' } });
      return prisma.agendamento.create({
        data: {
          pacienteId,
          profissionalId,
          salaId,
          tipoAgendamentoId: tipo.id,
          inicio: new Date(`${amanha()}T13:00:00.000Z`), // 10:00 no fuso da clínica
          duracaoMinutos: 60,
        },
      });
    }

    it('remarca para a tarde pedida, no mesmo agendamento, confirmado e auditado', async () => {
      const { profissional, sala, canal } = await clinica();
      const { paciente, conversa } = await conversaDePaciente(canal.id, '5565911110031');
      const ag = await agendamentoFuturo(paciente!.id, profissional.id, sala.id);

      modelo('REMARCAR', { data: amanha(), periodo: 'TARDE' });
      expect(await escrever(conversa.id, 'Quero passar minha consulta para a tarde')).toBe(
        'OFERECEU_HORARIO',
      );
      expect(await ultimaResposta(conversa.id)).toContain('12:00');

      modelo('REMARCAR', { respostaAOferta: 'ACEITA' });
      expect(await escrever(conversa.id, 'Pode ser')).toBe('REAGENDOU');

      const depois = await prisma.agendamento.findUniqueOrThrow({ where: { id: ag.id } });
      expect(horaLocal(depois.inicio)).toBe('12:00');
      expect(depois).toMatchObject({ status: 'CONFIRMADO', confirmacao: 'CONFIRMADO' });
      expect(await prisma.agendamento.count()).toBe(1);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: ag.id,
        before: { inicio: ag.inicio.toISOString(), status: 'AGENDADO' },
        after: { inicio: depois.inicio.toISOString(), status: 'CONFIRMADO' },
        userId: SYSTEM_USER_ID,
      });
    });

    it('cancela só depois da confirmação, com o motivo da lista e o histórico', async () => {
      const { profissional, sala, canal } = await clinica();
      const { paciente, conversa } = await conversaDePaciente(canal.id, '5565911110032');
      const ag = await agendamentoFuturo(paciente!.id, profissional.id, sala.id);
      const motivo = await criarMotivo(prisma, 'CONSULTA', {
        nome: 'Paciente sem condições de comparecer',
        codigo: MOTIVO_CANCELAMENTO_IA,
      });

      modelo('CANCELAR', {});
      expect(await escrever(conversa.id, 'Preciso cancelar minha consulta')).toBe(
        'OFERECEU_HORARIO',
      );
      expect(await ultimaResposta(conversa.id)).toContain('Você confirma o cancelamento');
      expect((await prisma.agendamento.findUniqueOrThrow({ where: { id: ag.id } })).status).toBe(
        'AGENDADO',
      );

      modelo('CANCELAR', { respostaAOferta: 'ACEITA' });
      expect(await escrever(conversa.id, 'Confirmo')).toBe('CANCELOU');

      expect((await prisma.agendamento.findUniqueOrThrow({ where: { id: ag.id } })).status).toBe(
        'CANCELADO',
      );
      const cancelamento = await prisma.cancelamento.findFirstOrThrow();
      expect(cancelamento).toMatchObject({
        tipo: 'CONSULTA',
        entidadeId: ag.id,
        motivoId: motivo.id,
        observacao: OBSERVACAO_CANCELAMENTO_IA,
        canceladoPorId: null,
      });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: ag.id,
        before: { status: 'AGENDADO' },
        after: { status: 'CANCELADO' },
        userId: SYSTEM_USER_ID,
      });
    });

    it('com mais de um agendamento, pergunta qual antes de agir', async () => {
      const { profissional, sala, canal } = await clinica();
      const { paciente, conversa } = await conversaDePaciente(canal.id, '5565911110033');
      await agendamentoFuturo(paciente!.id, profissional.id, sala.id);
      await prisma.agendamento.create({
        data: {
          pacienteId: paciente!.id,
          profissionalId: profissional.id,
          salaId: sala.id,
          inicio: new Date(`${somarDias(amanha(), 1)}T13:00:00.000Z`),
          duracaoMinutos: 60,
        },
      });

      modelo('CANCELAR', {});
      expect(await escrever(conversa.id, 'Quero cancelar')).toBe('RESPONDEU');
      const texto = await ultimaResposta(conversa.id);
      expect(texto).toContain('1) ');
      expect(texto).toContain('2) ');
      expect(texto).toContain('Qual deles você quer cancelar?');
      expect(await prisma.propostaAgendaIa.count()).toBe(0);
    });
  });

  it('contato sem paciente cadastrado vai para a recepção', async () => {
    const { canal } = await clinica();
    const { conversa } = await conversaDePaciente(canal.id, '5565911110041', false);

    modelo('AGENDAR', pedidoDeConsulta);
    expect(await escrever(conversa.id, 'Quero marcar')).toBe('TRANSFERIU');

    const atual = await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } });
    expect(atual.status).toBe('AGUARDANDO');
    const decisao = await prisma.decisaoIaWhatsapp.findFirstOrThrow();
    expect(decisao.motivoTransferencia).toBe('PACIENTE_NAO_IDENTIFICADO');
    expect(await prisma.propostaAgendaIa.count()).toBe(0);
  });

  describe('GET /horarios-livres', () => {
    const PERMISSOES = [
      'comercial-atendimento.agenda.ver',
      'comercial-atendimento.agenda.criar',
    ] as const;

    it('lista os horários livres na sala do contrato, com a duração do tipo', async () => {
      const { profissional, sala, consulta } = await clinica();
      const usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      const dia = amanha();
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Teste' } });
      await prisma.agendamento.create({
        data: {
          pacienteId: paciente.id,
          profissionalId: profissional.id,
          salaId: sala.id,
          inicio: new Date(`${dia}T12:00:00.000Z`), // 09:00 local
          duracaoMinutos: 60,
        },
      });

      const res = await comUsuario(app, usuario)
        .get(`${BASE}/horarios-livres`)
        .query({
          profissionalId: profissional.id,
          tipoAgendamentoId: consulta.id,
          de: dia,
          ate: dia,
          limite: 3,
        })
        .expect(200);

      const livres = horariosLivresSchema.parse(res.body).data;
      expect(livres.map((h) => h.hora)).toEqual(['08:00', '10:00', '11:00']);
      expect(livres[0]).toMatchObject({
        data: dia,
        duracaoMinutos: 60,
        salaId: sala.id,
        salaNome: 'Sala Fictícia 1',
      });
    });

    it('não oferece o almoço do profissional, embora a Agenda grave nele', async () => {
      const { profissional, consulta } = await clinica();
      await prisma.horarioAtendimento.updateMany({
        where: { profissionalId: profissional.id },
        data: { almocoInicio: '10:00', almocoFim: '12:00' },
      });
      const usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      const dia = amanha();

      const res = await comUsuario(app, usuario)
        .get(`${BASE}/horarios-livres`)
        .query({
          profissionalId: profissional.id,
          tipoAgendamentoId: consulta.id,
          de: dia,
          ate: dia,
          limite: 4,
        })
        .expect(200);

      expect(horariosLivresSchema.parse(res.body).data.map((h) => h.hora)).toEqual([
        '08:00',
        '09:00',
        '12:00',
        '13:00',
      ]);
    });

    it('valida a consulta (400), exige permissão e escopo (403) e o tipo existente (404)', async () => {
      const { profissional } = await clinica();
      const outro = await prisma.profissional.create({ data: { nome: 'Outro Profissional' } });
      const usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      const url = `${BASE}/horarios-livres`;

      await comUsuario(app, usuario)
        .get(url)
        .query({ profissionalId: profissional.id })
        .expect(400);
      await comUsuario(app, usuario)
        .get(url)
        .query({ profissionalId: profissional.id, de: amanha(), periodo: 'MADRUGADA' })
        .expect(400);

      const semPermissao = await criarUsuarioTeste(app, {
        permissoes: ['comercial-atendimento.agenda.ver'],
      });
      await comUsuario(app, semPermissao)
        .get(url)
        .query({ profissionalId: profissional.id, de: amanha() })
        .expect(403);

      const restrito = await criarUsuarioTeste(app, {
        permissoes: PERMISSOES,
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [profissional.id],
      });
      await comUsuario(app, restrito)
        .get(url)
        .query({ profissionalId: outro.id, de: amanha() })
        .expect(403);
      await comUsuario(app, restrito)
        .get(url)
        .query({ profissionalId: profissional.id, de: amanha() })
        .expect(200);

      await comUsuario(app, usuario)
        .get(url)
        .query({
          profissionalId: profissional.id,
          tipoAgendamentoId: '00000000-0000-4000-8000-000000000000',
          de: amanha(),
        })
        .expect(404);
    });
  });
});
