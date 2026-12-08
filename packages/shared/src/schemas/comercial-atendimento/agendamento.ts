import { z } from 'zod';
import { erroObrigatorio } from '../common/obrigatorio';
import { profissionalCorSchema } from '../gestao-profissionais/profissional';

export const AGENDAMENTO_DURACAO_PADRAO = 30;
export const AGENDAMENTO_DURACAO_MAX = 1440;
export const AGENDAMENTO_OBSERVACOES_MAX = 2000;
export const AGENDAMENTO_VALOR_MAX = 99_999_999.99;
/** Maior intervalo (em dias) aceito na consulta do calendário. */
export const AGENDA_PERIODO_MAX_DIAS = 31;

/**
 * Status do agendamento. Agendado, Confirmado, Check-in, Cancelado e Reagendar vêm da legenda
 * da tela; Atendido e Faltou aparecem no modal de detalhe e nos botões do inventário.
 * Aguardando e Em Atendimento vêm do filtro da tela Atendimento Médico (#38), onde "Atender"
 * grava `EM_ATENDIMENTO`. A criação sempre grava `AGENDADO`.
 */
export const AGENDAMENTO_STATUS = [
  'AGENDADO',
  'CONFIRMADO',
  'CHECK_IN',
  'CANCELADO',
  'REAGENDAR',
  'ATENDIDO',
  'FALTOU',
  'AGUARDANDO',
  'EM_ATENDIMENTO',
] as const;
export const agendamentoStatusSchema = z.enum(AGENDAMENTO_STATUS, { error: 'Status inválido' });
export type AgendamentoStatus = z.infer<typeof agendamentoStatusSchema>;

export const AGENDAMENTO_STATUS_ROTULOS: Record<AgendamentoStatus, string> = {
  AGENDADO: 'Agendado',
  CONFIRMADO: 'Confirmado',
  CHECK_IN: 'Check-in',
  CANCELADO: 'Cancelado',
  REAGENDAR: 'Reagendar',
  ATENDIDO: 'Atendido',
  FALTOU: 'Faltou',
  AGUARDANDO: 'Aguardando',
  EM_ATENDIMENTO: 'Em Atendimento',
};

/**
 * Confirmação da presença, independente do status (issue #287). Vem do campo `confirmado` do
 * legado e preserva "confirmou, mas faltou".
 */
export const AGENDAMENTO_CONFIRMACAO = [
  'PENDENTE',
  'CONFIRMADO',
  'REAGENDAR',
  'CANCELADO',
] as const;
export const agendamentoConfirmacaoSchema = z.enum(AGENDAMENTO_CONFIRMACAO, {
  error: 'Confirmação inválida',
});
export type AgendamentoConfirmacao = z.infer<typeof agendamentoConfirmacaoSchema>;

export const AGENDAMENTO_CONFIRMACAO_ROTULOS: Record<AgendamentoConfirmacao, string> = {
  PENDENTE: 'Pendente',
  CONFIRMADO: 'Confirmado',
  REAGENDAR: 'Reagendar',
  CANCELADO: 'Cancelado',
};

/**
 * De onde veio o agendamento (issue #175): a recepção (tela Agenda e demais telas) ou a IA de
 * primeiro atendimento no WhatsApp. O selo "IA/WhatsApp" aparece na Agenda e na Recepção.
 */
export const AGENDAMENTO_ORIGENS = ['RECEPCAO', 'IA_WHATSAPP'] as const;
export const agendamentoOrigemSchema = z.enum(AGENDAMENTO_ORIGENS);
export type AgendamentoOrigem = z.infer<typeof agendamentoOrigemSchema>;

/**
 * Mapa de status do legado (`agendamentos.status`) para o novo, usado pela migração (#178).
 * `realizado` vira `ATENDIDO` (decisão do dev na #287).
 */
