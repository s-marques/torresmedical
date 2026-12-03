import { z } from 'zod';
import { periodoDoDiaSchema } from './agendamento';

/**
 * IA de primeiro atendimento no WhatsApp (issue #174). Estes tipos descrevem o que o motor de
 * conversa recebe do modelo e o que registra de cada decisão (monitoramento: #177).
 */

/** O que a pessoa quer, segundo a IA. */
export const INTENCOES_IA = [
  'AGENDAR',
  'REMARCAR',
  'CANCELAR',
  'DUVIDA_ADMINISTRATIVA',
  'VALORES',
  'LOCALIZACAO',
  /** Profissional interessado em locar sala (vira negócio no pipeline). */
  'LEAD_PROFISSIONAL',
  'RISCO_CLINICO',
  'OUTRO',
] as const;
export type IntencaoIa = (typeof INTENCOES_IA)[number];

/** O que o motor fez com a mensagem. */
export const DECISOES_IA = [
  'RESPONDEU',
  'TRANSFERIU',
  'RISCO',
  /** Agenda automática (#175): ofereceu um horário reservado ou pediu confirmação. */
  'OFERECEU_HORARIO',
  'AGENDOU',
  'REAGENDOU',
  'CANCELOU',
  /** A pessoa pediu para não receber mais mensagens (#177). */
  'OPT_OUT',
] as const;
export type DecisaoIa = (typeof DECISOES_IA)[number];

/** Por que a conversa foi para a recepção. */
export const MOTIVOS_TRANSFERENCIA_IA = [
  'SEM_RESPOSTA_NA_BASE',
  'PEDIDO_DE_AGENDA',
  'MIDIA_NAO_SUPORTADA',
  'IA_INDISPONIVEL',
  'RESPOSTA_INVALIDA',
  'NUMERO_EM_BYPASS',
  'RISCO_CLINICO',
  /** Agenda automática (#175). */
  'PACIENTE_NAO_IDENTIFICADO',
  'SEM_HORARIO_DISPONIVEL',
  'AGENDAMENTO_NAO_ENCONTRADO',
  /** O contato pediu para não receber mensagens automáticas (#177). */
  'CONTATO_OPT_OUT',
] as const;
export type MotivoTransferenciaIa = (typeof MOTIVOS_TRANSFERENCIA_IA)[number];

/** Intenções atendidas pela agenda automática (#175): o código busca, reserva e grava. */
export const INTENCOES_DE_AGENDA: readonly IntencaoIa[] = ['AGENDAR', 'REMARCAR', 'CANCELAR'];

const textoCurto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((valor) => valor || null);

export const RESPOSTA_IA_MAX = 1000;

/** Resposta da pessoa ao horário oferecido ou ao pedido de confirmação (#175). */
export const RESPOSTAS_A_OFERTA = ['ACEITA', 'RECUSA'] as const;
export type RespostaAOferta = (typeof RESPOSTAS_A_OFERTA)[number];

const codigoCurto = z
  .string()
  .trim()
  .max(10)
  .nullish()
  .transform((valor) => valor || null);

/**
 * O que o modelo entendeu do pedido de agenda (#175). Só dados que a pessoa disse: os horários
 * são buscados e escritos pelo sistema, nunca pelo modelo. Profissional e tipo vêm pelo código da
 * lista enviada no prompt (`P1`, `T1`).
 */
export const agendaIaSchema = z.strictObject({
  profissional: codigoCurto,
  tipo: codigoCurto,
  /** Dia a partir do qual a pessoa quer (`AAAA-MM-DD`). */
  data: z.iso
    .date()
    .nullish()
    .catch(null)
    .transform((valor) => valor ?? null),
  periodo: periodoDoDiaSchema
    .nullish()
    .catch(null)
    .transform((valor) => valor ?? null),
  /** Número do agendamento escolhido na lista enviada pela assistente (1, 2, ...). */
  opcao: z
    .number()
    .int()
    .min(1)
    .nullish()
    .catch(null)
    .transform((valor) => valor ?? null),
  respostaAOferta: z
    .enum(RESPOSTAS_A_OFERTA)
    .nullish()
    .catch(null)
    .transform((valor) => valor ?? null),
});
export type AgendaIa = z.output<typeof agendaIaSchema>;

/** JSON que o modelo devolve. Qualquer outra forma é tratada como resposta inválida. */
export const respostaIaSchema = z.strictObject({
  intencao: z.enum(INTENCOES_IA),
  /** Texto para a pessoa. Vazio quando a base não tem a informação. */
  resposta: textoCurto(RESPOSTA_IA_MAX),
  /** `false` quando a base e as instruções não bastam para responder com segurança. */
  sabeResponder: z.boolean(),
  /** Sinal de urgência ou risco clínico na mensagem. */
  risco: z.boolean().default(false),
  profissionalDesejado: textoCurto(120),
  servico: textoCurto(120),
  agenda: agendaIaSchema.nullish().transform((valor) => valor ?? null),
});
export type RespostaIa = z.output<typeof respostaIaSchema>;

/**
 * Texto do protocolo de risco clínico. É um padrão provisório: o texto final e para quem a
 * transferência vai dependem da confirmação do dev (issue #174, "Precisa de confirmação").
 */
export const MENSAGEM_PROTOCOLO_RISCO =
  'Sinto muito pelo que você está passando. Eu sou uma assistente virtual e não posso avaliar ' +
  'situações de saúde. Se for uma emergência, ligue agora para o SAMU (192) ou vá ao pronto-socorro ' +
  'mais próximo. Já avisei nossa equipe, que vai falar com você o quanto antes.';

export const MENSAGEM_TRANSFERENCIA =
  'Não tenho essa informação com segurança. Vou chamar alguém da nossa equipe para continuar ' +
  'este atendimento. Aguarde um instante, por favor.';

/** Resposta quando a IA recebe áudio, imagem ou outro formato que ela não lê. */
export const MENSAGEM_MIDIA_NAO_SUPORTADA =
  'Não consigo abrir esse tipo de mensagem. Vou chamar alguém da nossa equipe para ajudar você.';
