import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';
import { ativoStatusSchema, exportQuerySchema, listQuerySchema } from '../common/list-query';
import { erroObrigatorio, textoObrigatorio } from '../common/obrigatorio';
import { paginatedResponseSchema } from '../common/pagination';

/**
 * Catálogo de SKUs do coworking (issue #169; requisitos do cliente C8 e R §27): o que o Torres
 * vende (locação mensal, por período, por hora, mídia indoor e eventos), com unidade e preço com
 * vigência. É um cadastro separado de Produtos/Serviços: não tem estoque.
 */
export const SKU_CATEGORIAS = [
  'LOCACAO_MENSAL',
  'LOCACAO_PERIODO',
  'LOCACAO_HORA',
  'MIDIA_INDOOR',
  'EVENTOS',
  'OUTRAS',
] as const;
export type SkuCategoria = (typeof SKU_CATEGORIAS)[number];

export const SKU_UNIDADES = ['MES', 'PERIODO', 'HORA', 'EVENTO', 'INSERCAO'] as const;
export type SkuUnidade = (typeof SKU_UNIDADES)[number];

export const SKU_CATEGORIA_ROTULOS: Record<SkuCategoria, string> = {
  LOCACAO_MENSAL: 'Locação mensal',
  LOCACAO_PERIODO: 'Locação por período',
  LOCACAO_HORA: 'Locação por hora',
  MIDIA_INDOOR: 'Mídia indoor',
  EVENTOS: 'Eventos',
  OUTRAS: 'Outras',
};

export const SKU_UNIDADE_ROTULOS: Record<SkuUnidade, string> = {
  MES: 'Mês',
  PERIODO: 'Período',
  HORA: 'Hora',
  EVENTO: 'Evento',
  INSERCAO: 'Inserção',
};

export const SKU_CODIGO_MAX = 40;
export const SKU_NOME_MAX = 120;
export const SKU_DESCRICAO_MAX = 500;
export const SKU_VALOR_MAX = 9_999_999.99;

/** Modalidade de um contrato de sala (`CONTRATO_MODALIDADES`) e a unidade de SKU que a atende. */
export const SKU_UNIDADE_DA_MODALIDADE = {
  MENSAL: 'MES',
  TURNO: 'PERIODO',
  HORA: 'HORA',
} as const satisfies Record<string, SkuUnidade>;

export type SkuModalidade = keyof typeof SKU_UNIDADE_DA_MODALIDADE;

/** Um contrato Mensal usa SKU por mês; Por Turno, por período; Hora Avulsa, por hora. */
export function skuAtendeModalidade(unidade: SkuUnidade, modalidade: SkuModalidade): boolean {
  return SKU_UNIDADE_DA_MODALIDADE[modalidade] === unidade;
}

const opcaoInvalida = () => traduzirValidacao('validacao.opcaoInvalida');

const categoria = z.enum(SKU_CATEGORIAS, { error: opcaoInvalida });
const unidade = z.enum(SKU_UNIDADES, { error: opcaoInvalida });

const codigo = textoObrigatorio('Código', { max: SKU_CODIGO_MAX }).transform((valor) =>
  valor.toUpperCase(),
);
const nome = textoObrigatorio('Nome', { max: SKU_NOME_MAX });

const descricao = z
  .string()
  .trim()
  .max(SKU_DESCRICAO_MAX, {
    error: () => traduzirValidacao('validacao.textoMax', { count: SKU_DESCRICAO_MAX }),
  })
  .nullish()
  .transform((valor) => valor || null);

const valor = z
  .number({ error: erroObrigatorio('Valor') })
  .min(0, { error: () => traduzirValidacao('validacao.maiorOuIgual', { valor: 0 }) })
  .max(SKU_VALOR_MAX, {
    error: () => traduzirValidacao('validacao.menorOuIgual', { valor: SKU_VALOR_MAX }),
  });

const vigenciaInicio = z
  .string({ error: erroObrigatorio('Início da vigência', 'm') })
  .min(1, { error: erroObrigatorio('Início da vigência', 'm') })
  .pipe(z.iso.date({ error: () => traduzirValidacao('validacao.formato.date') }));

/** `POST /api/compras-estoque/skus-coworking`: o SKU nasce com o primeiro preço. */
export const createSkuCoworkingSchema = z.strictObject({
  codigo,
  nome,
  categoria,
  unidade,
  descricao,
  valor,
  vigenciaInicio,
});
export type CreateSkuCoworkingInput = z.output<typeof createSkuCoworkingSchema>;
export type SkuCoworkingFormulario = z.input<typeof createSkuCoworkingSchema>;

