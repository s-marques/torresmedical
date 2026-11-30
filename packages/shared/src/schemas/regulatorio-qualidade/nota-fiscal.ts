import { z } from 'zod';
import { exportQuerySchema, listQuerySchema } from '../common/list-query';
import { paginatedResponseSchema } from '../common/pagination';

/** Chips de tipo da aba Notas Fiscais (inventário da tela Fiscal, issue #66): NFSe, NFe, NFCe. */
export const NOTA_FISCAL_TIPOS = ['NFSE', 'NFE', 'NFCE'] as const;
export const notaFiscalTipoSchema = z.enum(NOTA_FISCAL_TIPOS);
export type NotaFiscalTipo = z.infer<typeof notaFiscalTipoSchema>;
/** Rótulos em português (exportação Excel/PDF). Na tela, o front traduz por `fiscal.tipos`. */
export const NOTA_FISCAL_TIPO_ROTULOS: Readonly<Record<NotaFiscalTipo, string>> = {
  NFSE: 'NFSe',
  NFE: 'NFe',
  NFCE: 'NFCe',
};

/** Chips de status: Autorizada, Pendente, Cancelada. */
export const NOTA_FISCAL_STATUS = ['AUTORIZADA', 'PENDENTE', 'CANCELADA'] as const;
export const notaFiscalStatusSchema = z.enum(NOTA_FISCAL_STATUS);
export type NotaFiscalStatus = z.infer<typeof notaFiscalStatusSchema>;
export const NOTA_FISCAL_STATUS_ROTULOS: Readonly<Record<NotaFiscalStatus, string>> = {
  AUTORIZADA: 'Autorizada',
  PENDENTE: 'Pendente',
  CANCELADA: 'Cancelada',
};

/** Colunas ordenáveis do grid (todas as do inventário). */
export const NOTA_FISCAL_SORT_FIELDS = [
  'tipo',
  'numero',
  'serie',
  'clienteNome',
  'valorTotal',
  'status',
  'dataEmissao',
] as const;

/**
 * `GET /api/regulatorio-qualidade/fiscal/notas`: busca "Buscar notas fiscais..." (`search`),
 * chips de tipo (`tipo`) e de status (`status`), ordenação e paginação.
 */
export const listNotasFiscaisQuerySchema = listQuerySchema({
  sortFields: NOTA_FISCAL_SORT_FIELDS,
  defaultSort: 'dataEmissao:desc',
  filters: {
    tipo: notaFiscalTipoSchema.optional(),
    status: notaFiscalStatusSchema.optional(),
  },
});

export type ListNotasFiscaisQuery = z.infer<typeof listNotasFiscaisQuerySchema>;

export const NOTA_FISCAL_EXPORT_COLUMNS = NOTA_FISCAL_SORT_FIELDS;
export type NotaFiscalExportColumn = (typeof NOTA_FISCAL_EXPORT_COLUMNS)[number];

/** `GET /api/regulatorio-qualidade/fiscal/notas/export`. */
export const exportNotasFiscaisQuerySchema = exportQuerySchema(
  listNotasFiscaisQuerySchema,
  NOTA_FISCAL_EXPORT_COLUMNS,
);

export type ExportNotasFiscaisQuery = z.infer<typeof exportNotasFiscaisQuerySchema>;

export const notaFiscalSchema = z.object({
  id: z.uuid(),
  tipo: notaFiscalTipoSchema,
  numero: z.number().int().nullable(),
  serie: z.string().nullable(),
  clienteNome: z.string().nullable(),
  valorTotal: z.number(),
  status: notaFiscalStatusSchema,
  dataEmissao: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type NotaFiscal = z.infer<typeof notaFiscalSchema>;

export const notaFiscalPageSchema = paginatedResponseSchema(notaFiscalSchema);

export type NotaFiscalPage = z.infer<typeof notaFiscalPageSchema>;
