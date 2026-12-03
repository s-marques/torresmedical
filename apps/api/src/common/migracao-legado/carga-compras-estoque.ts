import type { OpcoesCarga } from './carga-cadastros';
import { FormasPorTexto } from './carga-financeiro';
import {
  montarCompraLegado,
  montarEntradaDeCompra,
  montarMovimentacaoManual,
  observacoesComForma,
  saldosIniciais,
  type CompraLegadoLinha,
  type EstoqueLegadoCompleta,
  type MovEstoqueLegadoCompleta,
} from './compras-legado';
import type { ContextoMigracao } from './contexto-migracao';
import { converterTimestampLegado } from './datas-legado';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `compras-estoque` da migração (#178): compras e itens (#303), entradas de estoque das
 * compras (`mov_estoque`), movimentações manuais (`estoque`) e o saldo inicial de cada produto que
 * diverge (#304). Liga também os títulos a pagar às compras (`pagar.compra_id`). Pré-requisitos:
 * `cadastros`, `catalogos` (fornecedores e produtos) e `financeiro` (plano de contas e títulos).
 *
 * `produtos:saldo-inicial` usa o id do produto do legado. `Produto.estoqueAtual` já veio do
 * `estoque_atual` do legado (domínio `catalogos`): as movimentações são o histórico.
 */
export const ENTIDADES_COMPRAS_ESTOQUE: readonly EntidadeLegado[] = [
  { nome: 'compras', modelo: 'compra' },
  { nome: 'itens_compra', modelo: 'compraItem', dependeDe: ['compras'] },
  { nome: 'mov_estoque', modelo: 'movimentacaoEstoque', dependeDe: ['compras'] },
  { nome: 'estoque', modelo: 'movimentacaoEstoque' },
  {
    nome: 'produtos:saldo-inicial',
    modelo: 'movimentacaoEstoque',
    dependeDe: ['mov_estoque', 'estoque'],
  },
];

export const MOTIVOS_RECUSA_COMPRAS_ESTOQUE = {
  statusDesconhecido: 'STATUS_DESCONHECIDO',
  fornecedorNaoMigrado: 'FORNECEDOR_NAO_MIGRADO',
  compraNaoMigrada: 'COMPRA_NAO_MIGRADA',
  produtoNaoMigrado: 'PRODUTO_NAO_MIGRADO',
} as const;

const CONTAGENS: Readonly<Record<string, string>> = {
  compras: 'select count(*)::text as total from compras where tenant_id = $1',
  itens_compra: 'select count(*)::text as total from itens_compra where tenant_id = $1',
  mov_estoque: 'select count(*)::text as total from mov_estoque where tenant_id = $1',
  estoque: 'select count(*)::text as total from estoque where tenant_id = $1',
};

const SEM_EXCLUIDOS = { deletedAt: null };

interface DadosEstoque {
  produtos: { id: number; estoque_atual: string | null }[];
  entradas: MovEstoqueLegadoCompleta[];
  manuais: EstoqueLegadoCompleta[];
}

async function lerEstoque(fonte: FonteLegado, tenantId: number): Promise<DadosEstoque> {
  // Em sequência: a conexão com o legado é uma só.
  const produtos = await fonte.consultar<{ id: number; estoque_atual: string | null }>(
    `select id, estoque_atual::text as estoque_atual
       from produtos where tenant_id = $1 order by id`,
    [tenantId],
  );
  const entradas = await fonte.consultar<MovEstoqueLegadoCompleta>(
    `select id, produto_id, tipo, quantidade::text as quantidade,
            estoque_anterior::text as estoque_anterior,
            estoque_posterior::text as estoque_posterior, origem_id, motivo, usuario_id, created_at
       from mov_estoque where tenant_id = $1 order by id`,
    [tenantId],
  );
  const manuais = await fonte.consultar<EstoqueLegadoCompleta>(
    `select id, produto_id, tipo, quantidade::text as quantidade,
            custo_unitario::text as custo_unitario, motivo, documento, usuario_id, created_at
       from estoque where tenant_id = $1 order by id`,
    [tenantId],
  );
  return { produtos, entradas, manuais };
}

/** No legado, o "saldo inicial" é o número de produtos cuja soma das movimentações não fecha. */
export async function contagensComprasEstoque(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  const contagens = await contarNoLegado(fonte, tenantId, CONTAGENS);
  const { produtos, entradas, manuais } = await lerEstoque(fonte, tenantId);
  return {
    ...contagens,
    'produtos:saldo-inicial': saldosIniciais(produtos, entradas, manuais).size,
  };
}

export async function carregarComprasEstoque(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['usuarios']);
  await ctx.exigirDominio('catalogos', ['fornecedores', 'produtos']);
  await ctx.exigirDominio('financeiro', ['plano_contas', 'pagar']);
  const fornecedores = await carregarCompras(ctx, fonte, opcoes);
  const estoque = await lerEstoque(fonte, opcoes.tenantId);
  await carregarEntradas(ctx, estoque.entradas, fornecedores);
  await carregarManuais(ctx, estoque.manuais);
  await carregarSaldosIniciais(ctx, estoque);
  await ligarTitulosAPagar(ctx, fonte, opcoes);
}

/** Compras e itens. Devolve o fornecedor (novo) de cada compra do legado, para as entradas. */
export async function carregarCompras(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<number, string>> {
  const formas = new FormasPorTexto(ctx);
  const compras = await fonte.consultar<CompraLegadoLinha>(
    `select id, fornecedor_id, numero_nf, serie_nf, chave_nf, valor_frete::text as valor_frete,
            valor_desconto::text as valor_desconto, valor_total::text as valor_total,
            data_emissao::text as data_emissao, data_entrada::text as data_entrada, status,
            observacoes, forma_pagamento, arquivo_nf_url, created_at, updated_at
       from compras where tenant_id = $1 order by id`,
    [tenantId],
  );
  const fornecedores = new Map<number, string>();
  for (const linha of compras) {
    const compra = montarCompraLegado(linha);
    if (!compra) {
      ctx.recusar('compras', linha.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.statusDesconhecido);
      continue;
    }
    const fornecedorId =
      linha.fornecedor_id == null
        ? null
        : await ctx.idDeOutroDominio('fornecedores', linha.fornecedor_id);
    if (!fornecedorId) {
      ctx.recusar('compras', linha.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.fornecedorNaoMigrado);
      continue;
    }
    const formaPagamentoId = await formas.id(compra.formaPagamento, 'PAGAR');
    const dados: Record<string, unknown> = { ...compra.dados, fornecedorId, formaPagamentoId };
    if (compra.formaPagamento && !formaPagamentoId) {
      // Sem forma de pagar equivalente (ex.: "Outros"): o texto fica nas observações.
      dados.observacoes = observacoesComForma(dados.observacoes, compra.formaPagamento);
      ctx.avisar('compras', linha.id, 'FORMA_DE_PAGAMENTO_NAS_OBSERVACOES');
    }
    await ctx.upsertPorLegadoId('compras', linha.id, dados);
    fornecedores.set(linha.id, fornecedorId);
    for (const aviso of compra.avisos) ctx.avisar('compras', linha.id, aviso);
  }

  const itens = await fonte.consultar<{
    id: number;
    compra_id: number;
    produto_id: number;
    descricao: string | null;
    quantidade: string;
    valor_unitario: string | null;
    plano_conta_id: number | null;
    created_at: string | null;
  }>(
    `select id, compra_id, produto_id, descricao, quantidade::text as quantidade,
            valor_unitario::text as valor_unitario, plano_conta_id, created_at
       from itens_compra where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const item of itens) {
    const compraId = await ctx.novoIdSeMigrado('compras', item.compra_id);
    if (!compraId) {
      ctx.recusar('itens_compra', item.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.compraNaoMigrada);
      continue;
    }
    const produtoId = await ctx.idDeOutroDominio('produtos', item.produto_id);
    if (!produtoId) {
      ctx.recusar('itens_compra', item.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.produtoNaoMigrado);
      continue;
    }
    const planoContaId =
      item.plano_conta_id == null
        ? null
        : await ctx.idDeOutroDominio('plano_contas', item.plano_conta_id);
    if (item.plano_conta_id != null && !planoContaId) {
      ctx.avisar('itens_compra', item.id, 'PLANO_DE_CONTAS_NAO_MIGRADO');
    }
    await ctx.upsertPorLegadoId('itens_compra', item.id, {
      compraId,
      produtoId,
      descricao: item.descricao?.trim() || 'Item do legado',
      quantidade: Number(item.quantidade),
      valorUnitario: Number(item.valor_unitario ?? 0),
      planoContaId,
      ...(item.created_at ? { createdAt: converterTimestampLegado(item.created_at) } : {}),
    });
  }
  return fornecedores;
}

/** Entradas de compra (`mov_estoque`): saldo anterior/posterior e motivo do legado (#304). */
async function carregarEntradas(
  ctx: ContextoMigracao,
  entradas: readonly MovEstoqueLegadoCompleta[],
  fornecedores: ReadonlyMap<number, string>,
): Promise<void> {
  for (const linha of entradas) {
    const produtoId = await ctx.idDeOutroDominio('produtos', linha.produto_id);
    if (!produtoId) {
      ctx.recusar('mov_estoque', linha.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.produtoNaoMigrado);
      continue;
    }
    const compraId =
      linha.origem_id == null ? null : await ctx.novoIdSeMigrado('compras', linha.origem_id);
    if (linha.origem_id != null && !compraId) {
      ctx.avisar('mov_estoque', linha.id, 'COMPRA_NAO_MIGRADA');
    }
    await ctx.upsertPorLegadoId('mov_estoque', linha.id, {
      ...montarEntradaDeCompra(linha),
      produtoId,
      compraId,
      fornecedorId: linha.origem_id == null ? null : (fornecedores.get(linha.origem_id) ?? null),
      usuarioId: await usuario(ctx, linha.usuario_id),
      createdAt: converterTimestampLegado(linha.created_at),
    });
  }
}

/** Movimentações manuais (`estoque`): o que não dá para importar sem adivinhar é recusado (#304). */
async function carregarManuais(
  ctx: ContextoMigracao,
  manuais: readonly EstoqueLegadoCompleta[],
): Promise<void> {
  for (const linha of manuais) {
    const montada = montarMovimentacaoManual(linha);
    if (!montada.importada) {
      ctx.recusar('estoque', linha.id, montada.codigo);
      continue;
    }
    const produtoId = await ctx.idDeOutroDominio('produtos', linha.produto_id);
    if (!produtoId) {
      ctx.recusar('estoque', linha.id, MOTIVOS_RECUSA_COMPRAS_ESTOQUE.produtoNaoMigrado);
      continue;
    }
    await ctx.upsertPorLegadoId('estoque', linha.id, {
      ...montada.movimentacao,
      produtoId,
      usuarioId: await usuario(ctx, linha.usuario_id),
      createdAt: converterTimestampLegado(linha.created_at),
    });
  }
}

/**
 * Saldo inicial (#304): `AJUSTE` que leva a soma das movimentações importadas ao `estoque_atual`
 * do legado, nos produtos em que ela não fecha. No fim, confere o `estoqueAtual` de cada produto
 * migrado com o legado.
 */
async function carregarSaldosIniciais(ctx: ContextoMigracao, estoque: DadosEstoque) {
  const saldos = saldosIniciais(estoque.produtos, estoque.entradas, estoque.manuais);
  for (const [produtoLegado, saldo] of saldos) {
    const produtoId = await ctx.idDeOutroDominio('produtos', produtoLegado);
    if (!produtoId) {
      ctx.recusar(
        'produtos:saldo-inicial',
        produtoLegado,
        MOTIVOS_RECUSA_COMPRAS_ESTOQUE.produtoNaoMigrado,
      );
      continue;
    }
    await ctx.upsertPorLegadoId('produtos:saldo-inicial', produtoLegado, { ...saldo, produtoId });
  }
  for (const produto of estoque.produtos) {
    const produtoId = await ctx.idDeOutroDominio('produtos', produto.id);
    if (!produtoId) continue;
    const novo = await ctx.prisma.produto.findUnique({
      where: { id: produtoId },
      select: { estoqueAtual: true },
    });
    if (novo && Number(novo.estoqueAtual) !== Number(produto.estoque_atual ?? 0)) {
      ctx.avisar('produtos:saldo-inicial', produto.id, 'ESTOQUE_DIFERENTE_DO_LEGADO');
    }
  }
}

/**
 * Liga o título a pagar migrado (domínio `financeiro`) à compra (`pagar.compra_id`, #308). Só
 * grava quando muda, com `UPDATE` no `audit_log`; o título que a clínica já ligou a outra compra
 * não é alterado.
 */
async function ligarTitulosAPagar(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const titulos = await fonte.consultar<{ id: number; compra_id: number }>(
    `select id, compra_id from pagar
      where tenant_id = $1 and compra_id is not null order by id`,
    [tenantId],
  );
  for (const titulo of titulos) {
    const contaPagarId = await ctx.idDeOutroDominio('pagar', titulo.id);
    const compraId = await ctx.novoIdSeMigrado('compras', titulo.compra_id);
    if (!contaPagarId || !compraId) {
      ctx.avisar('compras', titulo.compra_id, 'TITULO_A_PAGAR_SEM_COMPRA');
      continue;
    }
    const antes = await ctx.prisma.contaPagar.findFirst({
      where: { id: contaPagarId, ...SEM_EXCLUIDOS },
    });
    if (!antes || antes.compraId === compraId) continue;
    if (antes.compraId) {
      ctx.avisar('compras', titulo.compra_id, 'TITULO_JA_LIGADO_A_OUTRA_COMPRA');
      continue;
    }
    const depois = await ctx.prisma.contaPagar.update({
      where: { id: contaPagarId },
      data: { compraId },
    });
    await ctx.auditar({
      action: 'UPDATE',
      entity: 'ContaPagar',
      entityId: contaPagarId,
      before: antes,
      after: depois,
    });
  }
}

async function usuario(ctx: ContextoMigracao, legadoId: number | null): Promise<string | null> {
  return legadoId == null ? null : ctx.idDeOutroDominio('usuarios', legadoId);
}
