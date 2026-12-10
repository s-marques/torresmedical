import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guarda da issue #367: telas não formatam data/hora com o relógio do navegador. Datas e horas
 * usam `formatarData`/`formatarDataHora`/`formatoData` (`@/lib/formatar`, `@/lib/i18n`), que
 * aplicam o fuso da clínica, e "hoje" vem de `hojeISO` (`@/lib/datas`).
 */
const RAIZ = join(__dirname, '..');

/** Arquivos que lidam só com dias do calendário montados no fuso local (o dia nunca se desloca). */
const DIA_DO_CALENDARIO = new Set([
  'features/comercial-atendimento/agenda/agenda-datas.ts',
  'features/comercial-atendimento/agenda/colunas-agenda.tsx',
]);

const PROIBIDOS: readonly { padrao: RegExp; motivo: string }[] = [
  {
    padrao: /\.toLocale(?:Date|Time)String\(/,
    motivo: 'use formatarData/formatarDataHora/formatarHora',
  },
  { padrao: /\.get(?:Hours|Minutes)\(/, motivo: 'use partesNaClinica (@/lib/fuso-clinica)' },
  { padrao: /getTimezoneOffset/, motivo: 'use hojeISO (@/lib/datas)' },
  { padrao: /['"]America\/Sao_Paulo['"]/, motivo: 'o fuso vem de fusoClinica()' },
];

function arquivos(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    const caminho = join(pasta, entrada.name);
    if (entrada.isDirectory()) return entrada.name === 'test' ? [] : arquivos(caminho);
    return /\.(ts|tsx)$/.test(entrada.name) && !/\.test\.(ts|tsx)$/.test(entrada.name)
      ? [caminho]
      : [];
  });
}

const FONTES = arquivos(RAIZ).map((caminho) => ({
  nome: relative(RAIZ, caminho).split(sep).join('/'),
  texto: readFileSync(caminho, 'utf8'),
}));

describe('fuso da clínica nas telas (#367)', () => {
  it('nenhum formatador depende do fuso do navegador', () => {
    const achados = FONTES.flatMap(({ nome, texto }) =>
      PROIBIDOS.filter(({ padrao }) => padrao.test(texto)).map(
        ({ padrao, motivo }) => `${nome}: ${String(padrao)} → ${motivo}`,
      ),
    );
    expect(achados).toEqual([]);
  });

  it('todo Intl.DateTimeFormat direto declara o fuso (ou usa formatoData)', () => {
    const achados = FONTES.filter(
      ({ nome, texto }) =>
        !DIA_DO_CALENDARIO.has(nome) &&
        nome !== 'lib/i18n/index.ts' &&
        nome !== 'lib/fuso-clinica.ts' &&
        /new Intl\.DateTimeFormat\(/.test(texto) &&
        !/new Intl\.DateTimeFormat\([^;]*timeZone/s.test(texto),
    ).map(({ nome }) => nome);
    expect(achados).toEqual([]);
  });

  it('a lista de exceções só tem arquivos que existem', () => {
    const nomes = new Set(FONTES.map((f) => f.nome));
    expect([...DIA_DO_CALENDARIO].filter((n) => !nomes.has(n))).toEqual([]);
  });
});
