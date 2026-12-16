import { z } from 'zod';
import {
  atendimentoStatusSchema,
  atendimentoTipoSchema,
} from '../consultorio-assistencial/prontuario';
import { agendamentoStatusSchema } from './agendamento';

/**
 * Histórico do paciente (botão "Histórico" da tela Pacientes, issue #386): os agendamentos e os
 * atendimentos dele, do mais recente ao mais antigo. Não é gravado: é montado na leitura a partir
 * da agenda e dos atendimentos, então inclui o que veio da migração do legado.
 *
 * - Um atendimento ligado a um agendamento (`Atendimento.agendamentoId`) aparece dentro do item
 *   do agendamento, não como item separado.
 * - Atendimento sem agendamento (ex.: aberto direto no prontuário) vira um item próprio.
 * - Só dados de agenda (data, profissional, tipo, status); nada do conteúdo clínico.
 */
export const PACIENTE_HISTORICO_ORIGENS = ['AGENDAMENTO', 'ATENDIMENTO'] as const;
export const pacienteHistoricoOrigemSchema = z.enum(PACIENTE_HISTORICO_ORIGENS);
export type PacienteHistoricoOrigem = z.infer<typeof pacienteHistoricoOrigemSchema>;

export const pacienteHistoricoAtendimentoSchema = z.object({
  id: z.string(),
  tipo: atendimentoTipoSchema.nullable(),
  status: atendimentoStatusSchema,
});
export type PacienteHistoricoAtendimento = z.infer<typeof pacienteHistoricoAtendimentoSchema>;

export const pacienteHistoricoAgendamentoSchema = z.object({
  /** Número exibido ao usuário ("Agendamento #1224"). */
  numero: z.number().int(),
  status: agendamentoStatusSchema,
  tipoAgendamento: z.string().nullable(),
  procedimento: z.string().nullable(),
  sala: z.string().nullable(),
});
export type PacienteHistoricoAgendamento = z.infer<typeof pacienteHistoricoAgendamentoSchema>;

export const pacienteHistoricoItemSchema = z.object({
  /** Id do agendamento ou, no item só de atendimento, do atendimento. */
  id: z.string(),
  origem: pacienteHistoricoOrigemSchema,
  /** Início do agendamento ou, no atendimento avulso, quando ele aconteceu (ISO, UTC). */
  data: z.iso.datetime(),
  profissional: z.string().nullable(),
  agendamento: pacienteHistoricoAgendamentoSchema.nullable(),
  atendimento: pacienteHistoricoAtendimentoSchema.nullable(),
});
export type PacienteHistoricoItem = z.infer<typeof pacienteHistoricoItemSchema>;

export const pacienteHistoricoSchema = z.object({
  data: z.array(pacienteHistoricoItemSchema),
});
export type PacienteHistorico = z.infer<typeof pacienteHistoricoSchema>;
