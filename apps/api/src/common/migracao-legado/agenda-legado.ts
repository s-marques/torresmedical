import {
  AGENDAMENTO_CONFIRMACAO_LEGADO,
  AGENDAMENTO_STATUS_LEGADO,
  BLOQUEIO_MOTIVO_ROTULOS,
  type BloqueioMotivo,
} from '@torres/shared';
import { textoLegado } from './cadastros-legado';
import { datasOriginais, decimalLegado } from './catalogos-legado';
import { ANO_MINIMO_PLAUSIVEL } from './contexto-migracao';
import { converterDataLegado, converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `agenda` da migração (#178). Decisões: #287 (agendamento), #288
 * (confirmações) e #291 (pacotes). A carga (`carga-agenda.ts`) resolve as FKs pelo de-para.
 */

type Texto = string | null | undefined;

export const MOTIVOS_RECUSA_AGENDA = {
  semNome: 'SEM_NOME',
  pacienteNaoMigrado: 'PACIENTE_NAO_MIGRADO',
  profissionalNaoMigrado: 'PROFISSIONAL_NAO_MIGRADO',
  agendamentoNaoMigrado: 'AGENDAMENTO_NAO_MIGRADO',
  pacoteNaoMigrado: 'PACOTE_NAO_MIGRADO',
  /** Datas de 1968 e 1981 (erro de digitação sem correção segura), decisão do dev na #178. */
  dataForaDoPeriodo: 'DATA_FORA_DO_PERIODO',
  statusDesconhecido: 'STATUS_DESCONHECIDO',
  horarioInvalido: 'HORARIO_INVALIDO',
  itemSemProduto: 'ITEM_SEM_PRODUTO',
  tipoNaoMigrado: 'TIPO_NAO_MIGRADO',
  confirmacaoDesconhecida: 'CONFIRMACAO_DESCONHECIDA',
  envioJaRegistrado: 'ENVIO_JA_REGISTRADO_NO_SISTEMA_NOVO',
} as const;

function semAcento(texto: string): string {
  return texto.normalize('NFD').replaceAll(/[̀-ͯ]/g, '').toLowerCase();
}

// Tipos de agendamento

/** Nomes do legado que viram outro tipo (#287): "Reunião Online" não existe em `tipos_agendamento`. */
const SINONIMOS_TIPO: Readonly<Record<string, string>> = {
  'reuniao online': 'Reunião',
};

/**
 * Nome do tipo citado em `agendamentos.tipo` (texto, sem FK), pronto para casar sem diferenciar
 * maiúsculas com `TipoAgendamento.nome`. `null` quando vazio (fica sem tipo).
 */
export function nomeTipoAgendamentoLegado(tipo: Texto): string | null {
  const nome = textoLegado(tipo);
  if (!nome) return null;
  return SINONIMOS_TIPO[semAcento(nome)] ?? nome;
}

export interface TipoAgendamentoLegadoLinha {
  id: number;
  nome: Texto;
  permite_procedimento: boolean | null;
  cor: Texto;
  duracao_padrao: number | null;
  ativo: boolean | null;
  permite_pacote: boolean | null;
  is_soroterapia: boolean | null;
  created_at: Texto;
}

export function montarTipoAgendamentoLegado(
  linha: TipoAgendamentoLegadoLinha,
): { nome: string; dados: Record<string, unknown> } | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  return {
    nome,
    dados: {
      nome,
      cor: textoLegado(linha.cor),
      duracaoMinutos: linha.duracao_padrao ?? 30,
      permiteProcedimento: linha.permite_procedimento === true,
      permitePacote: linha.permite_pacote === true,
      soroterapia: linha.is_soroterapia === true,
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, null),
    },
  };
}

// Horários de atendimento

/** `time` do legado ("08:00:00") → "HH:MM". */
export function horaLegado(valor: Texto): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(valor?.trim() ?? '');
  return m ? `${m[1]}:${m[2]}` : null;
}

export interface HorarioLegadoLinha {
  id: number;
  profissional_id: number;
  dia_semana: number | null;
  hora_inicio: Texto;
  hora_fim: Texto;
  intervalo_inicio: Texto;
  intervalo_fim: Texto;
  ativo: boolean | null;
  created_at: Texto;
}

