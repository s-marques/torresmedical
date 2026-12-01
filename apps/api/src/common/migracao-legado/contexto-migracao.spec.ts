import { ContextoMigracao, type ClientePrisma } from './contexto-migracao';
import { MigracaoLegadoService } from './migracao-legado.service';
import type { PrismaService } from '../prisma/prisma.service';

const ENTIDADES = [{ nome: 'origens', modelo: 'origemCliente' }];
const AGORA = new Date('2026-12-01T12:00:00.000Z');

function criarContexto(modelo: unknown = {}) {
  const tx = {
    migracaoLegadoId: {
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
    },
    origemCliente: modelo,
  };
  return { tx, ctx: new ContextoMigracao(tx as unknown as ClientePrisma, ENTIDADES, () => AGORA) };
}

describe('ContextoMigracao', () => {
  it('rejeita entidade não registrada', async () => {
    const { ctx } = criarContexto();
    await expect(ctx.upsertPorLegadoId('x', 1, {})).rejects.toMatchObject({
      codigo: 'ENTIDADE_DESCONHECIDA',
    });
    await expect(ctx.resolverNovoId('x', 1)).rejects.toMatchObject({
      codigo: 'ENTIDADE_DESCONHECIDA',
    });
  });

  it('rejeita modelo do Prisma inexistente', async () => {
    const { ctx } = criarContexto(undefined);
    await expect(ctx.upsertPorLegadoId('origens', 1, {})).rejects.toMatchObject({
      codigo: 'MODELO_INEXISTENTE',
    });
  });

  it.each([1.5, Number.NaN, 2 ** 60])('rejeita id do legado inválido %p', async (id) => {
    const { ctx } = criarContexto({ create: jest.fn() });
    await expect(ctx.upsertPorLegadoId('origens', id, {})).rejects.toMatchObject({
      codigo: 'LEGADO_ID_INVALIDO',
    });
  });

  it('resolverNovoIdOpcional devolve null para FK nula sem consultar o banco', async () => {
    const { ctx, tx } = criarContexto();
    await expect(ctx.resolverNovoIdOpcional('origens', null)).resolves.toBeNull();
    await expect(ctx.resolverNovoIdOpcional('origens', undefined)).resolves.toBeNull();
    expect(tx.migracaoLegadoId.findUnique).not.toHaveBeenCalled();
  });

  it('resolverNovoId devolve o uuid do de-para', async () => {
    const { ctx, tx } = criarContexto();
    tx.migracaoLegadoId.findUnique.mockResolvedValue({ novoId: 'uuid-1' });
    await expect(ctx.resolverNovoId('origens', 7)).resolves.toBe('uuid-1');
    expect(tx.migracaoLegadoId.findUnique).toHaveBeenCalledWith({
      where: { entidade_legadoId: { entidade: 'origens', legadoId: 7n } },
    });
  });

  it('conferirData avisa só fora da janela e ignora nulo', () => {
    const { ctx } = criarContexto();
    ctx.conferirData('origens', 1, 'a', null);
    ctx.conferirData('origens', 2, 'a', new Date('2026-06-29T15:00:00Z'));
    ctx.conferirData('origens', 3, 'a', new Date('1981-07-17T11:00:00Z'));
    ctx.conferirData('origens', 4, 'a', new Date('2032-01-01T00:00:00Z'));
    expect(ctx.avisos.map((a) => a.legadoId)).toEqual(['3', '4']);
  });
});

describe('MigracaoLegadoService', () => {
  it('rejeita plano inválido antes de abrir transação', async () => {
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const service = new MigracaoLegadoService(prisma);
    await expect(
      service.executar({ entidades: [{ nome: 'a', modelo: 'a', dependeDe: ['b'] }] }, jest.fn()),
    ).rejects.toMatchObject({ codigo: 'DEPENDENCIA_DESCONHECIDA' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
