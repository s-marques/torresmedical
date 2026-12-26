import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { applySeed } from '../../prisma/seed-data';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

const BASE = '/api/comercial-atendimento/negocios';
const MIGRATIONS = join(__dirname, '../../prisma/migrations');

const sqlDe = (migration: string) =>
  readFileSync(join(MIGRATIONS, migration, 'migration.sql'), 'utf8');

/** O `TRUNCATE` dos testes apaga os dados das migrations: recria as origens como numa instalação. */
const ORIGENS_DA_MIGRATION = /INSERT INTO "origens_cliente"[^;]+;/.exec(
  sqlDe('20261224144525_adicionar_ficha_lead_negocio'),
)?.[0] as string;
const UNIFICAR = sqlDe('20261225120000_unificar_origem_indicacao');

describe('Origem "Indicação" única (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  const indicacoes = () =>
    prisma.origemCliente.findMany({ where: { codigo: 'indicacao', deletedAt: null } });

  const criarIndicacao = (createdAt: string, dados: { ativa?: boolean } = {}) =>
    prisma.origemCliente.create({
      data: {
        nome: 'Indicação',
        codigo: 'indicacao',
        ordem: 1,
        createdAt: new Date(createdAt),
        ...dados,
      },
    });

  it('instalação nova: migrations e seed deixam uma só, e "Indicado por" é obrigatório', async () => {
    await prisma.$executeRawUnsafe(ORIGENS_DA_MIGRATION);

    await applySeed(prisma, 'senha-do-seed-1');
    await applySeed(prisma, 'senha-do-seed-1');

    const [indicacao, ...repetidas] = await indicacoes();
    expect(repetidas).toEqual([]);
    const origens = await prisma.origemCliente.findMany({ orderBy: { ordem: 'asc' } });
    expect(origens.map((o) => [o.ordem, o.nome])).toEqual([
      [1, 'Indicação'],
      [2, 'Prospecção ativa'],
      [3, 'Google'],
      [4, 'Instagram'],
      [5, 'Facebook'],
      [6, 'Site'],
    ]);
    // Os negócios do seed apontam para a origem que ficou.
    expect(
      await prisma.negocio.count({ where: { origemClienteId: indicacao?.id } }),
    ).toBeGreaterThan(0);

    const usuario = await criarUsuarioTeste(app, {
      permissoes: ['comercial-atendimento.negocios.ver', 'comercial-atendimento.negocios.criar'],
    });
    const estagio = await prisma.estagioPipeline.findFirstOrThrow();
    const res = await comUsuario(app, usuario)
      .post(BASE)
      .send({
        titulo: 'Sala fictícia',
        pipelineId: estagio.pipelineId,
        estagioId: estagio.id,
        responsavelId: usuario.id,
        origemClienteId: indicacao?.id,
        proximaAcao: {
          titulo: 'Retornar contato',
          data: '2099-01-10',
          hora: '09:00',
          responsavelId: usuario.id,
        },
      })
      .expect(400);
    expect(res.body.code).toBe('INDICADO_POR_OBRIGATORIO');
  });

  it('migration: unifica a base duplicada, reaponta os registros e audita', async () => {
    const mantida = await criarIndicacao('2026-01-01');
    const repetida = await criarIndicacao('2026-02-01');
    const paciente = await prisma.paciente.create({
      data: { nome: 'Paciente Fictício', origemClienteId: repetida.id },
    });
    const pipeline = await prisma.pipeline.create({ data: { nome: 'Pipeline', ordem: 1 } });
    const estagio = await prisma.estagioPipeline.create({
      data: { pipelineId: pipeline.id, nome: 'Contato', cor: '#3b82f6', ordem: 1 },
    });
    const negocio = await prisma.negocio.create({
      data: {
        titulo: 'Sala fictícia',
        pipelineId: pipeline.id,
        estagioId: estagio.id,
        origemClienteId: repetida.id,
      },
    });

    await prisma.$executeRawUnsafe(UNIFICAR);
    await prisma.$executeRawUnsafe(UNIFICAR);

    expect((await indicacoes()).map((o) => o.id)).toEqual([mantida.id]);
    const atual = { origemClienteId: mantida.id };
    expect(await prisma.paciente.findUnique({ where: { id: paciente.id } })).toMatchObject(atual);
    expect(await prisma.negocio.findUnique({ where: { id: negocio.id } })).toMatchObject(atual);
    const registros = await prisma.auditLog.findMany({ orderBy: { entity: 'asc' } });
    expect(registros).toMatchObject([
      { entity: 'Negocio', entityId: negocio.id, action: 'UPDATE', userId: 'system', after: atual },
      { entity: 'OrigemCliente', entityId: repetida.id, action: 'DELETE', userId: 'system' },
      {
        entity: 'Paciente',
        entityId: paciente.id,
        action: 'UPDATE',
        before: { origemClienteId: repetida.id },
        after: atual,
      },
    ]);
  });

  it('migration: mantém a origem ativa, mesmo que mais nova', async () => {
    await criarIndicacao('2026-01-01', { ativa: false });
    const ativa = await criarIndicacao('2026-02-01');

    await prisma.$executeRawUnsafe(UNIFICAR);

    expect((await indicacoes()).map((o) => o.id)).toEqual([ativa.id]);
  });

  it('migration: sem duplicata, não altera nem audita', async () => {
    const unica = await criarIndicacao('2026-01-01');

    await prisma.$executeRawUnsafe(UNIFICAR);

    expect(await indicacoes()).toEqual([unica]);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
