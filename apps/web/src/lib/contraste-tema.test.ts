import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Contraste dos tokens de cor do index.css (WCAG: texto comum, mínimo 4,5:1).
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

type Rgb = [number, number, number];

function bloco(seletor: string): Record<string, string> {
  const inicio = css.indexOf(`\n${seletor} {`);
  if (inicio < 0) return {};
  const corpo = css.slice(inicio, css.indexOf('}', inicio));
  return Object.fromEntries(
    [...corpo.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]),
  );
}

/** OKLCH para sRGB (0 a 1), cortando o que fica fora da faixa. */
function rgb(valor: string | undefined): Rgb {
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(valor ?? '');
  if (!m) throw new Error(`cor não lida: ${valor}`);
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const med = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const gama = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return [
    gama(4.0767416621 * l - 3.3077115913 * med + 0.2309699292 * s),
    gama(-1.2684380046 * l + 2.6097574011 * med - 0.3413193965 * s),
    gama(-0.0041960863 * l - 0.7034186147 * med + 1.707614701 * s),
  ];
}

function luminancia([r, g, b]: Rgb) {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contraste(x: Rgb, y: Rgb) {
  const [maior, menor] = [luminancia(x), luminancia(y)].sort((p, q) => q - p) as [number, number];
  return (maior + 0.05) / (menor + 0.05);
}

/** A cor a 10% sobre o fundo, como em `bg-primary/10`. */
const tinta = (cor: Rgb, fundo: Rgb) => cor.map((c, i) => 0.1 * c + 0.9 * fundo[i]!) as Rgb;

const ESQUEMAS = ['torres', 'esmeralda', 'azul', 'violeta', 'rosa', 'laranja', 'ardosia'];
const TEMAS = ESQUEMAS.flatMap((cor) =>
  [false, true].map((escuro) => ({ cor, escuro, nome: `${cor} ${escuro ? 'escuro' : 'claro'}` })),
);

function tokens(cor: string, escuro: boolean) {
  return {
    ...bloco(':root'),
    ...(escuro ? bloco('.dark') : {}),
    ...bloco(`:root[data-cor='${cor}']`),
    ...(escuro ? bloco(`:root.dark[data-cor='${cor}']`) : {}),
  };
}

describe('contraste das cores do tema', () => {
  it.each(TEMAS)('primária: $nome', ({ cor, escuro }) => {
    const t = tokens(cor, escuro);
    const primaria = rgb(t.primary);
    const fundos = [rgb(t.background), rgb(t.card)];
    const pares: [string, Rgb, Rgb][] = [
      ['texto do botão', rgb(t['primary-foreground']), primaria],
      ['sobre accent', primaria, rgb(t.accent)],
      ...fundos.flatMap((f): [string, Rgb, Rgb][] => [
        ['sobre o fundo', primaria, f],
        ['sobre a própria tinta', primaria, tinta(primaria, f)],
      ]),
    ];
    for (const [par, texto, fundo] of pares) {
      expect(contraste(texto, fundo), par).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([false, true])('selos de status (escuro: %s)', (escuro) => {
    const t = tokens('torres', escuro);
    for (const nome of ['success', 'warning', 'info', 'highlight', 'destructive']) {
      const cor = rgb(t[nome]);
      for (const fundo of [rgb(t.background), rgb(t.card)]) {
        expect(contraste(cor, tinta(cor, fundo)), nome).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contraste(rgb(t['muted-foreground']), rgb(t.muted)), 'neutro').toBeGreaterThanOrEqual(
      4.5,
    );
  });
});
