import { z } from 'zod';
import { MOTIVOS_TRANSFERENCIA_IA } from './ia-atendimento';
import { dataSchemaOpcional, PERIODO_CONSULTA_INVALIDO } from './periodo-vendas';

/**
 * Monitoramento da IA e controles de LGPD do atendimento automatizado (issue #177): indicadores
 * por número e período, aviso de atendimento automatizado com registro de consentimento e opt-out.
 */

/** Versão do aviso de atendimento automatizado; muda quando o texto muda. */
export const CONSENTIMENTO_IA_VERSAO = '2026-12';

/** Enviado junto da primeira resposta da IA a um contato (uma vez por contato). */
export const AVISO_ATENDIMENTO_AUTOMATIZADO =
  'Você está falando com a assistente virtual da clínica. Ao continuar esta conversa, você ' +
  'concorda com o tratamento dos seus dados para o atendimento. Para não receber mais mensagens ' +
  'automáticas, responda PARAR a qualquer momento.';

export const MENSAGEM_OPT_OUT_CONFIRMADO =
  'Pronto, você não receberá mais mensagens automáticas da clínica. Se mudar de ideia, ' +
  'responda VOLTAR.';

export const MENSAGEM_OPT_IN_CONFIRMADO =
  'Combinado, voltaremos a enviar mensagens da clínica. Para parar, responda PARAR.';

export type ComandoOptOut = 'OPT_OUT' | 'OPT_IN';

const COMANDOS_OPT_OUT: ReadonlySet<string> = new Set([
  'parar',
  'pare',
  'sair',
  'cancelar inscricao',
  'descadastrar',
  'nao quero receber',
  'nao quero receber mensagens',
  'nao quero mais receber',
  'nao quero mais receber mensagens',
  'nao enviar mensagens',
  'stop',
  'unsubscribe',
]);

const COMANDOS_OPT_IN: ReadonlySet<string> = new Set([
  'voltar',
  'quero receber',
  'quero receber mensagens',
  'retomar',
  'start',
]);

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z\s]/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * Pedido de parar ou voltar a receber mensagens. Lista fixa e mensagem inteira (sem IA): "quero
 * parar de pagar" ou "não quero receber o resultado" não contam.
 */
export function detectarComandoOptOut(texto: string): ComandoOptOut | null {
  const normal = normalizar(texto);
  if (COMANDOS_OPT_OUT.has(normal)) return 'OPT_OUT';
  if (COMANDOS_OPT_IN.has(normal)) return 'OPT_IN';
  return null;
}

/** `GET /api/comercial-atendimento/ia-monitoramento?de=&ate=&canalId=&profissionalId=`. */
export const iaMonitoramentoQuerySchema = z
  .object({
    de: dataSchemaOpcional('inicial'),
    ate: dataSchemaOpcional('final'),
    canalId: z.uuid().optional(),
    profissionalId: z.uuid().optional(),
  })
  .refine(({ de, ate }) => !de || !ate || de <= ate, {
    error: PERIODO_CONSULTA_INVALIDO,
    path: ['ate'],
  });
export type IaMonitoramentoQuery = z.infer<typeof iaMonitoramentoQuerySchema>;

export const iaMonitoramentoSchema = z.object({
  periodo: z.object({ de: z.iso.datetime(), ate: z.iso.datetime() }),
  /** Conversas com mensagem recebida no período. */
  conversas: z.number().int(),
  /** Com decisão da IA e sem transferência para a recepção. */
  resolvidasPelaIa: z.number().int(),
  transferidas: z.number().int(),
  transferidasPorMotivo: z.array(
    z.object({ motivo: z.enum(MOTIVOS_TRANSFERENCIA_IA).nullable(), total: z.number().int() }),
  ),
  /** Agendamentos feitos ou remarcados pela IA. */
  agendamentos: z.number().int(),
  /** Conversas em que a IA abriu um negócio (lead de profissional). */
  conversoesLead: z.number().int(),
  /** Média, em segundos, entre a primeira mensagem recebida e a primeira resposta. */
  tempoPrimeiraRespostaSegundos: z.number().int().nullable(),
  /** Conversas que passaram do limite sem a recepção responder. */
  semResposta: z.number().int(),
  lgpd: z.object({
    /** Contatos que receberam o aviso de atendimento automatizado no período. */
    avisosEnviados: z.number().int(),
    optOuts: z.number().int(),
    optIns: z.number().int(),
    /** Contatos com opt-out ativo hoje. */
    contatosEmOptOut: z.number().int(),
  }),
});
export type IaMonitoramento = z.infer<typeof iaMonitoramentoSchema>;

/** `POST .../ia-monitoramento/contatos/:id/opt-out`: a recepção registra ou desfaz o opt-out. */
export const optOutContatoInputSchema = z.strictObject({ ativo: z.boolean() });
export type OptOutContatoInput = z.infer<typeof optOutContatoInputSchema>;

export const optOutContatoSchema = z.object({
  contatoId: z.uuid(),
  optOutEm: z.iso.datetime().nullable(),
});
export type OptOutContato = z.infer<typeof optOutContatoSchema>;
