import type { INestApplication } from '@nestjs/common';
import { catalogoRelatoriosSchema, paginaRelatorioSchema, type Permissao } from '@torres/shared';
import { Workbook } from 'exceljs';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { ENTIDADE_RELATORIO } from '../../src/common/relatorios/relatorios.controller';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

const BASE = '/api/consultorio-assistencial/relatorios';
const TELA_VER = 'consultorio-assistencial.relatorios.ver';
const TELA_EXPORTAR = 'consultorio-assistencial.relatorios.exportar';
const TODAS: readonly Permissao[] = [TELA_VER, TELA_EXPORTAR];

const DIA_MS = 86_400_000;
const MIN_MS = 60_000;
const diaIso = (deslocamentoDias: number) =>
  new Date(Date.now() + deslocamentoDias * DIA_MS).toISOString().slice(0, 10);
/** Janela larga: do ano passado até amanhã. */
const PERIODO = { de: diaIso(-400), ate: diaIso(1) };
const atras = (dias: number) => new Date(Date.now() - dias * DIA_MS);

describe('Relatórios Assistenciais (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let profissionalId: string;
  let outroId: string;
  let pacienteId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: TODAS });
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Dra. Teste' } })).id;
    outroId = (await prisma.profissional.create({ data: { nome: 'Dr. Outro' } })).id;
    pacienteId = (await prisma.paciente.create({ data: { nome: 'Paciente Teste' } })).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = (quem: UsuarioTeste = usuario) => comUsuario(app, quem);
  const restrito = () =>
    criarUsuarioTeste(app, {
      permissoes: TODAS,
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
      profissionalIds: [profissionalId],
    });

  function agendar(extra: Record<string, unknown> = {}) {
    return prisma.agendamento.create({
      data: { pacienteId, profissionalId, inicio: atras(2), ...extra } as never,
    });
  }

  describe('GET /relatorios (catálogo)', () => {
    it('lista ASS-01, 02 e 04 a 08 com colunas e filtros (ASS-03 ainda não existe)', async () => {
      const res = await http().get(BASE).expect(200);

      const { data } = catalogoRelatoriosSchema.parse(res.body);
      expect(data.map((r) => [r.id, r.nome])).toEqual([
        ['ASS-01', 'Saldo de Pacotes'],
        ['ASS-02', 'Aplicações por Protocolo'],
        ['ASS-04', 'Tempo Médio de Consulta'],
        ['ASS-05', 'No-show e Faltas'],
        ['ASS-06', 'Tempos de Espera e Atendimento'],
        ['ASS-07', 'Pacientes Sem Retorno'],
        ['ASS-08', 'Pacientes Novos'],
      ]);
      expect(data[3]?.filtros.map((f) => f.parametro)).toEqual(['agrupar', 'profissionalId']);
    });

    it('403 sem a permissão da tela', async () => {
      const semTela = await criarUsuarioTeste(app, { permissoes: [] });
      await http(semTela).get(BASE).expect(403);
    });
  });

  describe('ASS-01: saldo de pacotes', () => {
    it('lista o saldo e filtra pela situação', async () => {
      const criar = (nome: string, extra: Record<string, unknown> = {}) =>
        prisma.pacote.create({
          data: { pacienteId, nome, valorTotal: 100, sessoesTotal: 10, sessoesUsadas: 4, ...extra },
        });
      await criar('Em uso');
      await criar('Zerado', { sessoesUsadas: 10 });
      await criar('Excluído', { deletedAt: new Date() });

      const todos = await http().get(`${BASE}/ASS-01`).query(PERIODO).expect(200);
      expect(paginaRelatorioSchema.parse(todos.body).data).toMatchObject([
        { pacote: 'Zerado', saldo: 0, situacao: 'FINALIZADO' },
        { pacote: 'Em uso', saldo: 6, situacao: 'ATIVO' },
      ]);

      const ativos = await http()
        .get(`${BASE}/ASS-01`)
        .query({ ...PERIODO, situacao: 'ATIVO' })
        .expect(200);
      expect(ativos.body.data.map((l: { pacote: string }) => l.pacote)).toEqual(['Em uso']);
      await http()
        .get(`${BASE}/ASS-01`)
        .query({ ...PERIODO, situacao: 'INVENTADA' })
        .expect(400);
    });

    it('perfil restrito vê só pacientes vinculados; profissional de fora dá 403', async () => {
      const alheio = await prisma.paciente.create({ data: { nome: 'Paciente Alheio' } });
      await prisma.atendimento.create({ data: { pacienteId, profissionalId } });
      await prisma.atendimento.create({ data: { pacienteId: alheio.id, profissionalId: outroId } });
      for (const id of [pacienteId, alheio.id]) {
        await prisma.pacote.create({
          data: { pacienteId: id, nome: `Pacote ${id}`, valorTotal: 1, sessoesTotal: 2 },
        });
      }
      const quem = await restrito();

      const res = await http(quem).get(`${BASE}/ASS-01`).query(PERIODO).expect(200);
      expect(res.body.data.map((l: { paciente: string }) => l.paciente)).toEqual([
        'Paciente Teste',
      ]);
      await http(quem)
        .get(`${BASE}/ASS-01`)
        .query({ ...PERIODO, profissionalId: outroId })
        .expect(403);
    });
  });

  describe('ASS-02: aplicações por protocolo', () => {
    it('agrupa por protocolo com os status e a duração média', async () => {
      const inicio = atras(3);
      const checklist = (extra: Record<string, unknown>) =>
        prisma.soroterapiaChecklist.create({
          data: {
            pacienteId,
            profissionalId,
            protocoloNome: 'Imunidade',
            iniciadoEm: inicio,
            ...extra,
          } as never,
        });
      await checklist({
        status: 'FINALIZADO',
        finalizadoEm: new Date(inicio.getTime() + 60 * MIN_MS),
      });
      await checklist({
        status: 'FINALIZADO',
        finalizadoEm: new Date(inicio.getTime() + 90 * MIN_MS),
      });
      await checklist({ status: 'SUSPENSO' });
      await checklist({ status: 'EM_ANDAMENTO', protocoloNome: 'Energia' });
      await checklist({ status: 'FINALIZADO', deletedAt: new Date() });
      await checklist({ status: 'FINALIZADO', iniciadoEm: atras(800) });

      const res = await http().get(`${BASE}/ASS-02`).query(PERIODO).expect(200);

      expect(paginaRelatorioSchema.parse(res.body).data).toEqual([
        {
          protocolo: 'Imunidade',
          aplicacoes: 3,
          finalizadas: 2,
          suspensas: 1,
          emAndamento: 0,
          duracaoMedia: 75,
        },
        {
          protocolo: 'Energia',
          aplicacoes: 1,
          finalizadas: 0,
          suspensas: 0,
          emAndamento: 1,
          duracaoMedia: null,
        },
      ]);
    });

    it('perfil restrito vê só as aplicações dos profissionais vinculados', async () => {
      const inicio = atras(1);
      await prisma.soroterapiaChecklist.create({
        data: { pacienteId, profissionalId, protocoloNome: 'Meu', iniciadoEm: inicio },
      });
      await prisma.soroterapiaChecklist.create({
        data: { pacienteId, profissionalId: outroId, protocoloNome: 'Alheio', iniciadoEm: inicio },
      });

      const res = await http(await restrito())
        .get(`${BASE}/ASS-02`)
        .query(PERIODO)
        .expect(200);

      expect(res.body.data.map((l: { protocolo: string }) => l.protocolo)).toEqual(['Meu']);
    });
  });

  describe('ASS-04: tempo médio de consulta', () => {
    it('média dos atendimentos finalizados por profissional', async () => {
      const inicio = atras(2);
      const finalizado = (minutos: number, prof = profissionalId) =>
        prisma.atendimento.create({
          data: {
            pacienteId,
            profissionalId: prof,
            status: 'FINALIZADO',
            iniciadoEm: inicio,
            finalizadoEm: new Date(inicio.getTime() + minutos * MIN_MS),
          },
        });
      await finalizado(30);
      await finalizado(50);
      await finalizado(20, outroId);
      await prisma.atendimento.create({
        data: { pacienteId, profissionalId, status: 'EM_ANDAMENTO', iniciadoEm: inicio },
      });

      const res = await http()
        .get(`${BASE}/ASS-04`)
        .query({ ...PERIODO, sort: 'tempoMedio:desc' })
        .expect(200);

      expect(paginaRelatorioSchema.parse(res.body).data).toEqual([
        {
          profissional: 'Dra. Teste',
          atendimentos: 2,
          tempoMedio: 40,
          tempoMinimo: 30,
          tempoMaximo: 50,
        },
        {
          profissional: 'Dr. Outro',
          atendimentos: 1,
          tempoMedio: 20,
          tempoMinimo: 20,
          tempoMaximo: 20,
        },
      ]);
    });
  });

  describe('ASS-05: no-show', () => {
    it('conta por situação, calcula a taxa e agrupa por profissional', async () => {
      await agendar({ status: 'ATENDIDO' });
      await agendar({ status: 'FALTOU' });
      await agendar({ status: 'FALTOU' });
      await agendar({ status: 'CANCELADO' });
      await agendar({ status: 'REAGENDAR' });
      await agendar({ status: 'FALTOU', profissionalId: outroId });
      await agendar({ status: 'FALTOU', deletedAt: new Date() });

      const geral = await http().get(`${BASE}/ASS-05`).query(PERIODO).expect(200);
      expect(paginaRelatorioSchema.parse(geral.body).data).toEqual([
        {
          grupo: 'Geral',
          agendados: 6,
          compareceram: 1,
          faltaram: 3,
          cancelaram: 1,
          reagendar: 1,
          taxaFalta: 60,
        },
      ]);

      const porProfissional = await http()
        .get(`${BASE}/ASS-05`)
        .query({ ...PERIODO, agrupar: 'profissional', sort: 'grupo:asc' })
        .expect(200);
      expect(
        porProfissional.body.data.map((l: { grupo: string; faltaram: number }) => [
          l.grupo,
          l.faltaram,
        ]),
      ).toEqual([
        ['Dr. Outro', 1],
        ['Dra. Teste', 2],
      ]);
      await http()
        .get(`${BASE}/ASS-05`)
        .query({ ...PERIODO, agrupar: 'cor' })
        .expect(400);
    });

    it('perfil restrito vê só os agendamentos dos profissionais vinculados', async () => {
      await agendar({ status: 'FALTOU' });
      await agendar({ status: 'FALTOU', profissionalId: outroId });

      const res = await http(await restrito())
        .get(`${BASE}/ASS-05`)
        .query(PERIODO)
        .expect(200);

      expect(res.body.data[0]).toMatchObject({ agendados: 1, faltaram: 1 });
    });
  });

  describe('ASS-06: tempos de espera e atendimento', () => {
    it('espera, atraso e duração a partir dos horários da recepção', async () => {
      const inicio = atras(1);
      const t = (min: number) => new Date(inicio.getTime() + min * MIN_MS);
      await agendar({
        inicio,
        status: 'ATENDIDO',
        chegadaEm: t(-10),
        entradaEm: t(20),
        finalizadoEm: t(50),
      });
      await agendar({ inicio, status: 'AGUARDANDO', chegadaEm: t(0) });

      const res = await http().get(`${BASE}/ASS-06`).query(PERIODO).expect(200);

      expect(paginaRelatorioSchema.parse(res.body).data).toEqual([
        {
          profissional: 'Dra. Teste',
          atendimentos: 1,
          esperaMedia: 30,
          esperaMaxima: 30,
          atrasoMedio: 20,
          duracaoMedia: 30,
        },
      ]);
    });
  });

  describe('ASS-07: pacientes sem retorno', () => {
    it('lista quem foi atendido há mais de 90 dias e respeita o filtro "dias"', async () => {
      await prisma.atendimento.create({
        data: { pacienteId, profissionalId, status: 'FINALIZADO', finalizadoEm: atras(120) },
      });

      const res = await http().get(`${BASE}/ASS-07`).query(PERIODO).expect(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({ paciente: 'Paciente Teste', diasSemRetorno: 120 });

      const cento = await http()
        .get(`${BASE}/ASS-07`)
        .query({ ...PERIODO, dias: '180' })
        .expect(200);
      expect(cento.body.data).toHaveLength(0);
      await http()
        .get(`${BASE}/ASS-07`)
        .query({ ...PERIODO, dias: '7' })
        .expect(400);
    });
  });

  describe('ASS-08: pacientes novos', () => {
    it('lista os cadastrados no período com origem e canal', async () => {
      const origem = await prisma.origemCliente.create({
        data: { nome: 'Indicação', codigo: 'indicacao', ordem: 1 },
      });
      await prisma.paciente.update({
        where: { id: pacienteId },
        data: { origemClienteId: origem.id, canalOrigem: 'WHATSAPP' },
      });
      await prisma.paciente.create({
        data: { nome: 'Paciente Antigo', createdAt: atras(800) },
      });

      const res = await http().get(`${BASE}/ASS-08`).query(PERIODO).expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({
        paciente: 'Paciente Teste',
        origem: 'Indicação',
        canal: 'WhatsApp',
      });
    });
  });

  describe('validação, permissão e exportação', () => {
    it('400 com período invertido; 404 para relatório inexistente (inclusive o ASS-03)', async () => {
      await http().get(`${BASE}/ASS-01`).query({ de: '2026-10-31', ate: '2026-10-01' }).expect(400);
      await http().get(`${BASE}/ASS-03`).query(PERIODO).expect(404);
    });

    it('exporta Excel e grava a ação EXPORT no audit_log', async () => {
      await agendar({ status: 'FALTOU' });

      const res = await http()
        .get(`${BASE}/ASS-05/export`)
        .query({ ...PERIODO, format: 'xlsx' })
        .buffer(true)
        .parse(binario)
        .expect(200);

      const livro = new Workbook();
      await livro.xlsx.load(res.body as unknown as ArrayBuffer);
      const linhas: unknown[][] = [];
      livro.worksheets[0]?.eachRow((row) => linhas.push((row.values as unknown[]).slice(1)));
      expect(linhas[0]).toEqual([
        'Grupo',
        'Agendados',
        'Compareceram',
        'Faltaram',
        'Cancelaram',
        'Reagendar',
        'Taxa de falta (%)',
      ]);
      expect(linhas[1]).toEqual(['Geral', 1, 0, 1, 0, 0, 100]);
      await expectAudit(prisma, {
        action: 'EXPORT',
        entity: ENTIDADE_RELATORIO,
        entityId: 'ASS-05',
        userId: usuario.id,
      });
    });

    it('403 ao exportar sem a permissão exportar da tela', async () => {
      const soVer = await criarUsuarioTeste(app, { permissoes: [TELA_VER] });
      await http(soVer)
        .get(`${BASE}/ASS-05/export`)
        .query({ ...PERIODO, format: 'xlsx' })
        .expect(403);
    });
  });
});

function binario(res: request.Response, callback: (erro: Error | null, corpo: Buffer) => void) {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => callback(null, Buffer.concat(partes)));
}
