import type { OpcoesCarga } from './carga-cadastros';
import {
  montarCategoriaLegado,
  montarFormaPagamentoLegado,
  montarFornecedorLegado,
  montarProdutoLegado,
  type CategoriaLegadoLinha,
  type FormaPagamentoLegadoLinha,
  type FornecedorLegadoLinha,
  type ProdutoLegadoLinha,
} from './catalogos-legado';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `catalogos` da migração (#178): formas de pagamento, categorias, fornecedores e produtos.
 * Vem antes da agenda (procedimento e convênio do agendamento) e das compras.
 *
 * Idempotência: formas de pagamento (nome + finalidade + tipo) e categorias pela chave natural (o que a clínica já cadastrou
 * só é vinculado, sem alteração); fornecedores e produtos pelo id do legado.
 */
export const ENTIDADES_CATALOGOS: readonly EntidadeLegado[] = [
  { nome: 'formas_pgto', modelo: 'formaPagamento' },
  { nome: 'categorias', modelo: 'categoria' },
  { nome: 'fornecedores', modelo: 'fornecedor' },
  { nome: 'produtos', modelo: 'produto', dependeDe: ['categorias'] },
];

export const MOTIVOS_RECUSA_CATALOGOS = {
  semNome: 'SEM_NOME',
} as const;

const SEM_EXCLUIDOS = { deletedAt: null };

export function contagensCatalogos(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(
    fonte,
    tenantId,
    Object.fromEntries(
      ENTIDADES_CATALOGOS.map(({ nome }) => [
        nome,
        `select count(*)::text as total from ${nome} where tenant_id = $1`,
      ]),
    ),
  );
}

export async function carregarCatalogos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await carregarFormasPagamento(ctx, fonte, opcoes);
  await carregarCategorias(ctx, fonte, opcoes);
  await carregarFornecedores(ctx, fonte, opcoes);
  await carregarProdutos(ctx, fonte, opcoes);
}

export async function carregarFormasPagamento(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<FormaPagamentoLegadoLinha>(
    `select id, nome, tipo, taxa_percentual::text as taxa_percentual, prazo_recebimento, ativo,
            max_parcelas, movimenta_banco, sistema
       from formas_pgto where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    if (!linha.nome?.trim()) {
      ctx.recusar('formas_pgto', linha.id, MOTIVOS_RECUSA_CATALOGOS.semNome);
      continue;
    }
    const forma = montarFormaPagamentoLegado(linha);
    // O que já existia no novo (casado na primeira carga) continua só vinculado ao reexecutar. Com
    // o tipo na chave, o "Voucher" de convênio (inativo) não cai no "Voucher" em dinheiro.
    const existente = await ctx.vinculoExistente('formas_pgto', linha.id, async () => {
      const registro = await ctx.prisma.formaPagamento.findFirst({
        where: {
          nome: { equals: forma.nome, mode: 'insensitive' },
          finalidade: forma.finalidade,
          tipo: forma.tipo as never,
          ...SEM_EXCLUIDOS,
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return registro?.id ?? null;
    });
    if (existente) await ctx.vincular('formas_pgto', linha.id, existente);
    else await ctx.upsertPorLegadoId('formas_pgto', linha.id, forma.dados);
  }
}

export async function carregarCategorias(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<CategoriaLegadoLinha>(
    `select id, nome, descricao, cor, tipo from categorias where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const categoria = montarCategoriaLegado(linha);
    if (!categoria) {
      ctx.recusar('categorias', linha.id, MOTIVOS_RECUSA_CATALOGOS.semNome);
      continue;
    }
    // Nome repetido no legado (ou já cadastrado no novo) vira uma categoria só.
    const existente = await ctx.prisma.categoria.findFirst({
      where: {
        nome: { equals: categoria.nome, mode: 'insensitive' },
        tipo: categoria.tipo,
        ...SEM_EXCLUIDOS,
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (existente) await ctx.vincular('categorias', linha.id, existente.id);
    else await ctx.upsertPorLegadoId('categorias', linha.id, categoria.dados);
  }
}

export async function carregarFornecedores(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<FornecedorLegadoLinha>(
    `select id, nome, nome_fantasia, documento, email, telefone, celular, contato, endereco,
            logradouro, numero, complemento, bairro, cidade, uf, cep, observacoes, ativo,
            created_at, updated_at
       from fornecedores where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const fornecedor = montarFornecedorLegado(linha);
    if (!fornecedor) {
      ctx.recusar('fornecedores', linha.id, MOTIVOS_RECUSA_CATALOGOS.semNome);
      continue;
    }
    await ctx.upsertPorLegadoId('fornecedores', linha.id, fornecedor.dados);
    for (const aviso of fornecedor.avisos) ctx.avisar('fornecedores', linha.id, aviso);
  }
}

export async function carregarProdutos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<ProdutoLegadoLinha>(
    `select id, categoria_id, nome, descricao, codigo_barras, sku, tipo,
            preco_custo::text as preco_custo, preco_venda::text as preco_venda,
            estoque_minimo::text as estoque_minimo, estoque_atual::text as estoque_atual,
            controla_estoque, ncm, coalesce(foto_url, '') <> '' as tem_foto, ativo,
            codigo_fornecedor, marca, created_at, updated_at
       from produtos where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const produto = montarProdutoLegado(linha);
    if (!produto) {
      ctx.recusar('produtos', linha.id, MOTIVOS_RECUSA_CATALOGOS.semNome);
      continue;
    }
    const categoriaId =
      linha.categoria_id == null
        ? null
        : await ctx.novoIdSeMigrado('categorias', linha.categoria_id);
    if (linha.categoria_id != null && !categoriaId) {
      ctx.avisar('produtos', linha.id, 'CATEGORIA_NAO_MIGRADA');
    }
    await ctx.upsertPorLegadoId('produtos', linha.id, { ...produto.dados, categoriaId });
    for (const aviso of produto.avisos) ctx.avisar('produtos', linha.id, aviso);
  }
}
