/**
 * Conversão das datas do banco do legado (DrIntelli) para o formato do sistema novo
 * (`timestamptz` em UTC). Origem: issue #299, usada pelo script de migração da #178.
 *
 * - `timestamp without time zone` (273 colunas): hora local de São Paulo → `converterTimestampLegado`.
 * - `date`: dia sem hora → `converterDataLegado` (meia-noite UTC, como as colunas `DATE` do novo).
 * - `timestamptz` (23 colunas): já é um instante; usar `new Date(valor)` direto.
 *
 * Leia o legado com o driver devolvendo texto (ou `Date` montado em UTC) para esses tipos: um `Date`
 * criado no fuso do processo (padrão do `pg`) já embute um deslocamento e desfaz a conversão.
 */

/** Fuso em que o legado gravou os `timestamp without time zone` (confirmado pelo dev, #299). */
export const FUSO_LEGADO = 'America/Sao_Paulo';

const UM_DIA_MS = 86_400_000;

const PARTES_LOCAIS = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_LEGADO,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?$/;

export class DataLegadoInvalidaError extends Error {
  constructor(valor: unknown) {
    super(`Data do legado inválida: ${String(valor)}`);
    this.name = 'DataLegadoInvalidaError';
  }
}

/** Deslocamento do fuso do legado (ms) no instante dado: hora local (lida como UTC) − instante. */
function deslocamentoMs(instante: number): number {
  const segundos = Math.floor(instante / 1000) * 1000;
  const p: Record<string, number> = {};
  for (const parte of PARTES_LOCAIS.formatToParts(new Date(segundos))) {
    if (parte.type !== 'literal') p[parte.type] = Number(parte.value);
  }
  const local = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return local - segundos;
}

/** Lê `AAAA-MM-DD[ HH:mm[:ss[.fff]]]` (ou um `Date` em UTC) como relógio de parede, em ms "UTC". */
function relogioDeParede(valor: string | Date, comHora: boolean): number {
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) throw new DataLegadoInvalidaError(valor);
    return comHora
      ? valor.getTime()
      : Date.UTC(valor.getUTCFullYear(), valor.getUTCMonth(), valor.getUTCDate());
  }
  const m = TIMESTAMP.exec(valor.trim());
  if (!m) throw new DataLegadoInvalidaError(valor);
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hora = comHora ? Number(m[4] ?? 0) : 0;
  const minuto = comHora ? Number(m[5] ?? 0) : 0;
  const segundo = comHora ? Number(m[6] ?? 0) : 0;
  const ms = comHora && m[7] ? Math.round(Number(`0.${m[7]}`) * 1000) : 0;
  const instante = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo, ms);
  const conferencia = new Date(instante);
  if (
    conferencia.getUTCFullYear() !== ano ||
    conferencia.getUTCMonth() !== mes - 1 ||
    conferencia.getUTCDate() !== dia ||
    hora > 23 ||
    minuto > 59 ||
    segundo > 59
  ) {
    throw new DataLegadoInvalidaError(valor);
  }
  return instante;
}

/**
 * `timestamp without time zone` (hora local de São Paulo) → instante UTC. Equivale ao
 * `AT TIME ZONE 'America/Sao_Paulo'` do Postgres, inclusive no horário de verão (extinto em 2019):
 * - hora repetida na volta do verão (ex.: 2019-02-16 23:30): vale a segunda ocorrência (-03:00);
 * - hora inexistente no início do verão (ex.: 2018-11-04 00:30): vale o deslocamento anterior
 *   (-03:00), o que resulta em 01:30 local.
 */
export function converterTimestampLegado(valor: string | Date): Date {
  const parede = relogioDeParede(valor, true);
  const antes = deslocamentoMs(parede - UM_DIA_MS);
  const depois = deslocamentoMs(parede + UM_DIA_MS);
  const validos = [...new Set([antes, depois])]
    .map((deslocamento) => parede - deslocamento)
    .filter((instante) => deslocamentoMs(instante) === parede - instante);
  // Sem candidato válido: a hora não existe (salto do verão).
  return new Date(validos.length > 0 ? Math.max(...validos) : parede - antes);
}

/** `date` do legado → meia-noite UTC do dia (formato das colunas `DATE` do sistema novo). */
export function converterDataLegado(valor: string | Date): Date {
  return new Date(relogioDeParede(valor, false));
}
