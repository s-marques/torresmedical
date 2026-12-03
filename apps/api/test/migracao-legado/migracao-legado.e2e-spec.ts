import { Test } from '@nestjs/testing';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import { MigracaoLegadoService } from '../../src/common/migracao-legado/migracao-legado.service';
import type { EntidadeLegado } from '../../src/common/migracao-legado/plano-de-carga';
import { converterTimestampLegado } from '../../src/common/migracao-legado/datas-legado';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { truncateAll } from '../utils/database';

const ENTIDADES: EntidadeLegado[] = [
  { nome: 'pacientes', modelo: 'paciente', dependeDe: ['origens'] },
  { nome: 'origens', modelo: 'origemCliente' },
];

/** Linhas fictícias do "legado": o banco restaurado não está disponível no CI. */
const ORIGENS = [
  { id: 1, nome: 'Indicação' },
  { id: 2, nome: 'Instagram' },
];
const PACIENTES = [
  { id: 10, nome: 'Paciente Teste Um', origemId: 1, criadoEm: '2018-01-10 10:00:00' },
  { id: 11, nome: 'Paciente Teste Dois', origemId: 2, criadoEm: '2026-11-30 09:00:00' },
  { id: 12, nome: 'Paciente Teste Três', origemId: null, criadoEm: '1968-12-28 15:00:00' },
];