/**
 * `horarios` → `HorarioAtendimento` semanal. O dia da semana segue a mesma convenção (0 = domingo
 * a 6 = sábado). `null` quando o dia ou o intervalo de horas é inválido.
 */
export function montarHorarioLegado(linha: HorarioLegadoLinha): Record<string, unknown> | null {
  const inicio = horaLegado(linha.hora_inicio);
  const fim = horaLegado(linha.hora_fim);
  const dia = linha.dia_semana;
  if (dia === null || dia < 0 || dia > 6 || !inicio || !fim || fim <= inicio) return null;
  return {
    tipo: 'SEMANAL',
    diaSemana: dia,
    data: null,
    inicio,
    fim,
    almocoInicio: horaLegado(linha.intervalo_inicio),
    almocoFim: horaLegado(linha.intervalo_fim),
    ...datasOriginais(linha.created_at, null),
  };
}

// Bloqueios de agenda

export interface BloqueioLegadoLinha {
  id: number;
  profissional_id: number;
  data_inicio: string;
  data_fim: string;
  motivo: Texto;
  recorrente: boolean | null;
  created_at: Texto;
}

const MOTIVO_POR_ROTULO = new Map<string, BloqueioMotivo>(
  Object.entries(BLOQUEIO_MOTIVO_ROTULOS).map(([motivo, rotulo]) => [
    semAcento(rotulo),
    motivo as BloqueioMotivo,
  ]),
);

const INICIO_DO_DIA = '00:00';
const FIM_DO_DIA = '23:59';

/**
 * `bloqueios` → `BloqueioAgenda`. O legado guarda início e fim com hora: o bloqueio de 00:00 a
 * 23:59 vira dia inteiro (período, quando passa de um dia); o que tem hora dentro de um mesmo dia
 * vira "horário específico". O motivo é o rótulo do novo (mesmos textos); outro texto vira "Outro".
 */
export function montarBloqueioLegado(linha: BloqueioLegadoLinha): {
  dados: Record<string, unknown>;
  avisos: string[];
} {
  const avisos: string[] = [];
  const [diaInicio = '', horaInicioTexto] = linha.data_inicio.trim().split(/\s+/);
  const [diaFim = '', horaFimTexto] = linha.data_fim.trim().split(/\s+/);
  const horaInicio = horaLegado(horaInicioTexto) ?? INICIO_DO_DIA;
  const horaFim = horaLegado(horaFimTexto) ?? FIM_DO_DIA;
  const porHorario =
    diaInicio === diaFim &&
    (horaInicio !== INICIO_DO_DIA || horaFim < FIM_DO_DIA) &&
    horaFim > horaInicio;

  const motivoTexto = textoLegado(linha.motivo);
  let motivo = motivoTexto ? MOTIVO_POR_ROTULO.get(semAcento(motivoTexto)) : undefined;
  if (!motivo) {
    motivo = 'OUTRO';
    if (motivoTexto) avisos.push('MOTIVO_DESCONHECIDO_VIROU_OUTRO');
  }
  if (linha.recorrente) avisos.push('BLOQUEIO_RECORRENTE_MIGRADO_SEM_REPETICAO');

  return {
    dados: {
      dataInicio: converterDataLegado(diaInicio),
      dataFim: converterDataLegado(porHorario ? diaInicio : diaFim),
      tipo: porHorario ? 'HORARIO' : 'DIA_INTEIRO',
      horaInicio: porHorario ? horaInicio : null,
      horaFim: porHorario ? horaFim : null,
      motivo,
      ...datasOriginais(linha.created_at, null),
    },
    avisos,
  };
}

// Pacotes (#291)

export interface PacoteLegadoLinha {
  id: number;
  cliente_id: number;
  profissional_id: number | null;
  nome: Texto;
  descricao: Texto;
  quantidade_total: number | null;
  quantidade_usada: number | null;
  valor_total: Texto;
  data_inicio: Texto;
  data_vencimento: Texto;
  status: Texto;
  observacoes: Texto;
  created_at: Texto;
  updated_at: Texto;
}

