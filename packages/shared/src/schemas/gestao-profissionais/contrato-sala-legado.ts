import type {
  ContratoIndiceReajuste,
  ContratoLocatarioTipo,
  ContratoModalidade,
  ContratoStatus,
  ContratoTipoReceita,
} from './contrato-sala';

/**
 * Regras de de-para dos contratos de sala do sistema legado (issue #312).
 * Funções puras, sem acesso a banco: o script de migração (issue #178) as usa e resolve os ids
 * (sala, profissional, cliente → paciente) pelo de-para `migracao_legado_ids`.
 */

/**
 * Colunas do legado sem correspondente no novo sistema (ou já cobertas por outro campo).
 * `quantidade_horas`/`quantidade_turnos` viram `quantidadeMensal`.
 */
export const CONTRATO_SALA_LEGADO_CAMPOS_DESCARTADOS = ['tenant_id'] as const;

const MODALIDADE: Record<string, ContratoModalidade> = {
  mensal: 'MENSAL',
  turno: 'TURNO',
  hora: 'HORA',
};

const STATUS: Record<string, ContratoStatus> = {
  ativo: 'ATIVO',
  cancelado: 'CANCELADO',
  encerrado: 'ENCERRADO',
};

const TIPO_RECEITA: Record<string, ContratoTipoReceita> = {
  fixo: 'FIXO',
  variavel: 'VARIAVEL',
  misto: 'MISTO',
};

const INDICE: Record<string, ContratoIndiceReajuste> = {
  igpm: 'IGPM',
  ipca: 'IPCA',
  inpc: 'INPC',
};

export interface ContratoSalaLegadoLinha {
  tipo_contrato: string;
  status: string | null;
  tipo_receita: string | null;
  indice_reajuste: string | null;
  profissional_id: number | null;
  cliente_id: number | null;
  quantidade_horas: number | string | null;
  quantidade_turnos: number | string | null;
  data_encerramento: string | null;
  observacao_encerramento: string | null;
  arquivo_contrato: string | null;
}

export interface ContratoSalaLegadoMapeado {
  modalidade: ContratoModalidade;
  status: ContratoStatus;
  /** `permuta` do legado vira o boolean `permuta` e o tipo de receita `FIXO` (confirmado na #312). */
  permuta: boolean;
  tipoReceita: ContratoTipoReceita;
  indiceReajuste: ContratoIndiceReajuste;
  locatarioTipo: ContratoLocatarioTipo;
  /** Id legado do profissional (PROFISSIONAL) ou do cliente (CLIENTE, que vira paciente). */
  locatarioLegadoId: number;
  quantidadeMensal: number | null;
  encerradoEm: string | null;
  motivoEncerramento: string | null;
  /** Caminho do PDF no legado; o script o importa como arquivo (`pdfArquivoId`) ou registra o descarte. */
  pdfLegado: string | null;
}

function valorConhecido<T>(mapa: Record<string, T>, valor: string | null, campo: string): T {
  const chave = (valor ?? '').trim().toLowerCase();
  const encontrado = mapa[chave];
  if (encontrado === undefined) throw new Error(`Valor de ${campo} sem de-para: "${valor ?? ''}"`);
  return encontrado;
}

function textoOuNulo(valor: string | null): string | null {
  return valor?.trim() || null;
}

/** Dia da semana do legado (1 = segunda … 6 = sábado, 0 = domingo) já é o do novo sistema. */
export function mapearDiaSemanaLegado(dia: number): number {
  if (!Number.isInteger(dia) || dia < 0 || dia > 6) {
    throw new Error(`Dia da semana inválido no legado: ${dia}`);
  }
  return dia;
}

/** Horário `time` do legado ("08:00:00") para "HH:MM". */
export function mapearHoraLegado(hora: string): string {
  const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(hora.trim());
  if (!m) throw new Error(`Horário inválido no legado: "${hora}"`);
  return `${m[1]}:${m[2]}`;
}

/**
 * Traduz um contrato do legado. `quantidade_turnos` vale nos contratos por turno e
 * `quantidade_horas` nos de hora avulsa (nunca coexistem); o mensal fica sem quantidade.
 * Contrato com profissional é de PROFISSIONAL; sem profissional, o locatário é o cliente.
 */
export function mapearContratoSalaLegado(
  linha: ContratoSalaLegadoLinha,
): ContratoSalaLegadoMapeado {
  const modalidade = valorConhecido(MODALIDADE, linha.tipo_contrato, 'tipo_contrato');
  const tipoReceitaLegado = (linha.tipo_receita ?? 'fixo').trim().toLowerCase();
  const permuta = tipoReceitaLegado === 'permuta';
  const tipoReceita = permuta
    ? 'FIXO'
    : valorConhecido(TIPO_RECEITA, tipoReceitaLegado, 'tipo_receita');

  let locatarioTipo: ContratoLocatarioTipo;
  let locatarioLegadoId: number;
  if (linha.profissional_id !== null) {
    locatarioTipo = 'PROFISSIONAL';
    locatarioLegadoId = linha.profissional_id;
  } else if (linha.cliente_id !== null) {
    locatarioTipo = 'CLIENTE';
    locatarioLegadoId = linha.cliente_id;
  } else {
    throw new Error('Contrato sem profissional e sem cliente');
  }

  const bruta =
    modalidade === 'TURNO'
      ? linha.quantidade_turnos
      : modalidade === 'HORA'
        ? linha.quantidade_horas
        : null;

  const indice = (linha.indice_reajuste ?? '').trim().toLowerCase();

  return {
    modalidade,
    status: valorConhecido(STATUS, linha.status ?? 'ativo', 'status'),
    permuta,
    tipoReceita,
    indiceReajuste: indice === '' ? 'NENHUM' : valorConhecido(INDICE, indice, 'indice_reajuste'),
    locatarioTipo,
    locatarioLegadoId,
    quantidadeMensal: bruta === null || bruta === undefined ? null : Number(bruta),
    encerradoEm: linha.data_encerramento,
    motivoEncerramento: textoOuNulo(linha.observacao_encerramento),
    pdfLegado: textoOuNulo(linha.arquivo_contrato),
  };
}