export const AGENDAMENTO_STATUS_LEGADO: Record<string, AgendamentoStatus> = {
  agendado: 'AGENDADO',
  confirmado: 'CONFIRMADO',
  aguardando: 'AGUARDANDO',
  em_atendimento: 'EM_ATENDIMENTO',
  atendido: 'ATENDIDO',
  realizado: 'ATENDIDO',
  faltou: 'FALTOU',
  cancelado: 'CANCELADO',
  reagendar: 'REAGENDAR',
};

/** Mapa de `agendamentos.confirmado` do legado para a confirmação nova. */
export const AGENDAMENTO_CONFIRMACAO_LEGADO: Record<string, AgendamentoConfirmacao> = {
  pendente: 'PENDENTE',
  confirmado: 'CONFIRMADO',
  reagendar: 'REAGENDAR',
  cancelado: 'CANCELADO',
};

/** Recorrência do modal "Agendamento recorrente" (issue #287). */
export const RECORRENCIA_FREQUENCIAS = ['SEMANAL', 'QUINZENAL'] as const;
export const recorrenciaFrequenciaSchema = z.enum(RECORRENCIA_FREQUENCIAS, {
  error: 'Frequência inválida',
});
export type RecorrenciaFrequencia = z.infer<typeof recorrenciaFrequenciaSchema>;

export const RECORRENCIA_FREQUENCIA_DIAS: Record<RecorrenciaFrequencia, number> = {
  SEMANAL: 7,
  QUINZENAL: 14,
};

/** Total de agendamentos da série (o primeiro inclusive). */
export const RECORRENCIA_OCORRENCIAS_MIN = 2;
export const RECORRENCIA_OCORRENCIAS_MAX = 52;

export const recorrenciaSchema = z.strictObject({
  frequencia: recorrenciaFrequenciaSchema,
  ocorrencias: z
    .number({ error: 'Informe a quantidade de agendamentos da série' })
    .int({ error: 'A quantidade deve ser um número inteiro' })
    .min(RECORRENCIA_OCORRENCIAS_MIN, {
      error: `A série deve ter pelo menos ${RECORRENCIA_OCORRENCIAS_MIN} agendamentos`,
    })
    .max(RECORRENCIA_OCORRENCIAS_MAX, {
      error: `A série deve ter no máximo ${RECORRENCIA_OCORRENCIAS_MAX} agendamentos`,
    }),
});

export type Recorrencia = z.infer<typeof recorrenciaSchema>;

/** Situações em que o agendamento ainda pode ser cancelado (issue #162). */
export const AGENDAMENTO_STATUS_CANCELAVEIS: readonly AgendamentoStatus[] = [
  'AGENDADO',
  'CONFIRMADO',
  'REAGENDAR',
];

/**
 * Status que a Agenda troca no detalhe do agendamento (seletor "Status", pedido da cliente e
 * confirmado pelo dev). Cancelar continua no botão próprio, que pede o motivo (#162); Aguardando e
 * Em Atendimento são da Recepção e do médico.
 */
export const AGENDA_STATUS_ALTERAVEIS = [
  'AGENDADO',
  'CONFIRMADO',
  'CHECK_IN',
  'REAGENDAR',
  'FALTOU',
  'ATENDIDO',
] as const satisfies readonly AgendamentoStatus[];
export type AgendaStatusAlteravel = (typeof AGENDA_STATUS_ALTERAVEIS)[number];

/** `PATCH /api/comercial-atendimento/agendamentos/:id/status`. */
export const updateAgendamentoStatusSchema = z.strictObject({
  status: z.enum(AGENDA_STATUS_ALTERAVEIS, { error: 'Status inválido' }),
});
export type UpdateAgendamentoStatusInput = z.infer<typeof updateAgendamentoStatusSchema>;

