import { Prisma } from '../../generated/prisma/client';
import {
  ContextoMigracao,
  entidadeDeAuditoria,
  mudou,
  type ClientePrisma,
} from './contexto-migracao';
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
    auditLog: { create: jest.fn() },
    origemCliente: modelo,
  };
  return { tx, ctx: new ContextoMigracao(tx as unknown as ClientePrisma, ENTIDADES, () => AGORA) };
}

describe('ContextoMigracao: auditoria, vínculo e recusas (#178)', () => {
  it('cria, grava o de-para e audita CREATE com o usuário system', async () => {
    const delegate = { create: jest.fn().mockResolvedValue({ id: 'n1', nome: 'X' }) };
    const { ctx, tx } = criarContexto(delegate);

    await expect(ctx.upsertPorLegadoId('origens', 1, { nome: 'X' })).resolves.toEqual({
      novoId: 'n1',
      acao: 'criado',
    });
    expect(tx.migracaoLegadoId.create).toHaveBeenCalledWith({
      data: { entidade: 'origens', legadoId: 1n, novoModelo: 'origemCliente', novoId: 'n1' },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'system',
        action: 'CREATE',
        entity: 'OrigemCliente',
        entityId: 'n1',
        before: Prisma.DbNull,
        after: { id: 'n1', nome: 'X' },
      }),
    });
    expect(ctx.contagens.get('origens')).toMatchObject({ criados: 1 });
  });

  it('atualiza e audita before/after quando algo mudou', async () => {
    const delegate = {
      findUnique: jest.fn().mockResolvedValue({ id: 'n1', nome: 'Antigo' }),
      update: jest.fn().mockResolvedValue({ id: 'n1', nome: 'Novo' }),
      create: jest.fn(),
    };
    const { ctx, tx } = criarContexto(delegate);
    tx.migracaoLegadoId.findUnique.mockResolvedValue({ id: 'dp1', novoId: 'n1' });

    await expect(ctx.upsertPorLegadoId('origens', '1', { nome: 'Novo' })).resolves.toMatchObject({
      acao: 'atualizado',
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'UPDATE',
        before: { id: 'n1', nome: 'Antigo' },
        after: { id: 'n1', nome: 'Novo' },
      }),
    });
  });

  it('não regrava nem audita o registro sem mudança', async () => {
    const delegate = {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'n1', valor: new Prisma.Decimal('290'), nome: 'Igual' }),
      update: jest.fn(),
      create: jest.fn(),
    };
    const { ctx, tx } = criarContexto(delegate);
    tx.migracaoLegadoId.findUnique.mockResolvedValue({ id: 'dp1', novoId: 'n1' });

    await expect(
      ctx.upsertPorLegadoId('origens', 1, { nome: 'Igual', valor: '290.00' }),
    ).resolves.toEqual({ novoId: 'n1', acao: 'inalterado' });
    expect(delegate.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(ctx.contagens.get('origens')).toMatchObject({ inalterados: 1 });
  });

  it('vincular grava só o de-para (novo, religado ou repetido) e conta vinculados', async () => {
    const { ctx, tx } = criarContexto({ create: jest.fn() });

    await ctx.vincular('origens', 1, 'existente');
    expect(tx.migracaoLegadoId.create).toHaveBeenCalledWith({
      data: { entidade: 'origens', legadoId: 1n, novoModelo: 'origemCliente', novoId: 'existente' },
    });

    tx.migracaoLegadoId.findUnique.mockResolvedValue({ id: 'dp1', novoId: 'existente' });
    await ctx.vincular('origens', 1, 'existente');
    expect(tx.migracaoLegadoId.update).toHaveBeenLastCalledWith({
      where: { id: 'dp1' },
      data: { migradoEm: AGORA },
    });

    await ctx.vincular('origens', 1, 'outro');
    expect(tx.migracaoLegadoId.update).toHaveBeenLastCalledWith({
      where: { id: 'dp1' },
      data: { novoId: 'outro', novoModelo: 'origemCliente', migradoEm: AGORA },
    });
    expect(ctx.contagens.get('origens')).toMatchObject({ vinculados: 3 });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('recusas entram na reconciliação e explicam a diferença', async () => {
    const { ctx, tx } = criarContexto();
    tx.migracaoLegadoId.count.mockResolvedValue(8);
    ctx.recusar('origens', 9, 'SEM_NOME');
    ctx.recusar('origens', 10, 'SEM_NOME');
    ctx.avisar('origens', 3, 'AVISO');

    await expect(ctx.reconciliar({ origens: 10 })).resolves.toEqual([
      { entidade: 'origens', legado: 10, novo: 8, recusados: 2, diferenca: 2, naoExplicado: 0 },
    ]);
    expect(ctx.recusas).toEqual([
      { entidade: 'origens', legadoId: '9', motivo: 'SEM_NOME' },
      { entidade: 'origens', legadoId: '10', motivo: 'SEM_NOME' },
    ]);
    expect(ctx.avisos).toEqual([{ entidade: 'origens', legadoId: '3', mensagem: 'AVISO' }]);
    expect(() => ctx.recusar('x', 1, 'M')).toThrow('Entidade não registrada');
  });

  it('criarAuditado cria fora do de-para e audita', async () => {
    const { ctx, tx } = criarContexto();
    (tx as unknown as Record<string, unknown>).especialidade = {
      create: jest.fn().mockResolvedValue({ id: 'e1' }),
    };
    await expect(
      ctx.criarAuditado('especialidade', 'Especialidade', { nome: 'A' }),
    ).resolves.toEqual({ id: 'e1' });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entity: 'Especialidade', entityId: 'e1' }),
    });
  });

  it('novoIdSeMigrado devolve null sem de-para', async () => {
    const { ctx } = criarContexto();
    await expect(ctx.novoIdSeMigrado('origens', 5)).resolves.toBeNull();
    await expect(ctx.resolverNovoId('origens', 5)).rejects.toMatchObject({
      codigo: 'DEPENDENCIA_NAO_MIGRADA',
    });
  });

  it.each(['abc', '-1', ''])('rejeita id texto inválido %p', async (id) => {
    const { ctx } = criarContexto();
    await expect(ctx.novoIdSeMigrado('origens', id)).rejects.toMatchObject({
      codigo: 'LEGADO_ID_INVALIDO',
    });
  });

  it('entidadeDeAuditoria usa o nome informado ou o model em PascalCase', () => {
    expect(entidadeDeAuditoria({ nome: 'a', modelo: 'servicoProfissional' })).toBe(
      'ServicoProfissional',
    );
    expect(entidadeDeAuditoria({ nome: 'a', modelo: 'x', auditoria: 'Y' })).toBe('Y');
  });

  it('mudou compara datas, decimais e nulos pelo valor', () => {
    const gravado = { d: new Date('2020-01-01T00:00:00Z'), v: new Prisma.Decimal('10.5'), n: null };
    expect(mudou(gravado, { d: new Date('2020-01-01T00:00:00Z'), v: '10.50', n: null })).toBe(
      false,
    );
    expect(mudou(gravado, { n: 'x' })).toBe(true);
    expect(mudou(gravado, { v: '10.6' })).toBe(true);
    expect(mudou(null, { a: 1 })).toBe(true);
  });

  it('mudou ignora a ordem das chaves de JSON (o jsonb reordena)', () => {
    const gravado = { j: { regras: [{ valor: 1, campo: 'x' }], operador: 'AND' } };
    expect(mudou(gravado, { j: { operador: 'AND', regras: [{ campo: 'x', valor: 1 }] } })).toBe(
      false,
    );
    expect(mudou(gravado, { j: { operador: 'OR', regras: [{ campo: 'x', valor: 1 }] } })).toBe(
      true,
    );
  });
});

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

