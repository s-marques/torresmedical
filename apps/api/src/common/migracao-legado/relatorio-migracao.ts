import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RelatorioMigracao } from './migracao-legado.service';

/**
 * Arquivos do relatório de conciliação (#178): o JSON completo e dois CSV (recusas e avisos) para
 * abrir na planilha. Só trazem ids do legado, códigos e contagens: nenhum dado pessoal.
 */
export interface ArquivosRelatorio {
  json: string;
  recusas: string;
  avisos: string;
}

const BOM = '﻿';

function celula(valor: string | number): string {
  const texto = String(valor);
  const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

export function csv(cabecalho: readonly string[], linhas: readonly (string | number)[][]): string {
  return `${BOM}${[cabecalho, ...linhas].map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`;
}

/** Linhas da reconciliação com divergência que as recusas não explicam. */
export function divergencias(relatorio: RelatorioMigracao): RelatorioMigracao['reconciliacao'] {
  return relatorio.reconciliacao.filter((linha) => linha.naoExplicado !== 0);
}

export async function gravarRelatorio(
  relatorio: RelatorioMigracao,
  pasta: string,
  nomeBase: string,
): Promise<ArquivosRelatorio> {
  await mkdir(pasta, { recursive: true });
  const arquivos: ArquivosRelatorio = {
    json: join(pasta, `${nomeBase}.json`),
    recusas: join(pasta, `${nomeBase}-recusas.csv`),
    avisos: join(pasta, `${nomeBase}-avisos.csv`),
  };
  await writeFile(arquivos.json, `${JSON.stringify(relatorio, null, 2)}\n`, 'utf8');
  await writeFile(
    arquivos.recusas,
    csv(
      ['entidade', 'id_legado', 'motivo'],
      relatorio.recusas.map((r) => [r.entidade, r.legadoId, r.motivo]),
    ),
    'utf8',
  );
  await writeFile(
    arquivos.avisos,
    csv(
      ['entidade', 'id_legado', 'aviso'],
      relatorio.avisos.map((a) => [a.entidade, a.legadoId, a.mensagem]),
    ),
    'utf8',
  );
  return arquivos;
}

/** Resumo para o terminal: uma linha por entidade. */
export function resumoRelatorio(relatorio: RelatorioMigracao): string {
  const largura = Math.max(24, ...relatorio.reconciliacao.map((r) => r.entidade.length));
  const linhas = relatorio.reconciliacao.map((r) => {
    const c = relatorio.contagens[r.entidade];
    return [
      r.entidade.padEnd(largura),
      `legado ${String(r.legado).padStart(6)}`,
      `novo ${String(r.novo).padStart(6)}`,
      `recusados ${String(r.recusados).padStart(4)}`,
      `não explicado ${String(r.naoExplicado).padStart(4)}`,
      `(criados ${c?.criados ?? 0}, atualizados ${c?.atualizados ?? 0}, inalterados ${c?.inalterados ?? 0}, vinculados ${c?.vinculados ?? 0})`,
    ].join('  ');
  });
  const titulo = relatorio.dryRun
    ? 'Migração do legado (DRY-RUN: nada foi gravado)'
    : 'Migração do legado';
  return [titulo, ...linhas, `Avisos: ${relatorio.avisos.length}`].join('\n');
}
