import { z } from 'zod';
import { erroObrigatorio } from '../common/obrigatorio';
import { traduzirValidacao } from '../../i18n/validacao';

/**
 * Gateways de WhatsApp instalados na VPS da clínica (issue #374). Os dois usam whatsmeow
 * (WhatsApp Web); a Cloud API da Meta não entra aqui, porque não tem servidor próprio.
 * O provedor é escolhido por canal (`CanalWhatsapp.tipo`), e a conexão de cada um fica em
 * Minha Empresa › Integrações.
 */
export const PROVEDORES_WHATSAPP = ['DINASTI_API', 'EVOLUTION_GO'] as const;
export type ProvedorWhatsapp = (typeof PROVEDORES_WHATSAPP)[number];

export const provedorWhatsappSchema = z.enum(PROVEDORES_WHATSAPP);

/** Nome comercial de cada provedor (não se traduz). */
export const ROTULO_PROVEDOR_WHATSAPP: Readonly<Record<ProvedorWhatsapp, string>> = {
  DINASTI_API: 'DinastiAPI',
  EVOLUTION_GO: 'Evolution Go',
};

export const INTEGRACAO_WHATSAPP_URL_MAX = 300;
export const INTEGRACAO_WHATSAPP_TOKEN_MAX = 500;
/** Quantos caracteres finais do token aparecem na tela ("••••abcd"). */
export const INTEGRACAO_WHATSAPP_TOKEN_FINAL = 4;

const ROTULO_URL = 'URL do servidor';
const ROTULO_TOKEN = 'Token';

/**
 * `PUT /api/configuracoes-gestao/integracoes-whatsapp/:provedor` ("Salvar"). O token em branco
 * mantém o já gravado; na primeira configuração ele é obrigatório (regra no service).
 */
export const salvarIntegracaoWhatsappSchema = z.strictObject({
  baseUrl: z
    .string({ error: erroObrigatorio(ROTULO_URL, 'f') })
    .trim()
    .min(1, { error: erroObrigatorio(ROTULO_URL, 'f') })
    .max(INTEGRACAO_WHATSAPP_URL_MAX, {
      error: () =>
        traduzirValidacao('validacao.campoMax', {
          campo: ROTULO_URL,
          count: INTEGRACAO_WHATSAPP_URL_MAX,
        }),
    })
    .pipe(z.url({ protocol: /^https?$/ }))
    // Sem a barra final: as rotas do provedor são concatenadas a ela.
    .transform((url) => url.replace(/\/+$/, '')),
  token: z
    .string()
    .trim()
    .max(INTEGRACAO_WHATSAPP_TOKEN_MAX, {
      error: () =>
        traduzirValidacao('validacao.campoMax', {
          campo: ROTULO_TOKEN,
          count: INTEGRACAO_WHATSAPP_TOKEN_MAX,
        }),
    })
    .nullish()
    .transform((valor) => valor || null),
});

export type SalvarIntegracaoWhatsappFormulario = z.input<typeof salvarIntegracaoWhatsappSchema>;
export type SalvarIntegracaoWhatsappInput = z.output<typeof salvarIntegracaoWhatsappSchema>;

/** Um provedor na aba Integrações. O token nunca volta: só se está definido e o final. */
export const integracaoWhatsappSchema = z.object({
  provedor: provedorWhatsappSchema,
  configurado: z.boolean(),
  baseUrl: z.string().nullable(),
  tokenDefinido: z.boolean(),
  tokenFinal: z.string().nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type IntegracaoWhatsapp = z.infer<typeof integracaoWhatsappSchema>;

/** `GET /api/configuracoes-gestao/integracoes-whatsapp`: sempre os dois provedores, nesta ordem. */
export const integracoesWhatsappSchema = z.array(integracaoWhatsappSchema);

/**
 * Resultado do "Testar conexão": `SEM_RESPOSTA` (rede, DNS, timeout), `INDISPONIVEL` (o servidor
 * respondeu, mas a verificação de saúde falhou, ex.: licença não ativada), `NAO_AUTORIZADO`
 * (token recusado) e `ERRO_HTTP` (qualquer outra resposta).
 */
export const RESULTADOS_TESTE_WHATSAPP = [
  'OK',
  'SEM_RESPOSTA',
  'INDISPONIVEL',
  'NAO_AUTORIZADO',
  'ERRO_HTTP',
] as const;
export type ResultadoTesteWhatsapp = (typeof RESULTADOS_TESTE_WHATSAPP)[number];

export const testeConexaoWhatsappSchema = z.object({
  ok: z.boolean(),
  resultado: z.enum(RESULTADOS_TESTE_WHATSAPP),
  /** Status HTTP da resposta que decidiu o resultado; nulo quando não houve resposta. */
  httpStatus: z.number().int().nullable(),
});
export type TesteConexaoWhatsapp = z.infer<typeof testeConexaoWhatsappSchema>;
