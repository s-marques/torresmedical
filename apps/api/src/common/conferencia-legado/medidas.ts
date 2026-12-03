/**
 * Conferência dos relatórios críticos do sistema novo contra o legado (DrIntelli), issue #179.
 * Cada falha relatada pela gestão em julho (C1 a C9, mapa mental "falhas documentadas no DrIntelli",
 * p. 1) vira medidas numéricas calculadas dos dois lados, no mesmo período.
 *
 * As medidas só levam números, códigos de conta e nomes de sala: nenhum dado pessoal.
 */

/** Falhas do mapa mental conferidas aqui. C8 (receita por SKU) não tem equivalente no legado. */
export type Falha = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C9';

export interface Medida {
  falha: Falha;
  /** Relatório ou tela do sistema novo que a medida confere (ex.: `FIN-22`). */
  relatorio: string;
  /** O que foi medido (ex.: `faturamento`, `sala 3: dias ocupados`). */
  metrica: string;
  valor: number;
}

/** Período da conferência: datas do calendário da clínica (`AAAA-MM-DD`), inclusive. */
export interface PeriodoConferencia {
  de: string;
  ate: string;
}

export const RELATORIO = {
  receitaTotal: 'FIN-22',
  dre: 'FIN-23',
  contaContabil: 'FIN-24',
  ocupacao: 'GES-03',
  cancelamentos: 'GES-05',
  posicaoEstoque: 'EST-05',
  nps: 'Pesquisa NPS (dashboard)',
  contratos: 'Contratos de sala',
} as const;

export const SEM_CONTA = '(sem conta)';

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export function periodoValido({ de, ate }: PeriodoConferencia): boolean {
  return DATA.test(de) && DATA.test(ate) && !Number.isNaN(Date.parse(de)) && de <= ate;
}

/** Soma em centavos para não acumular erro de ponto flutuante. */
export function somar(valores: readonly number[]): number {
  return Math.round(valores.reduce((total, valor) => total + Math.round(valor * 100), 0)) / 100;
}

export function medida(falha: Falha, relatorio: string, metrica: string, valor: number): Medida {
  return { falha, relatorio, metrica, valor };
}

/** Chave de comparação de nomes vindos de bancos diferentes (sala, por exemplo). */
export function normalizarNome(nome: string): string {
  return nome.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

export function metricaConta(tipo: 'receita' | 'despesa', codigo: string, campo: string): string {
  return `${tipo} ${codigo.trim() || SEM_CONTA}: ${campo}`;
}

export function metricaSala(nome: string): string {
  return `sala ${normalizarNome(nome)}: dias ocupados`;
}

/** Dia seguinte a `dia` (`AAAA-MM-DD`). */
export function diaSeguinte(dia: string): string {
  const data = new Date(`${dia}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + 1);
  return data.toISOString().slice(0, 10);
}

export interface VigenciaContrato {
  sala: string;
  dataInicio: string;
  dataFim: string | null;
}

/** O contrato vale em algum dia do período (mesma regra de `ContratosSalaService.ativosNoPeriodo`). */
export function vigenteNoPeriodo(
  contrato: Pick<VigenciaContrato, 'dataInicio' | 'dataFim'>,
  { de, ate }: PeriodoConferencia,
): boolean {
  return contrato.dataInicio <= ate && (contrato.dataFim === null || contrato.dataFim >= de);
}

/**
 * Dias do período com contrato vigente, por sala (mesma regra do GES-03, sem os bloqueios de sala,
 * que o legado não tem).
 */
export function diasOcupadosPorSala(
  contratos: readonly VigenciaContrato[],
  periodo: PeriodoConferencia,
): Map<string, number> {
  const ocupados = new Map<string, Set<string>>();
  for (let dia = periodo.de; dia <= periodo.ate; dia = diaSeguinte(dia)) {
    for (const c of contratos) {
      if (!vigenteNoPeriodo(c, { de: dia, ate: dia })) continue;
      const chave = normalizarNome(c.sala);
      const dias = ocupados.get(chave) ?? new Set<string>();
      dias.add(dia);
      ocupados.set(chave, dias);
    }
  }
  return new Map([...ocupados].map(([sala, dias]) => [sala, dias.size]));
}
