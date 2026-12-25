import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';
import { MOTIVOS_TRANSFERENCIA_IA, INTENCOES_IA } from './ia-atendimento';

/**
 * Transferência da IA para a recepção (issue #176): motivo, resumo, contexto coletado e alerta de
 * conversa sem resposta. O resumo da conversa fica em `observacaoBot`.
 */

export const ATENDIMENTO_HUMANO_MINUTOS_MIN = 1;
export const ATENDIMENTO_HUMANO_MINUTOS_MAX = 1440;
/** Padrão de "Conversa sem resposta após N minutos" (confirmado pelo dev). */
export const ATENDIMENTO_HUMANO_MINUTOS_PADRAO = 15;

/** Texto do aviso gravado na conversa quando a IA transfere (autor Sistema). */
export const ROTULO_MOTIVO_TRANSFERENCIA: Readonly<
  Record<(typeof MOTIVOS_TRANSFERENCIA_IA)[number], string>
> = {
  SEM_RESPOSTA_NA_BASE: 'A IA não encontrou a resposta na base de conhecimento',
  PEDIDO_DE_AGENDA: 'Pedido de agenda',
  MIDIA_NAO_SUPORTADA: 'Mídia que a IA não interpreta',
  IA_INDISPONIVEL: 'IA indisponível',
  RESPOSTA_INVALIDA: 'Resposta da IA inválida',
  NUMERO_EM_BYPASS: 'Número em bypass do agente',
  RISCO_CLINICO: 'Risco clínico',
  PACIENTE_NAO_IDENTIFICADO: 'Paciente não identificado',
  SEM_HORARIO_DISPONIVEL: 'Sem horário disponível',
  AGENDAMENTO_NAO_ENCONTRADO: 'Agendamento não encontrado',
  CONTATO_OPT_OUT: 'Contato pediu para não receber mensagens automáticas',
};

const msg = (chave: string, params?: Record<string, number>) => () =>
  traduzirValidacao(`validacao.${chave}`, params);

/** `PUT /api/comercial-atendimento/atendimento-humano/configuracao`. */
export const atendimentoHumanoConfigInputSchema = z.strictObject({
  /** Minutos que a conversa pode ficar "Aguardando humano" antes do alerta de sem resposta. */
  minutosSemResposta: z
    .number({ error: msg('politica.numeroInvalido') })
    .int({ error: msg('politica.numeroInvalido') })
    .min(ATENDIMENTO_HUMANO_MINUTOS_MIN, {
      error: msg('politica.entre', {
        min: ATENDIMENTO_HUMANO_MINUTOS_MIN,
        max: ATENDIMENTO_HUMANO_MINUTOS_MAX,
      }),
    })
    .max(ATENDIMENTO_HUMANO_MINUTOS_MAX, {
      error: msg('politica.entre', {
        min: ATENDIMENTO_HUMANO_MINUTOS_MIN,
        max: ATENDIMENTO_HUMANO_MINUTOS_MAX,
      }),
    }),
});
export type AtendimentoHumanoConfigInput = z.infer<typeof atendimentoHumanoConfigInputSchema>;

export const atendimentoHumanoConfigSchema = z.object({
  minutosSemResposta: z.number().int(),
  atualizadoEm: z.iso.datetime().nullable(),
});
export type AtendimentoHumanoConfig = z.infer<typeof atendimentoHumanoConfigSchema>;

/** O que a IA entendeu e coletou antes de transferir (painel da conversa). */
export const transferenciaIaSchema = z.object({
  motivo: z.enum(MOTIVOS_TRANSFERENCIA_IA).nullable(),
  intencao: z.enum(INTENCOES_IA).nullable(),
  profissionalDesejado: z.string().nullable(),
  servico: z.string().nullable(),
  /** Desde quando a conversa aguarda a recepção. */
  aguardandoDesde: z.iso.datetime().nullable(),
});
export type TransferenciaIa = z.infer<typeof transferenciaIaSchema>;

/** Intenção detectada pela IA, como aparece no resumo e no painel da conversa. */
export const ROTULO_INTENCAO_IA: Readonly<Record<(typeof INTENCOES_IA)[number], string>> = {
  AGENDAR: 'Agendar consulta',
  REMARCAR: 'Remarcar consulta',
  CANCELAR: 'Cancelar consulta',
  DUVIDA_ADMINISTRATIVA: 'Dúvida administrativa',
  VALORES: 'Valores',
  LOCALIZACAO: 'Localização',
  LEAD_PROFISSIONAL: 'Profissional interessado em locar sala',
  RISCO_CLINICO: 'Risco clínico',
  OUTRO: 'Outro assunto',
};

/** `PUT /api/comercial-atendimento/atendimento-humano/leads` (#407). Vazio: sem responsável. */
export const responsavelLeadsInputSchema = z.strictObject({
  responsavelId: z
    .union([z.literal(''), z.uuid()])
    .nullish()
    .transform((valor) => valor || null),
});
export type ResponsavelLeadsInput = z.output<typeof responsavelLeadsInputSchema>;

export const responsavelLeadsSchema = z.object({
  responsavelId: z.uuid().nullable(),
  /** Usuários ativos, para o combobox. */
  responsaveis: z.array(z.object({ id: z.uuid(), nome: z.string() })),
});
export type ResponsavelLeads = z.infer<typeof responsavelLeadsSchema>;
