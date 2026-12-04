import {
  DOCUMENTO_CONHECIMENTO_CATEGORIA_PADRAO,
  normalizarTelefoneWhatsapp,
  type DocumentoConhecimentoCategoria,
} from '@torres/shared';
import { textoLegado } from './cadastros-legado';
import { datasOriginais } from './catalogos-legado';
import { converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `configuracoes` da migração (#178): horário de funcionamento da
 * empresa, base de conhecimento, instruções extras e bypass do agente. A carga
 * (`carga-configuracoes.ts`) resolve as FKs e a chave natural.
 */

type Texto = string | null | undefined;

/** Texto longo (conteúdo): mantém as quebras de linha, só apara as pontas. */
function conteudoLegado(valor: Texto): string | null {
  const limpo = valor?.trim();
  return limpo || null;
}

/** `time` do legado ("08:00:00") → "HH:MM". */
function horaLegado(valor: Texto): string | null {
  const hora = /^(\d{2}):(\d{2})/.exec(valor ?? '');
  return hora ? `${hora[1]}:${hora[2]}` : null;
}

function minutos(hora: string): number {
  const [h = 0, m = 0] = hora.split(':').map(Number);
  return h * 60 + m;
}

// Horário de funcionamento

export interface HorarioFuncionamentoLegadoLinha {
  id: number;
  dia_semana: number;
  hora_inicio_1: Texto;
  hora_fim_1: Texto;
  hora_inicio_2: Texto;
  hora_fim_2: Texto;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

export interface HorarioFuncionamentoMontado {
  diaSemana: number;
  dados: { diaSemana: number; fechado: boolean; abre: string | null; fecha: string | null };
  /** Pausas do dia (ex.: almoço), no formato do novo (`HorarioIntervalo`). */
  intervalos: { inicio: string; fim: string; ordem: number }[];
  avisos: string[];
}

/**
 * `horarios_funcionamento` → `HorarioFuncionamento` + `HorarioIntervalo`. O legado guarda até dois
 * turnos por dia; o novo guarda abertura, fechamento e pausas. Abre no início do 1º turno e fecha
 * no fim do último; o vão entre os turnos vira a pausa (turnos encostados, sem pausa). Inativo vira
 * dia fechado. O dia da semana é igual nos dois (0 = domingo … 6 = sábado). `null` para dia ou
 * horário que não dá para interpretar.
 */
export function montarHorarioFuncionamentoLegado(
  linha: HorarioFuncionamentoLegadoLinha,
): HorarioFuncionamentoMontado | null {
  const diaSemana = Number(linha.dia_semana);
  if (!Number.isInteger(diaSemana) || diaSemana < 0 || diaSemana > 6) return null;
  if (linha.ativo === false) {
    return {
      diaSemana,
      dados: { diaSemana, fechado: true, abre: null, fecha: null },
      intervalos: [],
      avisos: [],
    };
  }
  const inicio1 = horaLegado(linha.hora_inicio_1);
  const fim1 = horaLegado(linha.hora_fim_1);
  if (!inicio1 || !fim1 || minutos(fim1) <= minutos(inicio1)) return null;

  const avisos: string[] = [];
  const inicio2 = horaLegado(linha.hora_inicio_2);
  const fim2 = horaLegado(linha.hora_fim_2);
  let fecha = fim1;
  const intervalos: HorarioFuncionamentoMontado['intervalos'] = [];
  if (inicio2 && fim2) {
    if (minutos(fim2) <= minutos(inicio2) || minutos(fim2) <= minutos(fim1)) {
      avisos.push('SEGUNDO_TURNO_IGNORADO');
    } else {
      fecha = fim2;
      if (minutos(inicio2) > minutos(fim1)) {
        intervalos.push({ inicio: fim1, fim: inicio2, ordem: 0 });
      } else if (minutos(inicio2) < minutos(fim1)) {
        avisos.push('TURNOS_SOBREPOSTOS');
      }
    }
  } else if (inicio2 || fim2) {
    avisos.push('SEGUNDO_TURNO_INCOMPLETO');
  }
  return {
    diaSemana,
    dados: { diaSemana, fechado: false, abre: inicio1, fecha },
    intervalos,
    avisos,
  };
}

// Base de conhecimento

export interface DocumentoConhecimentoLegadoLinha {
  id: number;
  profissional_id: number | null;
  categoria: Texto;
  titulo: Texto;
  conteudo: Texto;
  ativo: boolean | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

const CATEGORIA_CONHECIMENTO: Readonly<Record<string, DocumentoConhecimentoCategoria>> = {
  geral: 'Geral',
  procedimento: 'Procedimento',
  preparo_exame: 'Preparo de Exame',
  preparo_de_exame: 'Preparo de Exame',
  pos_procedimento: 'Pós-procedimento',
  faq: 'Pergunta Frequente',
  pergunta_frequente: 'Pergunta Frequente',
  convenio: 'Convênio',
  protocolo: 'Protocolo',
  orientacao: 'Orientação',
};

/** "Pós Procedimento", "pos-procedimento" e "pos_procedimento" viram a mesma chave. */
function chaveCategoria(valor: string): string {
  return valor
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replaceAll(/[\s-]+/g, '_');
}

/** `timestamptz` do legado já é instante (o `pg` devolve `Date`). */
function instante(valor: Date | string | null | undefined): Date | null {
  if (!valor) return null;
  const data = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

export type DocumentoConhecimentoMontado =
  | { ok: true; dados: Record<string, unknown>; avisos: string[] }
  | { ok: false; codigo: 'SEM_TITULO' | 'SEM_CONTEUDO' };

/**
 * `knowledge_base` → `DocumentoConhecimento` (sem `profissionalId`, que a carga resolve). A
 * categoria do legado (código) vira o rótulo do novo; desconhecida vira "Geral", com aviso. O
 * documento ativo entra indexado (a IA do novo lê só os indexados, como o legado lia os ativos); o
 * inativo entra excluído. O `embedding` do legado não migra: o novo indexa o próprio texto.
 */
export function montarDocumentoConhecimentoLegado(
  linha: DocumentoConhecimentoLegadoLinha,
): DocumentoConhecimentoMontado {
  const titulo = textoLegado(linha.titulo);
  if (!titulo) return { ok: false, codigo: 'SEM_TITULO' };
  const conteudo = conteudoLegado(linha.conteudo);
  if (!conteudo) return { ok: false, codigo: 'SEM_CONTEUDO' };
  const avisos: string[] = [];
  const codigo = textoLegado(linha.categoria);
  let categoria: DocumentoConhecimentoCategoria = DOCUMENTO_CONHECIMENTO_CATEGORIA_PADRAO;
  if (codigo) {
    const mapeada = CATEGORIA_CONHECIMENTO[chaveCategoria(codigo)];
    if (mapeada) categoria = mapeada;
    else avisos.push('CATEGORIA_DESCONHECIDA');
  }
  const createdAt = instante(linha.created_at);
  const updatedAt = instante(linha.updated_at);
  const ultimaGravacao = updatedAt ?? createdAt ?? null;
  const ativo = linha.ativo !== false;
  return {
    ok: true,
    dados: {
      titulo,
      categoria,
      conteudo,
      indexadoEm: ativo ? ultimaGravacao : null,
      deletedAt: ativo ? null : (ultimaGravacao ?? new Date(0)),
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    },
    avisos,
  };
}

// Instruções extras do agente

export interface InstrucaoExtraLegadoLinha {
  id: number;
  titulo: Texto;
  conteudo: Texto;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

export type InstrucaoExtraMontada =
  | { ok: true; titulo: string; dados: Record<string, unknown> }
  | { ok: false; codigo: 'SEM_TITULO' | 'SEM_CONTEUDO' };

/** `instrucoes_extras` → `AgenteInstrucaoExtra`. `ordem` não migra (o novo ordena pela criação). */
export function montarInstrucaoExtraLegado(
  linha: InstrucaoExtraLegadoLinha,
): InstrucaoExtraMontada {
  const titulo = textoLegado(linha.titulo);
  if (!titulo) return { ok: false, codigo: 'SEM_TITULO' };
  const descricao = conteudoLegado(linha.conteudo);
  if (!descricao) return { ok: false, codigo: 'SEM_CONTEUDO' };
  return {
    ok: true,
    titulo,
    dados: {
      titulo,
      descricao,
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

// Bypass do agente

export interface BypassAgenteLegadoLinha {
  id: number;
  telefone: Texto;
  nome: Texto;
  cargo: Texto;
  ativo: boolean | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

export const BYPASS_TELEFONE_MIN_DIGITOS = 12;
export const BYPASS_TELEFONE_MAX_DIGITOS = 15;

export type BypassAgenteMontado =
  | { ok: true; telefone: string; dados: Record<string, unknown> }
  | { ok: false; codigo: 'TELEFONE_INVALIDO' };

/**
 * `agente_bypass_telefones` → `BypassAgente`. Telefone só com dígitos e com DDI
 * (`normalizarTelefoneWhatsapp`, a mesma regra do cadastro); nome e cargo vazios viram nulos.
 */
export function montarBypassAgenteLegado(linha: BypassAgenteLegadoLinha): BypassAgenteMontado {
  const telefone = normalizarTelefoneWhatsapp(linha.telefone ?? '');
  if (
    telefone.length < BYPASS_TELEFONE_MIN_DIGITOS ||
    telefone.length > BYPASS_TELEFONE_MAX_DIGITOS
  ) {
    return { ok: false, codigo: 'TELEFONE_INVALIDO' };
  }
  const createdAt = instante(linha.created_at);
  const updatedAt = instante(linha.updated_at);
  return {
    ok: true,
    telefone,
    dados: {
      telefone,
      nome: textoLegado(linha.nome),
      cargo: textoLegado(linha.cargo),
      ativo: linha.ativo !== false,
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    },
  };
}

/** Datas originais do horário (`timestamp` sem fuso, hora de São Paulo). */
export function datasHorarioLegado(linha: HorarioFuncionamentoLegadoLinha): {
  createdAt?: Date;
  updatedAt?: Date;
} {
  return {
    ...(linha.created_at ? { createdAt: converterTimestampLegado(linha.created_at) } : {}),
    ...(linha.updated_at ? { updatedAt: converterTimestampLegado(linha.updated_at) } : {}),
  };
}
