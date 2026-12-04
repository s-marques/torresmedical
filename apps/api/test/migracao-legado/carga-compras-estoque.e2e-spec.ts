import { Test } from '@nestjs/testing';
import { MOTIVO_SALDO_INICIAL_LEGADO } from '@torres/shared';
import { ENTIDADES_COMPRAS_ESTOQUE } from '../../src/common/migracao-legado/carga-compras-estoque';
import { executarDominio } from '../../src/common/migracao-legado/dominios-migracao';
import type { FonteLegado } from '../../src/common/migracao-legado/fonte-legado';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import {
  MigracaoLegadoService,
  type RelatorioMigracao,
} from '../../src/common/migracao-legado/migracao-legado.service';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

type Linha = Record<string, unknown>;

function compra(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    fornecedor_id: 300,
    numero_nf: String(100 + id),
    serie_nf: '1',
    chave_nf: '',
    valor_frete: '0.00',
    valor_desconto: '0.00',
    valor_total: '50.00',
    data_emissao: null,
    data_entrada: '2026-06-01',
    status: 'recebida',
    observacoes: null,
    forma_pagamento: null,
    arquivo_nf_url: null,
    created_at: '2026-06-01 10:00:00',
    updated_at: null,
    ...parcial,
  };
}

function item(id: number, compraId: number, produtoId: number, parcial: Linha = {}): Linha {
  return {
    id,
    compra_id: compraId,
    produto_id: produtoId,
    descricao: `Item fictício ${id}`,
    quantidade: '5.000',
    valor_unitario: '10.00',
    plano_conta_id: null,
    created_at: '2026-06-01 10:00:00',
    ...parcial,
  };
}

