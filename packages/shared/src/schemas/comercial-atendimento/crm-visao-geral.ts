import { z } from 'zod';

/**
 * Visão Geral do CRM (`/crm/visao-geral`, issue #426): indicadores e atividade recente. O funil e
 * os retornos usam os endpoints do Pipeline e das Atividades.
 */

export const CRM_PERIODOS_DIAS = [7, 30, 90] as const;
export const CRM_PERIODO_PADRAO = 30;
export const CRM_ATIVIDADE_RECENTE_MAX = 8;

export const crmVisaoGeralQuerySchema = z.object({
  dias: z.coerce
    .number()
    .refine((dias) => (CRM_PERIODOS_DIAS as readonly number[]).includes(dias), {
      error: 'Período inválido',
    })
    .default(CRM_PERIODO_PADRAO),
});
export type CrmVisaoGeralQuery = z.infer<typeof crmVisaoGeralQuerySchema>;

/** Atividade concluída, marco do funil, ganho ou perda. */
export const CRM_EVENTOS = [
  'ATIVIDADE',
  'PRIMEIRO_CONTATO',
  'VISITA',
  'PROPOSTA',
  'CONTRATO',
  'GANHO',
  'PERDIDO',
] as const;
export type CrmEventoTipo = (typeof CRM_EVENTOS)[number];

export const crmEventoSchema = z.object({
  id: z.string(),
  tipo: z.enum(CRM_EVENTOS),
  /** Título da atividade (`ATIVIDADE`) ou do negócio (demais). */
  titulo: z.string(),
  ocorridoEm: z.iso.datetime(),
});
export type CrmEvento = z.infer<typeof crmEventoSchema>;

export const crmVisaoGeralSchema = z.object({
  /** Negócios criados no período. */
  leads: z.number().int(),
  /** Negócios abertos hoje. */
  emNegociacao: z.number().int(),
  /** Soma do valor dos negócios abertos, com duas casas. */
  valorNoFunil: z.string(),
  /** Negócios ganhos no período. */
  fechados: z.number().int(),
  atividadeRecente: z.array(crmEventoSchema),
});
export type CrmVisaoGeral = z.infer<typeof crmVisaoGeralSchema>;
