import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';

/**
 * Ficha do lead médico (requisito R §22, issue #406): campos do negócio preenchidos no mesmo
 * bloco nas telas Negócios e Pipeline. Todos são opcionais; "Indicado por" passa a ser exigido
 * pelo service quando a origem é Indicação.
 */

/** Códigos fixos das origens com regra própria (o código não muda ao renomear a origem). */
export const ORIGEM_INDICACAO = 'indicacao';
export const ORIGEM_PROSPECCAO_ATIVA = 'prospeccao_ativa';

export const LEAD_DIAS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'] as const;
export type LeadDia = (typeof LEAD_DIAS)[number];

export const LEAD_DIA_ROTULO: Readonly<Record<LeadDia, string>> = {
  SEG: 'Segunda',
  TER: 'Terça',
  QUA: 'Quarta',
  QUI: 'Quinta',
  SEX: 'Sexta',
  SAB: 'Sábado',
  DOM: 'Domingo',
};

export const LEAD_PERIODOS = ['MANHA', 'TARDE', 'NOITE'] as const;
export type LeadPeriodo = (typeof LEAD_PERIODOS)[number];

export const LEAD_PERIODO_ROTULO: Readonly<Record<LeadPeriodo, string>> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
};

export const LEAD_INTERESSES = ['BAIXO', 'MEDIO', 'ALTO'] as const;
export type LeadInteresse = (typeof LEAD_INTERESSES)[number];

export const LEAD_INTERESSE_ROTULO: Readonly<Record<LeadInteresse, string>> = {
  BAIXO: 'Baixo',
  MEDIO: 'Médio',
  ALTO: 'Alto',
};

export const LEAD_TEXTO_CURTO_MAX = 120;
export const LEAD_TEXTO_LONGO_MAX = 500;

/** Texto da ficha: ausente mantém o valor gravado; vazio limpa. */
function textoFicha(rotulo: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, {
      error: () => traduzirValidacao('validacao.campoMax', { campo: rotulo, count: max }),
    })
    .nullish()
    .transform((valor) => (valor === undefined ? undefined : valor || null));
}

/** Só os dígitos, com DDD (10 ou 11). */
const telefoneFicha = z
  .string()
  .nullish()
  .transform((valor) => {
    if (valor === undefined) return undefined;
    return (valor ?? '').replaceAll(/\D/g, '') || null;
  })
  .refine((valor) => !valor || valor.length === 10 || valor.length === 11, {
    error: () => traduzirValidacao('validacao.formatoInvalido'),
  });

const listaFicha = <T extends readonly [string, ...string[]]>(opcoes: T) =>
  z
    .array(z.enum(opcoes))
    .optional()
    .transform((valor) => (valor ? opcoes.filter((o) => valor.includes(o)) : undefined));

export const fichaLeadCampos = {
  leadNome: textoFicha('Nome do lead', LEAD_TEXTO_CURTO_MAX),
  especialidadeId: z
    .union([z.literal(''), z.uuid()])
    .nullish()
    .transform((valor) => (valor === undefined ? undefined : valor || null)),
  cidade: textoFicha('Cidade', LEAD_TEXTO_CURTO_MAX),
  telefone: telefoneFicha,
  instagram: textoFicha('Instagram', LEAD_TEXTO_CURTO_MAX),
  ondeAtende: textoFicha('Onde atende', LEAD_TEXTO_LONGO_MAX),
  necessidade: textoFicha('Necessidade', LEAD_TEXTO_LONGO_MAX),
  frequencia: textoFicha('Frequência desejada', LEAD_TEXTO_CURTO_MAX),
  dias: listaFicha(LEAD_DIAS),
  periodos: listaFicha(LEAD_PERIODOS),
  objecao: textoFicha('Objeção', LEAD_TEXTO_LONGO_MAX),
  interesse: z
    .union([z.literal(''), z.enum(LEAD_INTERESSES)])
    .nullish()
    .transform((valor) => (valor === undefined ? undefined : valor || null)),
  /** `AAAA-MM-DD`. Grava o marco de visita do funil; só vale na origem Prospecção ativa. */
  dataVisita: z
    .union([z.iso.date(), z.literal('')])
    .nullish()
    .transform((valor) => (valor === undefined ? undefined : valor || null)),
};

/** Campos da ficha na resposta da API. */
export const fichaLeadResposta = {
  leadNome: z.string().nullable(),
  especialidadeId: z.uuid().nullable(),
  /** Nome da especialidade (do cadastro do profissional, quando o contato é um). */
  especialidade: z.string().nullable(),
  cidade: z.string().nullable(),
  telefone: z.string().nullable(),
  instagram: z.string().nullable(),
  ondeAtende: z.string().nullable(),
  necessidade: z.string().nullable(),
  frequencia: z.string().nullable(),
  dias: z.array(z.enum(LEAD_DIAS)),
  periodos: z.array(z.enum(LEAD_PERIODOS)),
  objecao: z.string().nullable(),
  interesse: z.enum(LEAD_INTERESSES).nullable(),
  dataVisita: z.string().nullable(),
};

/** `GET …/regras-ficha`: ids das origens que mudam o formulário. */
export const regrasFichaLeadSchema = z.object({
  origemIndicacaoId: z.uuid().nullable(),
  origemProspeccaoId: z.uuid().nullable(),
});
export type RegrasFichaLead = z.infer<typeof regrasFichaLeadSchema>;
