import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { csv } from '../migracao-legado/relatorio-migracao';
import type { Falha, Medida, PeriodoConferencia } from './medidas';

/** Diferença tolerada: meio centavo (arredondamento). */
export const TOLERANCIA = 0.005;

export interface LinhaConferencia {
  falha: Falha;
  relatorio: string;
  metrica: string;
  legado: number;
  novo: number;
  diferenca: number;
  confere: boolean;
}

export interface ResultadoConferencia {
  periodo: PeriodoConferencia;
  geradoEm: string;
  linhas: LinhaConferencia[];
  divergencias: number;
}

const chave = (m: Pick<Medida, 'falha' | 'relatorio' | 'metrica'>) =>
  `${m.falha}\u0000${m.relatorio}\u0000${m.metrica}`;

/**
 * Junta as medidas dos dois lados pela falha, relatório e métrica. Medida que só existe de um lado
 * (ex.: uma conta contábil sem lançamentos no novo) vale 0 do outro.
 */
export function comparar(
  legado: readonly Medida[],
  novo: readonly Medida[],
  periodo: PeriodoConferencia,
  agora = new Date(),
): ResultadoConferencia {
  const linhas = new Map<string, LinhaConferencia>();
  const linha = (m: Medida) => {
    const existente = linhas.get(chave(m)) ?? {
      falha: m.falha,
      relatorio: m.relatorio,
      metrica: m.metrica,
      legado: 0,
      novo: 0,
      diferenca: 0,
      confere: true,
    };
    linhas.set(chave(m), existente);
    return existente;
  };
  for (const m of legado) linha(m).legado += m.valor;
  for (const m of novo) linha(m).novo += m.valor;
  const resultado = [...linhas.values()]
    .map((l) => {
      const diferenca = Math.round((l.novo - l.legado) * 1000) / 1000;
      return { ...l, diferenca, confere: Math.abs(diferenca) < TOLERANCIA };
    })
    .sort(
      (a, b) =>
        a.falha.localeCompare(b.falha) ||
        a.relatorio.localeCompare(b.relatorio) ||
        a.metrica.localeCompare(b.metrica, 'pt-BR'),
    );
  return {
    periodo,
    geradoEm: agora.toISOString(),
    linhas: resultado,
    divergencias: resultado.filter((l) => !l.confere).length,
  };
}

/** Resumo para o terminal: as divergências, uma por linha, e o total. */
export function resumoConferencia(resultado: ResultadoConferencia): string {
  const { de, ate } = resultado.periodo;
  const divergentes = resultado.linhas
    .filter((l) => !l.confere)
    .map(
      (l) =>
        `  ${l.falha} ${l.relatorio} | ${l.metrica}: legado ${l.legado} × novo ${l.novo} (dif. ${l.diferenca})`,
    );
  return [
    `Conferência dos relatórios críticos com o legado (${de} a ${ate})`,
    `Medidas: ${resultado.linhas.length}; divergências: ${resultado.divergencias}`,
    ...divergentes,
  ].join('\n');
}

export async function gravarConferencia(
  resultado: ResultadoConferencia,
  pasta: string,
): Promise<{ json: string; csv: string }> {
  await mkdir(pasta, { recursive: true });
  const { de, ate } = resultado.periodo;
  const base = join(pasta, `conferencia-${de}-a-${ate}`);
  const arquivos = { json: `${base}.json`, csv: `${base}.csv` };
  await writeFile(arquivos.json, `${JSON.stringify(resultado, null, 2)}\n`, 'utf8');
  await writeFile(
    arquivos.csv,
    csv(
      ['falha', 'relatorio', 'metrica', 'legado', 'novo', 'diferenca', 'confere'],
      resultado.linhas.map((l) => [
        l.falha,
        l.relatorio,
        l.metrica,
        l.legado,
        l.novo,
        l.diferenca,
        l.confere ? 'sim' : 'não',
      ]),
    ),
    'utf8',
  );
  return arquivos;
}