/** `PATCH /api/compras-estoque/skus-coworking/:id`: o preço muda em `precos`, com vigência. */
export const updateSkuCoworkingSchema = z.strictObject({
  codigo,
  nome,
  categoria,
  unidade,
  descricao,
  ativo: z.boolean({ error: opcaoInvalida }).default(true),
});
export type UpdateSkuCoworkingInput = z.output<typeof updateSkuCoworkingSchema>;
export type SkuCoworkingEdicaoFormulario = z.input<typeof updateSkuCoworkingSchema>;

/** `POST /api/compras-estoque/skus-coworking/:id/precos`: novo preço a partir de uma data. */
export const createSkuPrecoSchema = z.strictObject({ valor, vigenciaInicio });
export type CreateSkuPrecoInput = z.output<typeof createSkuPrecoSchema>;
export type SkuPrecoFormulario = z.input<typeof createSkuPrecoSchema>;

export const SKU_SORT_FIELDS = ['codigo', 'nome', 'categoria', 'unidade', 'ativo'] as const;

/** `GET /api/compras-estoque/skus-coworking`. Chips Todos/Ativo/Inativo = `status`. */
export const listSkusCoworkingQuerySchema = listQuerySchema({
  sortFields: SKU_SORT_FIELDS,
  defaultSort: 'codigo:asc',
  filters: { status: ativoStatusSchema.optional(), categoria: categoria.optional() },
});
export type ListSkusCoworkingQuery = z.infer<typeof listSkusCoworkingQuerySchema>;

export const SKU_EXPORT_COLUMNS = [
  'codigo',
  'nome',
  'categoria',
  'unidade',
  'precoVigente',
  'ativo',
] as const;
export type SkuExportColumn = (typeof SKU_EXPORT_COLUMNS)[number];

/** `GET /api/compras-estoque/skus-coworking/export`. */
export const exportSkusCoworkingQuerySchema = exportQuerySchema(
  listSkusCoworkingQuerySchema,
  SKU_EXPORT_COLUMNS,
);
export type ExportSkusCoworkingQuery = z.infer<typeof exportSkusCoworkingQuerySchema>;

export const skuPrecoSchema = z.object({
  id: z.uuid(),
  valor: z.number(),
  vigenciaInicio: z.iso.date(),
  /** Último dia em que o preço vale (o dia anterior ao próximo preço); `null` no mais recente. */
  vigenciaFim: z.iso.date().nullable(),
  /** O preço que vale hoje. */
  vigente: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type SkuPreco = z.infer<typeof skuPrecoSchema>;

export const skuCoworkingSchema = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nome: z.string(),
  categoria: categoria,
  unidade: unidade,
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  /** Preço que vale hoje; `null` se o primeiro preço só começa no futuro. */
  precoVigente: z.number().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SkuCoworking = z.infer<typeof skuCoworkingSchema>;

export const skuCoworkingPageSchema = paginatedResponseSchema(skuCoworkingSchema);
export type SkuCoworkingPage = z.infer<typeof skuCoworkingPageSchema>;

/** Detalhe do SKU com o histórico de preços, do mais recente ao mais antigo. */
export const skuCoworkingDetalheSchema = skuCoworkingSchema.extend({
  precos: z.array(skuPrecoSchema),
});
export type SkuCoworkingDetalhe = z.infer<typeof skuCoworkingDetalheSchema>;

/** `GET /api/compras-estoque/skus-coworking/:id/preco-vigente?data=AAAA-MM-DD` (padrão: hoje). */
export const precoVigenteQuerySchema = z.object({
  data: z.iso.date({ error: () => traduzirValidacao('validacao.formato.date') }).optional(),
});
export type PrecoVigenteQuery = z.infer<typeof precoVigenteQuerySchema>;

export const precoVigenteSchema = z.object({
  skuId: z.uuid(),
  unidade,
  valor: z.number().nullable(),
  vigenciaInicio: z.iso.date().nullable(),
});
export type PrecoVigente = z.infer<typeof precoVigenteSchema>;

/**
 * Preço que vale na `data` (`AAAA-MM-DD`): o de início mais recente que não passa da data.
 * `null` se nenhum começou ainda. A lista pode vir em qualquer ordem.
 */
export function precoNaData<T extends { vigenciaInicio: string }>(
  precos: readonly T[],
  data: string,
): T | null {
  let vigente: T | null = null;
  for (const preco of precos) {
    if (
      preco.vigenciaInicio <= data &&
      (!vigente || preco.vigenciaInicio > vigente.vigenciaInicio)
    ) {
      vigente = preco;
    }
  }
  return vigente;
}

/** Participação de `parte` em `total`, em % com 1 casa; 0 quando não há total. */
export function participacaoPercentual(parte: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((parte / total) * 1000) / 10;
}
