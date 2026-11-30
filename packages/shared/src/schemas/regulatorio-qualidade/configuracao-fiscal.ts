import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';
import { erroObrigatorio } from '../common/obrigatorio';

export const CONFIGURACAO_FISCAL_TEXTO_MAX = 50;
export const CONFIGURACAO_FISCAL_CSC_MAX = 100;
export const CONFIGURACAO_FISCAL_NUMERO_MAX = 999_999_999;
export const CONFIGURACAO_FISCAL_SERIE_MAX = 999;

/** Select "Ambiente" da aba Configuração (print do inventário: Homologacao). */
export const AMBIENTES_FISCAIS = ['HOMOLOGACAO', 'PRODUCAO'] as const;
export const ambienteFiscalSchema = z.enum(AMBIENTES_FISCAIS, {
  error: erroObrigatorio('Ambiente'),
});
export type AmbienteFiscal = z.infer<typeof ambienteFiscalSchema>;
export const AMBIENTE_FISCAL_ROTULOS: Readonly<Record<AmbienteFiscal, string>> = {
  HOMOLOGACAO: 'Homologação',
  PRODUCAO: 'Produção',
};

/**
 * Select "Regime Tributário": códigos CRT da NF-e (print do inventário: "1 - Simples Nacional").
 * As demais opções seguem a tabela oficial do CRT e precisam de confirmação do dev (#66).
 */
export const REGIMES_TRIBUTARIOS = [
  'SIMPLES_NACIONAL',
  'SIMPLES_EXCESSO',
  'REGIME_NORMAL',
] as const;
export const regimeTributarioSchema = z.enum(REGIMES_TRIBUTARIOS, {
  error: erroObrigatorio('Regime Tributário'),
});
export type RegimeTributario = z.infer<typeof regimeTributarioSchema>;
export const REGIME_TRIBUTARIO_ROTULOS: Readonly<Record<RegimeTributario, string>> = {
  SIMPLES_NACIONAL: '1 - Simples Nacional',
  SIMPLES_EXCESSO: '2 - Simples Nacional, excesso de sublimite',
  REGIME_NORMAL: '3 - Regime Normal',
};

const formatoInvalido = () => traduzirValidacao('validacao.formatoInvalido');

/** Texto opcional: vazio vira `null`. */
const textoOpcional = (max: number, rotulo: string) =>
  z
    .string()
    .trim()
    .max(max, {
      error: () => traduzirValidacao('validacao.campoMax', { campo: rotulo, count: max }),
    })
    .nullish()
    .transform((valor) => valor || null);

/** Código numérico de `tamanho` dígitos (IBGE: 7; CNAE: 7). Aceita máscara; vazio vira `null`. */
const codigoDigitos = (tamanho: number) =>
  z
    .string()
    .nullish()
    .transform((valor) => (valor ? valor.replaceAll(/\D/g, '') : null))
    .refine((valor) => valor === null || valor.length === tamanho, { error: formatoInvalido });

const inteiro = (rotulo: string, max: number) =>
  z
    .number({ error: erroObrigatorio(rotulo) })
    .int({ error: formatoInvalido })
    .min(1, { error: formatoInvalido })
    .max(max, { error: formatoInvalido });

/**
 * Corpo de `PUT /api/regulatorio-qualidade/fiscal/configuracao` (botão de salvar da aba
 * Configuração). Todos os campos do inventário; só Ambiente, Regime e as séries e números têm
 * valor padrão no print, os demais são opcionais (sem asterisco). O CSC Token só é gravado:
 * ausente ou vazio mantém o valor atual (nunca volta na resposta).
 */
export const configuracaoFiscalInputSchema = z.strictObject({
  ambiente: ambienteFiscalSchema,
  regimeTributario: regimeTributarioSchema,
  inscricaoEstadual: textoOpcional(CONFIGURACAO_FISCAL_TEXTO_MAX, 'Inscrição Estadual'),
  inscricaoMunicipal: textoOpcional(CONFIGURACAO_FISCAL_TEXTO_MAX, 'Inscrição Municipal'),
  codigoMunicipioIbge: codigoDigitos(7),
  cnaePrincipal: codigoDigitos(7),
  serieNfe: inteiro('Série NFe', CONFIGURACAO_FISCAL_SERIE_MAX),
  proximoNumeroNfe: inteiro('Próximo Número NFe', CONFIGURACAO_FISCAL_NUMERO_MAX),
  serieNfse: inteiro('Série NFSe', CONFIGURACAO_FISCAL_SERIE_MAX),
  proximoNumeroNfse: inteiro('Próximo Número NFSe', CONFIGURACAO_FISCAL_NUMERO_MAX),
  cscId: textoOpcional(CONFIGURACAO_FISCAL_CSC_MAX, 'CSC ID'),
  cscToken: textoOpcional(CONFIGURACAO_FISCAL_CSC_MAX, 'CSC Token'),
});

export type ConfiguracaoFiscalFormInput = z.input<typeof configuracaoFiscalInputSchema>;
export type ConfiguracaoFiscalInput = z.output<typeof configuracaoFiscalInputSchema>;
export const salvarConfiguracaoFiscalSchema = configuracaoFiscalInputSchema;

/** Valores da tela antes do primeiro salvamento (padrões dos prints do inventário). */
export const CONFIGURACAO_FISCAL_PADRAO = {
  ambiente: 'HOMOLOGACAO',
  regimeTributario: 'SIMPLES_NACIONAL',
  inscricaoEstadual: null,
  inscricaoMunicipal: null,
  codigoMunicipioIbge: null,
  cnaePrincipal: null,
  serieNfe: 1,
  proximoNumeroNfe: 1,
  serieNfse: 1,
  proximoNumeroNfse: 1,
  cscId: null,
  cscTokenDefinido: false,
} as const;

/** Resposta de `GET`/`PUT`: o CSC Token nunca é devolvido, só se está definido. */
export const configuracaoFiscalSchema = z.object({
  ambiente: ambienteFiscalSchema,
  regimeTributario: regimeTributarioSchema,
  inscricaoEstadual: z.string().nullable(),
  inscricaoMunicipal: z.string().nullable(),
  codigoMunicipioIbge: z.string().nullable(),
  cnaePrincipal: z.string().nullable(),
  serieNfe: z.number().int(),
  proximoNumeroNfe: z.number().int(),
  serieNfse: z.number().int(),
  proximoNumeroNfse: z.number().int(),
  cscId: z.string().nullable(),
  cscTokenDefinido: z.boolean(),
  updatedAt: z.iso.datetime().nullable(),
});

export type ConfiguracaoFiscal = z.infer<typeof configuracaoFiscalSchema>;
