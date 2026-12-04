import { Test } from '@nestjs/testing';
import { ENTIDADES_CONFIGURACOES } from '../../src/common/migracao-legado/carga-configuracoes';
import { executarDominio } from '../../src/common/migracao-legado/dominios-migracao';
import type { FonteLegado } from '../../src/common/migracao-legado/fonte-legado';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import {
  MigracaoLegadoService,
  type RelatorioMigracao,
} from '../../src/common/migracao-legado/migracao-legado.service';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { SYSTEM_USER_ID } from '../../src/common/audit/audit.constants';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

type Linha = Record<string, unknown>;

function horario(id: number, diaSemana: number, parcial: Linha = {}): Linha {
  return {
    id,
    dia_semana: diaSemana,
    hora_inicio_1: '08:00:00',
    hora_fim_1: '12:00:00',
    hora_inicio_2: '13:00:00',
    hora_fim_2: '18:00:00',
    ativo: true,
    created_at: '2026-06-01 09:00:00',
    updated_at: null,
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  horarios_funcionamento: [
    horario(1, 0, { ativo: false }),
    horario(2, 1),
    // Dia já configurado no sistema novo: só é vinculado.
    horario(3, 2),
    horario(4, 6, { hora_inicio_2: null, hora_fim_2: null }),
    horario(5, 3, { hora_fim_1: '07:00:00' }),
  ],
  knowledge_base: [
    {
      id: 1,
      profissional_id: 7,
      categoria: 'orientacao',
      titulo: 'Orientação fictícia',
      conteudo: 'Passo 1\nPasso 2',
      ativo: true,
      created_at: new Date('2026-06-01T12:00:00Z'),
      updated_at: new Date('2026-06-02T12:00:00Z'),
    },
    {
      id: 2,
      profissional_id: 999,
      categoria: 'outra',
      titulo: 'Documento geral',
      conteudo: 'Texto',
      ativo: false,
      created_at: new Date('2026-06-01T12:00:00Z'),
      updated_at: null,
    },
    {
      id: 3,
      profissional_id: null,
      categoria: 'geral',
      titulo: 'Sem conteúdo',
      conteudo: ' ',
      ativo: true,
      created_at: null,
      updated_at: null,
    },
  ],
  instrucoes_extras: [
    {
      id: 1,
      titulo: 'Instrução fictícia',
      conteudo: 'Responda com cordialidade.',
      ativo: true,
      created_at: '2026-06-01 09:00:00',
      updated_at: null,
    },
    {
      id: 2,
      titulo: 'instrução existente',
      conteudo: 'Outro texto',
      ativo: true,
      created_at: null,
      updated_at: null,
    },
    { id: 3, titulo: '', conteudo: 'Sem título', ativo: true, created_at: null, updated_at: null },
  ],
  agente_bypass_telefones: [
    {
      id: 1,
      telefone: '(65) 90000-0001',
      nome: 'Contato fictício',
      cargo: '',
      ativo: false,
      created_at: new Date('2026-06-01T12:00:00Z'),
      updated_at: null,
    },
    {
      id: 2,
      telefone: '65900000002',
      nome: '',
      cargo: '',
      ativo: true,
      created_at: null,
      updated_at: null,
    },
    {
      id: 3,
      telefone: '123',
      nome: '',
      cargo: '',
      ativo: true,
      created_at: null,
      updated_at: null,
    },
  ],
};

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga das configurações do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let empresaId: string;
  let profissionalId: string;
  let horarioExistente: string;
  let instrucaoExistente: string;
  let bypassExistente: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, MigracaoLegadoModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    service = moduleRef.get(MigracaoLegadoService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    empresaId = (
      await prisma.empresa.create({
        data: { nome: 'Clínica Fictícia', documento: '11222333000181' },
      })
    ).id;
    // Domínio `cadastros` já rodou: o profissional 7 do legado está no de-para.
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Profissional Fictício' } }))
      .id;
    await prisma.migracaoLegadoId.create({
      data: {
        entidade: 'profissionais',
        legadoId: 7n,
        novoModelo: 'profissional',
        novoId: profissionalId,
      },
    });
    horarioExistente = (
      await prisma.horarioFuncionamento.create({
        data: { empresaId, diaSemana: 2, abre: '09:00', fecha: '17:00' },
      })
    ).id;
    instrucaoExistente = (
      await prisma.agenteInstrucaoExtra.create({
        data: { titulo: 'Instrução existente', descricao: 'Cadastrada no novo' },
      })
    ).id;
    bypassExistente = (
      await prisma.bypassAgente.create({ data: { telefone: '5565900000002', nome: 'Existente' } })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'configuracoes', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem empresa cadastrada, para e não grava nada', async () => {
    await prisma.empresa.deleteMany();
    await expect(migrar()).rejects.toMatchObject({ codigo: 'EMPRESA_INEXISTENTE' });
    expect(await prisma.documentoConhecimento.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas e os avisos', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_CONFIGURACOES.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual([
      'agente_bypass_telefones#3:TELEFONE_INVALIDO',
      'horarios_funcionamento#5:HORARIO_INVALIDO',
      'instrucoes_extras#3:SEM_TITULO',
      'knowledge_base#3:SEM_CONTEUDO',
    ]);
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      ['knowledge_base#2:CATEGORIA_DESCONHECIDA', 'knowledge_base#2:PROFISSIONAL_NAO_MIGRADO'],
    );
    expect(relatorio.contagens.horarios_funcionamento).toMatchObject({ criados: 3, vinculados: 1 });
    expect(relatorio.contagens.instrucoes_extras).toMatchObject({ criados: 1, vinculados: 1 });
    expect(relatorio.contagens.agente_bypass_telefones).toMatchObject({
      criados: 1,
      vinculados: 1,
    });
  });

  it('horário: turnos viram abertura, fechamento e pausa; inativo fica fechado', async () => {
    await migrar();

    const dias = await prisma.horarioFuncionamento.findMany({
      where: { empresaId },
      include: { intervalos: true },
      orderBy: { diaSemana: 'asc' },
    });
    expect(
      dias.map((d) => ({
        dia: d.diaSemana,
        fechado: d.fechado,
        abre: d.abre,
        fecha: d.fecha,
        pausas: d.intervalos.map((i) => `${i.inicio}-${i.fim}`),
      })),
    ).toEqual([
      { dia: 0, fechado: true, abre: null, fecha: null, pausas: [] },
      { dia: 1, fechado: false, abre: '08:00', fecha: '18:00', pausas: ['12:00-13:00'] },
      // Configurado no novo: não muda.
      { dia: 2, fechado: false, abre: '09:00', fecha: '17:00', pausas: [] },
      { dia: 6, fechado: false, abre: '08:00', fecha: '12:00', pausas: [] },
    ]);
    expect(await novoId('horarios_funcionamento', 3)).toBe(horarioExistente);
    const segunda = await novoId('horarios_funcionamento', 2);
    expect(dias[1]?.createdAt.toISOString()).toBe('2026-06-01T12:00:00.000Z');
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'HorarioFuncionamento',
      entityId: segunda,
      userId: SYSTEM_USER_ID,
    });
    await expectAudit(prisma, {
      action: 'UPDATE',
      entity: 'HorarioFuncionamento',
      entityId: segunda,
      userId: SYSTEM_USER_ID,
    });
  });

  it('base de conhecimento, instruções extras e bypass do agente', async () => {
    await migrar();

    const orientacao = await prisma.documentoConhecimento.findUniqueOrThrow({
      where: { id: await novoId('knowledge_base', 1) },
    });
    expect(orientacao).toMatchObject({
      titulo: 'Orientação fictícia',
      categoria: 'Orientação',
      conteudo: 'Passo 1\nPasso 2',
      profissionalId,
      indexadoEm: new Date('2026-06-02T12:00:00Z'),
      deletedAt: null,
    });
    const inativo = await prisma.documentoConhecimento.findUniqueOrThrow({
      where: { id: await novoId('knowledge_base', 2) },
    });
    expect(inativo).toMatchObject({
      categoria: 'Geral',
      profissionalId: null,
      indexadoEm: null,
      deletedAt: new Date('2026-06-01T12:00:00Z'),
    });

    expect(await novoId('instrucoes_extras', 2)).toBe(instrucaoExistente);
    const instrucao = await prisma.agenteInstrucaoExtra.findUniqueOrThrow({
      where: { id: await novoId('instrucoes_extras', 1) },
    });
    expect(instrucao).toMatchObject({
      titulo: 'Instrução fictícia',
      descricao: 'Responda com cordialidade.',
      ativo: true,
    });
    const existente = await prisma.agenteInstrucaoExtra.findUniqueOrThrow({
      where: { id: instrucaoExistente },
    });
    expect(existente.descricao).toBe('Cadastrada no novo');

    expect(await novoId('agente_bypass_telefones', 2)).toBe(bypassExistente);
    const bypass = await prisma.bypassAgente.findUniqueOrThrow({
      where: { id: await novoId('agente_bypass_telefones', 1) },
    });
    expect(bypass).toMatchObject({
      telefone: '5565900000001',
      nome: 'Contato fictício',
      cargo: null,
      ativo: false,
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'BypassAgente',
      entityId: bypass.id,
      userId: SYSTEM_USER_ID,
    });
  });

  it('reexecutar não duplica nem regrava; o dry-run não grava nada', async () => {
    const dry = await migrar(true);
    expect(dry.dryRun).toBe(true);
    expect(await prisma.documentoConhecimento.count()).toBe(0);
    expect(await prisma.horarioFuncionamento.count()).toBe(1);

    await migrar();
    const auditorias = await prisma.auditLog.count();
    const segunda = await migrar();

    expect(segunda.contagens.horarios_funcionamento).toMatchObject({
      criados: 0,
      atualizados: 0,
      inalterados: 3,
      vinculados: 1,
    });
    expect(segunda.contagens.knowledge_base).toMatchObject({ criados: 0, inalterados: 2 });
    expect(segunda.contagens.instrucoes_extras).toMatchObject({ inalterados: 1, vinculados: 1 });
    expect(segunda.contagens.agente_bypass_telefones).toMatchObject({
      inalterados: 1,
      vinculados: 1,
    });
    expect(await prisma.auditLog.count()).toBe(auditorias);
    expect(await prisma.horarioIntervalo.count()).toBe(1);
    expect(await prisma.documentoConhecimento.count()).toBe(2);
  });
});