function manual(id: number, produtoId: number, parcial: Linha = {}): Linha {
  return {
    id,
    produto_id: produtoId,
    tipo: 'S',
    quantidade: '1',
    custo_unitario: '10.00',
    motivo: 'consumo interno',
    documento: null,
    usuario_id: null,
    created_at: '2026-06-02 10:00:00',
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  compras: [
    compra(1, {
      forma_pagamento: 'PIX',
      arquivo_nf_url: 'r2://bucket/nf.pdf',
      data_entrada: '0026-05-30',
      valor_frete: '5.00',
    }),
    compra(2, { fornecedor_id: 999 }),
    // Sem forma de pagar equivalente: o texto vai para as observações.
    compra(3, { forma_pagamento: 'Outros' }),
  ],
  itens_compra: [item(1, 1, 10, { plano_conta_id: 1 }), item(2, 2, 10), item(3, 3, 999)],
  mov_estoque: [
    {
      id: 1,
      produto_id: 10,
      tipo: 'entrada',
      quantidade: '5',
      estoque_anterior: '0',
      estoque_posterior: '5',
      origem_id: 1,
      motivo: 'Entrada por compra NF 101',
      usuario_id: 1,
      created_at: '2026-06-01 10:00:00',
    },
    {
      id: 2,
      produto_id: 999,
      tipo: 'entrada',
      quantidade: '1',
      estoque_anterior: '0',
      estoque_posterior: '1',
      origem_id: 3,
      motivo: 'Entrada por compra NF 103',
      usuario_id: null,
      created_at: '2026-06-01 10:00:00',
    },
  ],
  estoque: [
    manual(1, 10),
    manual(2, 11, { quantidade: '0' }),
    manual(3, 11, { tipo: 'A', quantidade: '2', motivo: 'anterior: 3, real: 1' }),
  ],
  // Produto 10: 5 − 1 = 4 fecha. Produto 11: o ajuste dá −2, mas o legado tem 0 → saldo inicial.
  produtos: [
    { id: 10, estoque_atual: '4.000' },
    { id: 11, estoque_atual: '0.000' },
  ],
  pagar: [
    { id: 1, compra_id: 1 },
    { id: 2, compra_id: 2 },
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

describe('Carga de compras e estoque do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let fornecedor: string;
  let produto: string;
  let outroProduto: string;
  let plano: string;
  let pix: string;
  let titulo: string;
  let usuario: string;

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
    // Domínios anteriores já rodaram: o estoque atual do produto veio do legado (catalogos).
    fornecedor = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor Fictício' } })).id;
    produto = (
      await prisma.produto.create({ data: { nome: 'Produto A', tipo: 'PRODUTO', estoqueAtual: 4 } })
    ).id;
    outroProduto = (
      await prisma.produto.create({ data: { nome: 'Produto B', tipo: 'PRODUTO', estoqueAtual: 0 } })
    ).id;
    plano = (
      await prisma.planoConta.create({ data: { codigo: '5.1', nome: 'Insumos', tipo: 'CUSTO' } })
    ).id;
    pix = (
      await prisma.formaPagamento.create({
        data: { nome: 'PIX', finalidade: 'PAGAR', tipo: 'PIX' },
      })
    ).id;
    titulo = (
      await prisma.contaPagar.create({
        data: {
          descricao: 'Título fictício',
          fornecedorId: fornecedor,
          valor: 50,
          dataVencimento: new Date('2026-06-10'),
        },
      })
    ).id;
    usuario = '00000000-0000-4000-8000-000000000001';
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'usuarios', legadoId: 1n, novoModelo: 'usuario', novoId: usuario },
        { entidade: 'fornecedores', legadoId: 300n, novoModelo: 'fornecedor', novoId: fornecedor },
        { entidade: 'produtos', legadoId: 10n, novoModelo: 'produto', novoId: produto },
        { entidade: 'produtos', legadoId: 11n, novoModelo: 'produto', novoId: outroProduto },
        { entidade: 'plano_contas', legadoId: 1n, novoModelo: 'planoConta', novoId: plano },
        { entidade: 'pagar', legadoId: 1n, novoModelo: 'contaPagar', novoId: titulo },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'compras-estoque', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem o financeiro migrado, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'pagar' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.compra.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas e os avisos', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_COMPRAS_ESTOQUE.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual([
      'compras#2:FORNECEDOR_NAO_MIGRADO',
      'estoque#2:QUANTIDADE_ZERO',
      'itens_compra#2:COMPRA_NAO_MIGRADA',
      'itens_compra#3:PRODUTO_NAO_MIGRADO',
      'mov_estoque#2:PRODUTO_NAO_MIGRADO',
    ]);
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      [
        'compras#1:ARQUIVO_DA_NF_NAO_MIGRADO',
        'compras#1:ENTRADA_ANO_CORRIGIDO',
        'compras#2:TITULO_A_PAGAR_SEM_COMPRA',
        'compras#3:FORMA_DE_PAGAMENTO_NAS_OBSERVACOES',
      ],
    );
  });

  it('compra com itens, forma de pagar, NF nas observações e data corrigida (#303)', async () => {
    await migrar();

    const gravada = await prisma.compra.findUniqueOrThrow({
      where: { id: await novoId('compras', 1) },
      include: { itens: true },
    });
    expect(gravada).toMatchObject({
      fornecedorId: fornecedor,
      numeroNf: '101',
      chaveNf: null,
      formaPagamentoId: pix,
      dataEntrada: new Date('2026-05-30T00:00:00.000Z'),
      status: 'RECEBIDA',
      observacoes: 'Arquivo da NF no sistema anterior: r2://bucket/nf.pdf',
    });
    expect(Number(gravada.frete)).toBe(5);
    expect(gravada.itens).toEqual([
      expect.objectContaining({
        produtoId: produto,
        planoContaId: plano,
        descricao: 'Item fictício 1',
      }),
    ]);
    expect(
      (await prisma.compra.findUniqueOrThrow({ where: { id: await novoId('compras', 3) } }))
        .observacoes,
    ).toBe('Forma de pagamento no sistema anterior: Outros');
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Compra',
      entityId: gravada.id,
      userId: 'system',
    });
  });

  it('histórico de estoque com saldo inicial: a soma fecha com o estoque do legado (#304)', async () => {
    await migrar();

    expect(
      await prisma.movimentacaoEstoque.findUniqueOrThrow({
        where: { id: await novoId('mov_estoque', 1) },
      }),
    ).toMatchObject({
      tipo: 'ENTRADA',
      compraId: await novoId('compras', 1),
      fornecedorId: fornecedor,
      usuarioId: usuario,
      motivo: 'Entrada por compra NF 101',
    });
    expect(
      await prisma.movimentacaoEstoque.findUniqueOrThrow({
        where: { id: await novoId('estoque', 1) },
      }),
    ).toMatchObject({ tipo: 'SAIDA', motivo: 'Uso Interno' });
    const saldo = await prisma.movimentacaoEstoque.findUniqueOrThrow({
      where: { id: await novoId('produtos:saldo-inicial', 11) },
    });
    expect(saldo).toMatchObject({
      produtoId: outroProduto,
      tipo: 'AJUSTE',
      motivo: MOTIVO_SALDO_INICIAL_LEGADO,
    });
    expect([Number(saldo.saldoAnterior), Number(saldo.saldoPosterior)]).toEqual([-2, 0]);
    expect(
      await prisma.migracaoLegadoId.count({ where: { entidade: 'produtos:saldo-inicial' } }),
    ).toBe(1);
  });

  it('liga o título a pagar à compra, com UPDATE no audit_log (#308)', async () => {
    await migrar();

    const compraId = await novoId('compras', 1);
    expect((await prisma.contaPagar.findUniqueOrThrow({ where: { id: titulo } })).compraId).toBe(
      compraId,
    );
    await expectAudit(prisma, {
      action: 'UPDATE',
      entity: 'ContaPagar',
      entityId: titulo,
      userId: 'system',
    });
  });

  it('reexecutar não duplica nem audita de novo', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.movimentacaoEstoque.count()).toBe(4);
    expect(relatorio.contagens.estoque).toMatchObject({ criados: 0, inalterados: 2 });
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.compras?.criados).toBe(2);
    expect(await prisma.compra.count()).toBe(0);
    expect(
      (await prisma.contaPagar.findUniqueOrThrow({ where: { id: titulo } })).compraId,
    ).toBeNull();
  });
});