describe('MigracaoLegadoService (e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;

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
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function carregar(dryRun = false, nomeSufixo = '') {
    return service.executar(
      { entidades: ENTIDADES, dryRun, contagensLegado: { origens: 2, pacientes: 3 } },
      async (ctx, ordem) => {
        expect(ordem.map((e) => e.nome)).toEqual(['origens', 'pacientes']);
        for (const o of ORIGENS) {
          await ctx.upsertPorLegadoId('origens', o.id, {
            nome: o.nome + nomeSufixo,
            codigo: `ORIGEM_${o.id}`,
            ordem: o.id,
          });
        }
        for (const p of PACIENTES) {
          const criadoEm = converterTimestampLegado(p.criadoEm);
          ctx.conferirData('pacientes', p.id, 'created_at', criadoEm);
          await ctx.upsertPorLegadoId('pacientes', p.id, {
            nome: p.nome + nomeSufixo,
            origemClienteId: await ctx.resolverNovoIdOpcional('origens', p.origemId),
            createdAt: criadoEm,
          });
        }
      },
    );
  }

  it('grava o de-para, resolve as FKs e preserva created_at em UTC', async () => {
    const relatorio = await carregar();

    expect(relatorio.contagens).toEqual({
      origens: { criados: 2, atualizados: 0, inalterados: 0, vinculados: 0, recusados: 0 },
      pacientes: { criados: 3, atualizados: 0, inalterados: 0, vinculados: 0, recusados: 0 },
    });
    const deParas = await prisma.migracaoLegadoId.findMany({ where: { entidade: 'pacientes' } });
    expect(deParas).toHaveLength(3);
    expect(deParas[0]?.novoModelo).toBe('paciente');

    const origem1 = await prisma.migracaoLegadoId.findUniqueOrThrow({
      where: { entidade_legadoId: { entidade: 'origens', legadoId: 1n } },
    });
    const paciente10 = await prisma.migracaoLegadoId.findUniqueOrThrow({
      where: { entidade_legadoId: { entidade: 'pacientes', legadoId: 10n } },
    });
    const paciente = await prisma.paciente.findUniqueOrThrow({ where: { id: paciente10.novoId } });
    expect(paciente.origemClienteId).toBe(origem1.novoId);
    // 2018-01-10 10:00 em São Paulo (horário de verão, -02:00).
    expect(paciente.createdAt.toISOString()).toBe('2018-01-10T12:00:00.000Z');
  });

  it('reexecutar a migração não duplica nenhum registro (2 execuções)', async () => {
    await carregar();
    const antes = await prisma.paciente.findMany({ select: { id: true }, orderBy: { id: 'asc' } });

    const segunda = await carregar(false, ' (revisado)');

    expect(segunda.contagens).toEqual({
      origens: { criados: 0, atualizados: 2, inalterados: 0, vinculados: 0, recusados: 0 },
      pacientes: { criados: 0, atualizados: 3, inalterados: 0, vinculados: 0, recusados: 0 },
    });
    expect(await prisma.migracaoLegadoId.count()).toBe(5);
    expect(await prisma.paciente.count()).toBe(3);
    expect(await prisma.origemCliente.count()).toBe(2);
    expect(
      await prisma.paciente.findMany({ select: { id: true }, orderBy: { id: 'asc' } }),
    ).toEqual(antes);
    expect(await prisma.paciente.count({ where: { nome: { endsWith: '(revisado)' } } })).toBe(3);
  });

  it('reexecutar sem mudança não regrava nem audita de novo (#178)', async () => {
    await carregar();
    const auditados = await prisma.auditLog.count();
    expect(auditados).toBe(5);

    const segunda = await carregar();

    expect(segunda.contagens.pacientes).toMatchObject({ atualizados: 0, inalterados: 3 });
    expect(await prisma.auditLog.count()).toBe(auditados);
  });

  it('dry-run devolve o relatório sem gravar nada', async () => {
    const relatorio = await carregar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.pacientes).toMatchObject({ criados: 3, atualizados: 0 });
    expect(await prisma.migracaoLegadoId.count()).toBe(0);
    expect(await prisma.paciente.count()).toBe(0);
    expect(await prisma.origemCliente.count()).toBe(0);
  });

  it('relatório de reconciliação compara legado × novo e avisa de datas implausíveis', async () => {
    const relatorio = await carregar();

    expect(relatorio.reconciliacao).toEqual([
      { entidade: 'origens', legado: 2, novo: 2, recusados: 0, diferenca: 0, naoExplicado: 0 },
      { entidade: 'pacientes', legado: 3, novo: 3, recusados: 0, diferenca: 0, naoExplicado: 0 },
    ]);
    expect(relatorio.avisos).toEqual([
      expect.objectContaining({ entidade: 'pacientes', legadoId: '12' }),
    ]);
  });

  it('erro no meio da carga desfaz tudo', async () => {
    await expect(
      service.executar({ entidades: ENTIDADES }, async (ctx) => {
        await ctx.upsertPorLegadoId('origens', 1, { nome: 'X', codigo: 'X', ordem: 1 });
        await ctx.resolverNovoId('origens', 999);
      }),
    ).rejects.toMatchObject({ codigo: 'DEPENDENCIA_NAO_MIGRADA' });
    expect(await prisma.origemCliente.count()).toBe(0);
    expect(await prisma.migracaoLegadoId.count()).toBe(0);
  });

  it('recria o registro quando o novo foi apagado e o de-para ficou órfão', async () => {
    await carregar();
    const origem = await prisma.migracaoLegadoId.findUniqueOrThrow({
      where: { entidade_legadoId: { entidade: 'origens', legadoId: 2n } },
    });
    await prisma.paciente.deleteMany({ where: { origemClienteId: origem.novoId } });
    await prisma.origemCliente.delete({ where: { id: origem.novoId } });

    await service.executar({ entidades: ENTIDADES }, async (ctx) => {
      const r = await ctx.upsertPorLegadoId('origens', 2, {
        nome: 'Instagram',
        codigo: 'I',
        ordem: 2,
      });
      expect(r.acao).toBe('criado');
      expect(r.novoId).not.toBe(origem.novoId);
    });
    expect(await prisma.migracaoLegadoId.count({ where: { entidade: 'origens' } })).toBe(2);
  });

  it('aceita ids bigint do legado (audit_log, uso_ia) acima do limite de int', async () => {
    const grande = 9_000_000_000n;
    await service.executar({ entidades: ENTIDADES }, async (ctx) => {
      await ctx.upsertPorLegadoId('origens', grande, { nome: 'Grande', codigo: 'G', ordem: 9 });
      expect(await ctx.resolverNovoId('origens', grande)).toEqual(expect.any(String));
    });
  });
});