/** Ordem da legenda no rodapé da tela. */
export const AGENDAMENTO_STATUS_LEGENDA = [
  'AGENDADO',
  'CONFIRMADO',
  'CHECK_IN',
  'CANCELADO',
  'REAGENDAR',
] as const satisfies readonly AgendamentoStatus[];

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const MSG_PACIENTE = 'Selecione o paciente.';
const MSG_PROFISSIONAL = 'Selecione o profissional.';

const uuidObrigatorio = (mensagem: string) =>
  z.uuid({ error: mensagem }).min(1, { error: mensagem });

const valorOpcional = z
  .union([
    z.literal(''),
    z
      .number({ error: 'Valor inválido' })
      .min(0, { error: 'O valor não pode ser negativo' })
      .max(AGENDAMENTO_VALOR_MAX, { error: 'Valor muito alto' }),
  ])
  .nullish()
  .transform((valor) => (typeof valor === 'number' ? valor : null));

const duracaoSchema = z
  .number({ error: 'Informe a duração em minutos' })
  .int({ error: 'A duração deve ser um número inteiro de minutos' })
  .min(1, { error: 'A duração deve ser de pelo menos 1 minuto' })
  .max(AGENDAMENTO_DURACAO_MAX, {
    error: `A duração deve ser de no máximo ${AGENDAMENTO_DURACAO_MAX} minutos`,
  });

const horaSchema = z
  .string({ error: erroObrigatorio('Hora', 'f') })
  .regex(HORA, { error: 'Hora inválida (HH:MM)' });

const salaSchema = z.uuid({ error: erroObrigatorio('Sala', 'f') });

const idOpcional = (mensagem: string) =>
  z
    .union([z.literal(''), z.uuid({ error: mensagem })])
    .nullish()
    .transform((valor) => valor || null);

/** `POST /api/comercial-atendimento/agendamentos`: campos do modal "Novo Agendamento". */
export const createAgendamentoSchema = z.strictObject({
  pacienteId: uuidObrigatorio(MSG_PACIENTE),
  profissionalId: uuidObrigatorio(MSG_PROFISSIONAL),
  /** Sala obrigatória (issue #136): o agendamento ocupa uma sala no intervalo de horário. */
  salaId: salaSchema,
  data: z.iso.date({ error: erroObrigatorio('Data', 'f') }),
  hora: horaSchema,
  duracaoMinutos: duracaoSchema.default(AGENDAMENTO_DURACAO_PADRAO),
  tipoAgendamentoId: z
    .union([z.literal(''), z.uuid({ error: 'Tipo inválido' })])
    .nullish()
    .transform((valor) => valor || null),
  valor: valorOpcional,
  convenio: z.boolean({ error: 'Valor inválido' }).default(false),
  /** Procedimento (#287); só quando o tipo permite procedimento. */
  produtoId: idOpcional('Procedimento inválido'),
  /** Qual convênio ou permuta (#287); implica `convenio` verdadeiro. */
  convenioFormaPagamentoId: idOpcional('Convênio inválido'),
  /** Pacote do paciente (#287); só quando o tipo permite pacote. */
  pacoteId: idOpcional('Pacote inválido'),
  /** "Agendamento recorrente" (#287): repete o agendamento na mesma hora e dia da semana. */
  recorrencia: recorrenciaSchema.nullish().transform((valor) => valor ?? null),
  observacoes: z
    .string()
    .trim()
    .max(AGENDAMENTO_OBSERVACOES_MAX, {
      error: `As observações devem ter no máximo ${AGENDAMENTO_OBSERVACOES_MAX} caracteres`,
    })
    .nullish()
    .transform((valor) => valor || null),
});

export type CreateAgendamentoInput = z.infer<typeof createAgendamentoSchema>;
export type AgendamentoFormulario = z.input<typeof createAgendamentoSchema>;

/**
 * `PATCH /api/comercial-atendimento/agendamentos/:id`: reagendamento. Decisão do dev na #136:
 * a edição troca só sala, data, hora e duração, sempre com as mesmas validações da criação.
 */