/** `pacotes` → `Pacote` (sem paciente e profissional, que a carga resolve). */
export function montarPacoteLegado(linha: PacoteLegadoLinha): Record<string, unknown> | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  return {
    nome,
    descricao: textoLegado(linha.descricao),
    valorTotal: decimalLegado(linha.valor_total) ?? 0,
    dataInicio: linha.data_inicio ? converterDataLegado(linha.data_inicio) : null,
    dataVencimento: linha.data_vencimento ? converterDataLegado(linha.data_vencimento) : null,
    observacoes: textoLegado(linha.observacoes),
    sessoesTotal: linha.quantidade_total ?? 0,
    sessoesUsadas: linha.quantidade_usada ?? 0,
    // Finalizado e Vencido são calculados na leitura; só o cancelado é gravado.
    status: semAcento(linha.status ?? '') === 'cancelado' ? 'CANCELADO' : 'ATIVO',
    ...datasOriginais(linha.created_at, linha.updated_at),
  };
}

export interface PacoteItemLegadoLinha {
  id: number;
  pacote_id: number;
  produto_id: number | null;
  nome: Texto;
  quantidade_total: number | null;
  valor_unitario: Texto;
}

export function montarPacoteItemLegado(
  linha: PacoteItemLegadoLinha,
  posicao: number,
): Record<string, unknown> {
  return {
    descricao: textoLegado(linha.nome) ?? 'Item',
    quantidade: linha.quantidade_total ?? 1,
    valorUnitario: decimalLegado(linha.valor_unitario) ?? 0,
    posicao,
  };
}

// Agendamentos (#287)

export interface AgendamentoLegadoLinha {
  id: number;
  cliente_id: number;
  profissional_id: number;
  data_hora: string;
  duracao: number | null;
  status: Texto;
  tipo: Texto;
  observacoes: Texto;
  valor: Texto;
  confirmado: Texto;
  data_confirmacao: Texto;
  cancelado_em: Texto;
  motivo_cancelamento: Texto;
  recorrencia_id: number | null;
  pacote_id: number | null;
  produto_id: number | null;
  convenio_id: number | null;
  created_at: Texto;
  updated_at: Texto;
}

export type AgendamentoMontado =
  | { recusa: string }
  | { dados: Record<string, unknown>; nomeTipo: string | null; cancelado: boolean };

/**
 * `agendamentos` → `Agendamento` (sem as FKs, que a carga resolve). Status e confirmação pelos
 * mapas da #287; `realizado` vira ATENDIDO. Data anterior a 2000 é recusada (#178).
 */