describe('ContextoMigracao: leitura entre domínios (#178)', () => {
  it('lê o de-para de uma entidade de outro domínio sem exigir que esteja registrada', async () => {
    const { ctx, tx } = criarContexto();
    tx.migracaoLegadoId.findUnique.mockResolvedValueOnce({ novoId: 'p1' });

    await expect(ctx.idDeOutroDominio('clientes', 7)).resolves.toBe('p1');
    await expect(ctx.idDeOutroDominio('clientes', 8)).resolves.toBeNull();
    expect(tx.migracaoLegadoId.findUnique).toHaveBeenCalledWith({
      where: { entidade_legadoId: { entidade: 'clientes', legadoId: 7n } },
    });
  });

  it('para com DOMINIO_PRE_REQUISITO quando o domínio anterior não rodou', async () => {
    const { ctx, tx } = criarContexto();
    tx.migracaoLegadoId.count.mockResolvedValueOnce(3).mockResolvedValueOnce(0);

    await expect(
      ctx.exigirDominio('cadastros', ['clientes', 'profissionais']),
    ).rejects.toMatchObject({
      codigo: 'DOMINIO_PRE_REQUISITO',
      message: 'Rode o domínio cadastros antes (sem de-para de profissionais)',
    });
    tx.migracaoLegadoId.count.mockResolvedValue(1);
    await expect(ctx.exigirDominio('cadastros', ['clientes'])).resolves.toBeUndefined();
  });
});