export const updateAgendamentoSchema = z
  .strictObject({
    salaId: salaSchema.optional(),
    data: z.iso.date({ error: erroObrigatorio('Data', 'f') }).optional(),
    hora: horaSchema.optional(),
    duracaoMinutos: duracaoSchema.optional(),
  })
  .refine((v) => Object.values(v).some((campo) => campo !== undefined), {
    error: 'Informe ao menos um campo para alterar',
  });

export type UpdateAgendamentoInput = z.infer<typeof updateAgendamentoSchema>;
export type UpdateAgendamentoFormulario = z.input<typeof updateAgendamentoSchema>;

/** `GET /api/comercial-atendimento/agendamentos/sala-sugerida`: sala do contrato do profissional. */
export const salaSugeridaQuerySchema = z.strictObject({
  profissionalId: z.uuid({ error: 'Profissional inválido' }),
  data: z.iso.date({ error: erroObrigatorio('Data', 'f') }),
  hora: horaSchema,
});

export type SalaSugeridaQuery = z.infer<typeof salaSugeridaQuerySchema>;

export const salaSugeridaSchema = z.object({
  salaId: z.uuid().nullable(),
  salaNome: z.string().nullable(),
});

export type SalaSugerida = z.infer<typeof salaSugeridaSchema>;

/** Faixa do dia pedida pelo paciente: manhã (antes das 12h), tarde (12h–18h) e noite (18h em diante). */
export const PERIODOS_DO_DIA = ['MANHA', 'TARDE', 'NOITE'] as const;
export const periodoDoDiaSchema = z.enum(PERIODOS_DO_DIA, { error: 'Período inválido' });
export type PeriodoDoDia = z.infer<typeof periodoDoDiaSchema>;

/** Quantos dias à frente a busca de horários livres olha, no máximo. */
export const HORARIOS_LIVRES_DIAS_MAX = 31;
export const HORARIOS_LIVRES_LIMITE_MAX = 50;

/**
 * `GET /api/comercial-atendimento/agendamentos/horarios-livres` (issue #175): horários em que o
 * profissional atende e a sala do contrato dele está livre, com a duração do tipo (ou a informada).
 */
export const horariosLivresQuerySchema = z
  .strictObject({
    profissionalId: z.uuid({ error: 'Profissional inválido' }),
    tipoAgendamentoId: z.uuid({ error: 'Tipo de agendamento inválido' }).optional(),
    duracaoMinutos: z.coerce
      .number({ error: 'Duração inválida' })
      .int({ error: 'Duração inválida' })
      .min(1, { error: 'Duração inválida' })
      .max(AGENDAMENTO_DURACAO_MAX, { error: 'Duração inválida' })
      .optional(),
    de: z.iso.date({ error: erroObrigatorio('Data inicial', 'f') }),
    ate: z.iso.date({ error: 'Data final inválida' }).optional(),
    periodo: periodoDoDiaSchema.optional(),
    limite: z.coerce
      .number({ error: 'Limite inválido' })
      .int({ error: 'Limite inválido' })
      .min(1, { error: 'Limite inválido' })
      .max(HORARIOS_LIVRES_LIMITE_MAX, { error: 'Limite inválido' })
      .default(10),
  })
  .superRefine((q, ctx) => {
    if (!q.ate) return;
    const dias = (Date.parse(q.ate) - Date.parse(q.de)) / 86_400_000;
    if (dias < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['ate'],
        message: 'A data final deve ser igual ou posterior à inicial',
      });
    } else if (dias >= HORARIOS_LIVRES_DIAS_MAX) {
      ctx.addIssue({
        code: 'custom',
        path: ['ate'],
        message: `O período deve ter no máximo ${HORARIOS_LIVRES_DIAS_MAX} dias`,
      });
    }
  });

export type HorariosLivresQuery = z.infer<typeof horariosLivresQuerySchema>;