export function montarAgendamentoLegado(linha: AgendamentoLegadoLinha): AgendamentoMontado {
  const inicio = converterTimestampLegado(linha.data_hora);
  if (inicio.getUTCFullYear() < ANO_MINIMO_PLAUSIVEL) {
    return { recusa: MOTIVOS_RECUSA_AGENDA.dataForaDoPeriodo };
  }
  const statusLegado = (linha.status ?? '').trim().toLowerCase();
  const status = AGENDAMENTO_STATUS_LEGADO[statusLegado];
  if (!status) return { recusa: MOTIVOS_RECUSA_AGENDA.statusDesconhecido };
  const confirmacao =
    AGENDAMENTO_CONFIRMACAO_LEGADO[(linha.confirmado ?? '').trim().toLowerCase()] ?? 'PENDENTE';
  return {
    nomeTipo: nomeTipoAgendamentoLegado(linha.tipo),
    cancelado: status === 'CANCELADO',
    dados: {
      inicio,
      duracaoMinutos: linha.duracao ?? 30,
      valor: decimalLegado(linha.valor),
      observacoes: textoLegado(linha.observacoes),
      status,
      confirmacao,
      confirmadoEm: linha.data_confirmacao
        ? converterTimestampLegado(linha.data_confirmacao)
        : null,
      convenio: linha.convenio_id != null,
      origem: 'RECEPCAO',
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

/**
 * Cancelamento do agendamento cancelado (#287): motivo "Outro" com o texto livre do legado. Sem
 * `cancelado_em` (a maioria dos cancelados do legado), vale a última alteração do agendamento.
 */
export function montarCancelamentoLegado(linha: AgendamentoLegadoLinha): {
  canceladoEm: Date;
  observacao: string | null;
} {
  const quando = linha.cancelado_em ?? linha.updated_at ?? linha.created_at ?? linha.data_hora;
  return {
    canceladoEm: converterTimestampLegado(quando),
    observacao: textoLegado(linha.motivo_cancelamento),
  };
}

// Confirmações (#288)

export interface ConfirmacaoLegadoLinha {
  id: number;
  agendamento_id: number;
  canal: Texto;
  status: Texto;
  mensagem: Texto;
  respondido_em: Texto;
  created_at: string;
}

type EtapaConfirmacao = 'MSG1' | 'MSG2' | 'MSG3' | 'LEMBRETE' | 'LEMBRETE_NAO_CONFIRMOU';

/** O legado não tem coluna de etapa: ela é o prefixo da mensagem, antes de ":". */
const ETAPA_POR_PREFIXO: Readonly<Record<string, EtapaConfirmacao>> = {
  msg_confirmacao_1_enviada: 'MSG1',
  msg_confirmacao_2_enviada: 'MSG2',
  msg_confirmacao_3_enviada: 'MSG3',
  lembrete_dia_enviado: 'LEMBRETE',
  lembrete_nao_confirmou_enviado: 'LEMBRETE_NAO_CONFIRMOU',
};

const RESPOSTA_POR_STATUS: Readonly<Record<string, 'CONFIRMOU' | 'REAGENDAR' | 'CANCELOU'>> = {
  confirmado: 'CONFIRMOU',
  reagendar: 'REAGENDAR',
  cancelado: 'CANCELOU',
};

/**
 * Código da falha de envio, sem o texto do provedor: ele traz o número do paciente
 * ("no LID found for 55…@s.whatsapp.net"), e `EnvioConfirmacao.erro` não guarda dado pessoal.
 */
export function codigoFalhaEnvioLegado(mensagem: Texto): string {
  const texto = mensagem ?? '';
  if (/no LID found/i.test(texto)) return 'SEM_WHATSAPP';
  if (/ReadTimeout/i.test(texto)) return 'TEMPO_ESGOTADO';
  if (/ConnectError|SSL/i.test(texto)) return 'FALHA_DE_CONEXAO';
  if (/JSONDecodeError/i.test(texto)) return 'RESPOSTA_INVALIDA_DO_PROVEDOR';
  if (/server returned error/i.test(texto)) return 'ERRO_DO_PROVEDOR';
  return 'FALHA_NO_LEGADO';
}

export type ConfirmacaoClassificada =
  | {
      destino: 'envio';
      etapa: EtapaConfirmacao;
      status: 'ENVIADO' | 'FALHA';
      erro: string | null;
      manual: boolean;
      createdAt: Date;
    }
  | {
      destino: 'resposta';
      tipo: 'CONFIRMOU' | 'REAGENDAR' | 'CANCELOU';
      canal: 'WHATSAPP' | 'MANUAL';
      respondidoEm: Date;
      createdAt: Date;
    };

/**
 * Uma linha de `confirmacoes_agendamentos` vira envio (enviado/falha, etapa pelo prefixo da
 * mensagem) ou resposta (confirmado/reagendar/cancelado, com o canal). `null` quando não se
 * reconhece o status ou a etapa.
 */
export function classificarConfirmacaoLegado(
  linha: ConfirmacaoLegadoLinha,
): ConfirmacaoClassificada | null {
  const status = (linha.status ?? '').trim().toLowerCase();
  const manual = (linha.canal ?? '').trim().toLowerCase() === 'manual';
  const createdAt = converterTimestampLegado(linha.created_at);
  const resposta = RESPOSTA_POR_STATUS[status];
  if (resposta) {
    return {
      destino: 'resposta',
      tipo: resposta,
      canal: manual ? 'MANUAL' : 'WHATSAPP',
      respondidoEm: linha.respondido_em ? converterTimestampLegado(linha.respondido_em) : createdAt,
      createdAt,
    };
  }
  const etapa = ETAPA_POR_PREFIXO[(linha.mensagem ?? '').split(':')[0]?.trim() ?? ''];
  if (!etapa) return null;
  if (status === 'enviado') {
    return { destino: 'envio', etapa, status: 'ENVIADO', erro: null, manual, createdAt };
  }
  if (status.startsWith('falha')) {
    return {
      destino: 'envio',
      etapa,
      status: 'FALHA',
      erro: codigoFalhaEnvioLegado(linha.mensagem),
      manual,
      createdAt,
    };
  }
  return null;
}
