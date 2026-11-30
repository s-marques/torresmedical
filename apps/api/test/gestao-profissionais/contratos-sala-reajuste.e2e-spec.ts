import type { INestApplication } from '@nestjs/common';
import {
  contratoReajusteAlertaSchema,
  contratoSalaReajusteSchema,
  contratoSalaReajustesResponseSchema,
  contratoSalaSchema,
  somarDiasIso,
  somarMeses,
} from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { competenciaAtual } from '../../src/modules/gestao-profissionais/salas/competencia-cobranca';
import { ContratosSalaReajusteAvisoService } from '../../src/modules/gestao-profissionais/salas/contratos-sala-reajuste-aviso.service';
import { ContratosSalaReajusteService } from '../../src/modules/gestao-profissionais/salas/contratos-sala-reajuste.service';
import { hojeEmSaoPaulo } from '../../src/modules/gestao-profissionais/salas/data-local';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/gestao-profissionais/contratos-sala';
const PERMISSOES = [
  'gestao-profissionais.salas.ver',
  'gestao-profissionais.salas.criar',
  'gestao-profissionais.salas.editar',
] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const COMPETENCIA = competenciaAtual();
const PRIMEIRO_DIA = `${COMPETENCIA}-01`;

describe('Reajuste dos contratos de salas (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let salaId: string;
  let profissionalId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    salaId = (await prisma.sala.create({ data: { nome: 'Sala 30' } })).id;
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Dr. Reajuste Teste' } }))
      .id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);

  function criarContrato(dados: Record<string, unknown> = {}) {
    return prisma.contratoSala.create({
      data: {
        salaId,
        locatarioTipo: 'PROFISSIONAL',
        profissionalId,
        modalidade: 'MENSAL',
        valorUnitario: 1000,
        dataInicio: new Date('2026-01-01T00:00:00Z'),
        indiceReajuste: 'IPCA',
        periodicidadeMeses: 12,
        proximoReajusteEm: new Date('2027-01-01T00:00:00Z'),
        ...dados,
      },
    });
  }

  describe('POST /:id/reajustes', () => {
    it('aplica o percentual, grava o histórico, recalcula a próxima data e audita', async () => {
      const contrato = await criarContrato();

      const res = contratoSalaReajusteSchema.parse(
        (
          await http()
            .post(`${BASE}/${contrato.id}/reajustes`)
            .send({ percentual: 5, indice: 'IPCA', vigenciaEm: '2026-12-01', observacao: 'Anual' })
            .expect(201)
        ).body,
      );
      expect(res).toMatchObject({
        vigenciaEm: '2026-12-01',
        percentual: 5,
        valorAnterior: 1000,
        valorNovo: 1050,
        observacao: 'Anual',
        usuarioId: usuario.id,
        usuarioNome: expect.any(String),
      });

      const atual = await prisma.contratoSala.findUniqueOrThrow({ where: { id: contrato.id } });
      expect(Number(atual.valorUnitario)).toBe(1050);
      expect(atual.dataBaseReajuste?.toISOString().slice(0, 10)).toBe('2026-12-01');
      expect(atual.proximoReajusteEm?.toISOString().slice(0, 10)).toBe('2027-12-01');

      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'ContratoSalaReajuste',
        entityId: res.id,
        before: null,
        after: { valorNovo: 1050 },
      });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContratoSala',
        entityId: contrato.id,
        before: { valorUnitario: '1000' },
        after: { valorUnitario: '1050' },
      });
    });

    it('400 com percentual zero, vigência antes da data-base e valor inválido', async () => {
      const contrato = await criarContrato();
      const enviar = (corpo: Record<string, unknown>) =>
        http()
          .post(`${BASE}/${contrato.id}/reajustes`)
          .send({ indice: 'IPCA', vigenciaEm: '2026-12-01', percentual: 5, ...corpo });

      await enviar({ percentual: 0 }).expect(400);
      await enviar({ percentual: undefined }).expect(400);
      await enviar({ vigenciaEm: '2025-12-31' }).expect(400);
      await enviar({ vigenciaEm: 'ontem' }).expect(400);
      await enviar({ indice: 'XYZ' }).expect(400);
      await enviar({ percentual: 1000.01 }).expect(400);
      await expectNoAudit(prisma, { entity: 'ContratoSalaReajuste' });
      expect(await prisma.contratoSalaReajuste.count()).toBe(0);
    });

    it('409 se o contrato não está ativo, 404 e 403', async () => {
      const encerrado = await criarContrato({ status: 'ENCERRADO' });
      const corpo = { percentual: 5, indice: 'IPCA', vigenciaEm: '2026-12-01' };

      await http().post(`${BASE}/${encerrado.id}/reajustes`).send(corpo).expect(409);
      await http().post(`${BASE}/${INEXISTENTE}/reajustes`).send(corpo).expect(404);

      const semPermissao = await criarUsuarioTeste(app, {
        permissoes: ['gestao-profissionais.salas.ver'],
      });
      const ativo = await criarContrato();
      await comUsuario(app, semPermissao)
        .post(`${BASE}/${ativo.id}/reajustes`)
        .send(corpo)
        .expect(403);
    });

    it('403 para usuário restrito a outros profissionais', async () => {
      const contrato = await criarContrato();
      const outro = (await prisma.profissional.create({ data: { nome: 'Dra. Outra Teste' } })).id;
      const restrito = await criarUsuarioTeste(app, {
        permissoes: PERMISSOES,
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [outro],
      });

      await comUsuario(app, restrito)
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: 5, indice: 'IPCA', vigenciaEm: '2026-12-01' })
        .expect(403);
      await comUsuario(app, restrito).get(`${BASE}/${contrato.id}/reajustes`).expect(403);
    });
  });

  describe('GET /:id/reajustes', () => {
    it('lista o histórico, do mais recente para o mais antigo', async () => {
      const contrato = await criarContrato();
      await http()
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: 10, indice: 'IGPM', vigenciaEm: '2026-06-01' })
        .expect(201);
      await http()
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: -2.5, indice: 'LIVRE_NEGOCIACAO', vigenciaEm: '2026-12-01' })
        .expect(201);

      const res = contratoSalaReajustesResponseSchema.parse(
        (await http().get(`${BASE}/${contrato.id}/reajustes`).expect(200)).body,
      );
      expect(
        res.data.map((r) => [r.vigenciaEm, r.percentual, r.valorAnterior, r.valorNovo]),
      ).toEqual([
        ['2026-12-01', -2.5, 1100, 1072.5],
        ['2026-06-01', 10, 1000, 1100],
      ]);
      await http().get(`${BASE}/${INEXISTENTE}/reajustes`).expect(404);
    });
  });

  describe('cobrança do mês', () => {
    it('sai com o valor reajustado quando a vigência chegou ao mês da cobrança', async () => {
      const contrato = await criarContrato();
      await http()
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: 10, indice: 'IPCA', vigenciaEm: PRIMEIRO_DIA })
        .expect(201);

      await http().post(`${BASE}/gerar-cobrancas-mes`).expect(200);

      expect(await prisma.contaReceber.count({ where: { valor: 1100 } })).toBe(1);
    });

    it('mantém o valor anterior enquanto a vigência é de um mês futuro', async () => {
      const contrato = await criarContrato();
      const proximoMes = somarMeses(PRIMEIRO_DIA, 1);
      await http()
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: 10, indice: 'IPCA', vigenciaEm: proximoMes })
        .expect(201);

      await http().post(`${BASE}/gerar-cobrancas-mes`).expect(200);

      expect(await prisma.contaReceber.count({ where: { valor: 1000 } })).toBe(1);
      expect(await prisma.contaReceber.count({ where: { valor: 1100 } })).toBe(0);
    });
  });

  describe('contrato com periodicidade', () => {
    it('cria e edita calculando a próxima data a partir da data-base', async () => {
      const sku = await prisma.skuCoworking.create({
        data: {
          codigo: 'LOC-MES',
          nome: 'Sala mensal',
          categoria: 'LOCACAO_MENSAL',
          unidade: 'MES',
        },
      });
      const corpo = {
        modalidade: 'MENSAL',
        salaId,
        skuId: sku.id,
        locatarioTipo: 'PROFISSIONAL',
        locatarioId: profissionalId,
        valorUnitario: 1000,
        indiceReajuste: 'IGPM',
        periodicidadeMeses: 12,
        dataBaseReajuste: '2026-03-15',
        dataInicio: '2026-01-10',
      };
      const criado = contratoSalaSchema.parse(
        (await http().post(BASE).send(corpo).expect(201)).body,
      );
      expect(criado).toMatchObject({
        periodicidadeMeses: 12,
        dataBaseReajuste: '2026-03-15',
        proximoReajusteEm: '2027-03-15',
      });

      const semBase = contratoSalaSchema.parse(
        (
          await http()
            .patch(`${BASE}/${criado.id}`)
            .send({ ...corpo, dataBaseReajuste: null, periodicidadeMeses: 6 })
            .expect(200)
        ).body,
      );
      expect(semBase).toMatchObject({
        dataBaseReajuste: '2026-01-10',
        proximoReajusteEm: '2026-07-10',
      });

      const semIndice = contratoSalaSchema.parse(
        (
          await http()
            .patch(`${BASE}/${criado.id}`)
            .send({ ...corpo, indiceReajuste: 'NENHUM' })
            .expect(200)
        ).body,
      );
      expect(semIndice.proximoReajusteEm).toBeNull();

      await http()
        .post(BASE)
        .send({ ...corpo, periodicidadeMeses: 0 })
        .expect(400);
      await http()
        .post(BASE)
        .send({ ...corpo, dataBaseReajuste: '2025-12-31' })
        .expect(400);
    });
  });

  describe('alertas e aviso de 30 dias', () => {
    it('lista só os contratos ativos com reajuste em até 30 dias', async () => {
      const hoje = hojeEmSaoPaulo();
      const dentro = await criarContrato({
        proximoReajusteEm: new Date(`${somarDiasIso(hoje, 30)}T00:00:00Z`),
      });
      await criarContrato({ proximoReajusteEm: new Date(`${somarDiasIso(hoje, 31)}T00:00:00Z`) });
      await criarContrato({
        proximoReajusteEm: new Date(`${somarDiasIso(hoje, 5)}T00:00:00Z`),
        status: 'CANCELADO',
      });

      const alertas = await app.get(ContratosSalaReajusteService).alertas();
      expect(alertas).toHaveLength(1);
      expect(contratoReajusteAlertaSchema.parse(alertas[0])).toMatchObject({
        contratoId: dentro.id,
        diasRestantes: 30,
        locatarioNome: 'Dr. Reajuste Teste',
      });
    });
  });

  describe('aviso de 30 dias por WhatsApp', () => {
    const emDias = (dias: number) => new Date(`${somarDiasIso(hojeEmSaoPaulo(), dias)}T00:00:00Z`);

    async function prepararCanal() {
      await prisma.profissional.update({
        where: { id: profissionalId },
        data: { telefone: '65999990001' },
      });
      await prisma.canalWhatsapp.create({
        data: { nome: 'Recepção', numero: '5565999990000', status: 'CONECTADO' },
      });
    }

    it('avisa o profissional uma única vez e audita', async () => {
      await prepararCanal();
      const contrato = await criarContrato({ proximoReajusteEm: emDias(10) });
      const avisos = app.get(ContratosSalaReajusteAvisoService);

      expect(await avisos.avisarDevidos()).toBe(1);
      expect(await avisos.avisarDevidos()).toBe(0);

      const mensagens = await prisma.mensagemWhatsapp.findMany();
      expect(mensagens).toHaveLength(1);
      expect(mensagens[0]).toMatchObject({ status: 'PENDENTE', direcao: 'ENVIADA' });
      expect(mensagens[0]?.conteudo).toContain('Sala 30');
      expect(mensagens[0]?.conteudo).toContain('em 10 dia(s)');
      const atual = await prisma.contratoSala.findUniqueOrThrow({ where: { id: contrato.id } });
      expect(atual.avisoReajusteDe).toEqual(contrato.proximoReajusteEm);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ContratoSala',
        entityId: contrato.id,
      });
    });

    it('sem canal conectado ou sem telefone não envia nem marca o contrato', async () => {
      const contrato = await criarContrato({ proximoReajusteEm: emDias(10) });
      const avisos = app.get(ContratosSalaReajusteAvisoService);

      expect(await avisos.avisarDevidos()).toBe(0);
      await prepararCanal();
      await prisma.canalWhatsapp.updateMany({ data: { status: 'DESCONECTADO' } });
      expect(await avisos.avisarDevidos()).toBe(0);

      expect(await prisma.mensagemWhatsapp.count()).toBe(0);
      const atual = await prisma.contratoSala.findUniqueOrThrow({ where: { id: contrato.id } });
      expect(atual.avisoReajusteDe).toBeNull();
    });

    it('zera o aviso ao aplicar o reajuste (a próxima data fica a 12 meses)', async () => {
      await prepararCanal();
      const contrato = await criarContrato({ proximoReajusteEm: emDias(10) });
      const avisos = app.get(ContratosSalaReajusteAvisoService);
      await avisos.avisarDevidos();

      await http()
        .post(`${BASE}/${contrato.id}/reajustes`)
        .send({ percentual: 5, indice: 'IPCA', vigenciaEm: somarDiasIso(hojeEmSaoPaulo(), 10) })
        .expect(201);
      const atual = await prisma.contratoSala.findUniqueOrThrow({ where: { id: contrato.id } });
      expect(atual.avisoReajusteDe).toBeNull();
      expect(await avisos.avisarDevidos()).toBe(0);
    });
  });
});