export const horarioLivreSchema = z.object({
  /** Dia (`AAAA-MM-DD`) e hora (`HH:MM`) no fuso da clínica. */
  data: z.iso.date(),
  hora: z.string(),
  /** Instante de início (ISO 8601, UTC). */
  inicio: z.iso.datetime(),
  duracaoMinutos: z.number().int(),
  salaId: z.uuid(),
  salaNome: z.string(),
});

export type HorarioLivre = z.infer<typeof horarioLivreSchema>;

export const horariosLivresSchema = z.object({ data: z.array(horarioLivreSchema) });

export type HorariosLivres = z.infer<typeof horariosLivresSchema>;

/** `GET /api/comercial-atendimento/agendamentos`: intervalo do calendário (inclusive) e profissional. */
export const listAgendamentosQuerySchema = z
  .strictObject({
    inicio: z.iso.date({ error: 'Data inicial inválida' }),
    fim: z.iso.date({ error: 'Data final inválida' }),
    profissionalId: z.uuid({ error: 'Profissional inválido' }).optional(),
  })
  .superRefine((q, ctx) => {
    const dias = (Date.parse(q.fim) - Date.parse(q.inicio)) / 86_400_000;
    if (dias < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['fim'],
        message: 'A data final deve ser igual ou posterior à inicial',
      });
    } else if (dias >= AGENDA_PERIODO_MAX_DIAS) {
      ctx.addIssue({
        code: 'custom',
        path: ['fim'],
        message: `O período deve ter no máximo ${AGENDA_PERIODO_MAX_DIAS} dias`,
      });
    }
  });

export type ListAgendamentosQuery = z.infer<typeof listAgendamentosQuerySchema>;

export const agendamentoSchema = z.object({
  id: z.uuid(),
  /** Número exibido ao usuário ("Agendamento #1224"). */
  numero: z.number().int(),
  pacienteId: z.uuid(),
  pacienteNome: z.string(),
  profissionalId: z.uuid(),
  profissionalNome: z.string(),
  profissionalCor: profissionalCorSchema,
  /** Nula só nos agendamentos anteriores à #136, até alguém editar e escolher a sala. */
  salaId: z.uuid().nullable(),
  salaNome: z.string().nullable(),
  tipoAgendamentoId: z.uuid().nullable(),
  tipoNome: z.string().nullable(),
  /** Instante de início (ISO 8601, UTC). */
  inicio: z.iso.datetime(),
  duracaoMinutos: z.number().int(),
  valor: z.number().nullable(),
  convenio: z.boolean(),
  observacoes: z.string().nullable(),
  status: agendamentoStatusSchema,
  confirmacao: agendamentoConfirmacaoSchema,
  /** Data da confirmação (ISO 8601, UTC). */
  confirmadoEm: z.iso.datetime().nullable(),
  produtoId: z.uuid().nullable(),
  produtoNome: z.string().nullable(),
  convenioFormaPagamentoId: z.uuid().nullable(),
  convenioNome: z.string().nullable(),
  /** Agrupador da série recorrente; `null` = agendamento avulso. */
  recorrenciaId: z.uuid().nullable(),
  pacoteId: z.uuid().nullable(),
  pacoteNome: z.string().nullable(),
  origem: agendamentoOrigemSchema,
});

export type Agendamento = z.infer<typeof agendamentoSchema>;

export const agendamentoListaSchema = z.object({ data: z.array(agendamentoSchema) });

export type AgendamentoLista = z.infer<typeof agendamentoListaSchema>;

/** Profissional ativo do calendário: coluna da visão Dia e opção do filtro. */
export const agendaProfissionalSchema = z.object({
  id: z.uuid(),
  nome: z.string(),
  especialidade: z.string().nullable(),
  cor: profissionalCorSchema,
});

export type AgendaProfissional = z.infer<typeof agendaProfissionalSchema>;

export const agendaProfissionaisSchema = z.object({ data: z.array(agendaProfissionalSchema) });
