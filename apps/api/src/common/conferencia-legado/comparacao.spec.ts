import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comparar, gravarConferencia, resumoConferencia } from './comparacao';
import { medida } from './medidas';

const PERIODO = { de: '2026-06-01', ate: '2026-06-30' };

describe('comparar', () => {
  const legado = [
    medida('C1', 'FIN-22', 'faturamento', 1000),
    medida('C1', 'FIN-22', 'recebido', 500.004),
    medida('C9', 'FIN-24', 'receita 1.01: valor', 300),
  ];
  const novo = [
    medida('C1', 'FIN-22', 'faturamento', 950.5),
    medida('C1', 'FIN-22', 'recebido', 500),
    medida('C2', 'GES-03', 'sala sala 1: dias ocupados', 0),
  ];
  const resultado = comparar(legado, novo, PERIODO, new Date('2026-12-03T12:00:00Z'));

  it('junta pelas chaves, vale 0 do lado que falta e tolera meio centavo', () => {
    expect(resultado.linhas).toEqual([
      {
        falha: 'C1',
        relatorio: 'FIN-22',
        metrica: 'faturamento',
        legado: 1000,
        novo: 950.5,
        diferenca: -49.5,
        confere: false,
      },
      expect.objectContaining({ metrica: 'recebido', confere: true }),
      expect.objectContaining({ falha: 'C2', legado: 0, novo: 0, confere: true }),
      expect.objectContaining({
        falha: 'C9',
        legado: 300,
        novo: 0,
        diferenca: -300,
        confere: false,
      }),
    ]);
    expect(resultado.divergencias).toBe(2);
    expect(resultado.geradoEm).toBe('2026-12-03T12:00:00.000Z');
  });

  it('resume as divergências para o terminal', () => {
    const texto = resumoConferencia(resultado);
    expect(texto).toContain('(2026-06-01 a 2026-06-30)');
    expect(texto).toContain('Medidas: 4; divergências: 2');
    expect(texto).toContain('C1 FIN-22 | faturamento: legado 1000 × novo 950.5 (dif. -49.5)');
    expect(texto).not.toContain('recebido');
  });

  it('grava o JSON e o CSV da conferência', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'conferencia-'));
    try {
      const arquivos = await gravarConferencia(resultado, pasta);
      expect(arquivos.csv).toBe(join(pasta, 'conferencia-2026-06-01-a-2026-06-30.csv'));
      const conteudo = await readFile(arquivos.csv, 'utf8');
      expect(conteudo).toContain('falha;relatorio;metrica;legado;novo;diferenca;confere');
      expect(conteudo).toContain('C1;FIN-22;faturamento;1000;950.5;');
      expect(conteudo).toContain(';não');
      const json = JSON.parse(await readFile(arquivos.json, 'utf8')) as { divergencias: number };
      expect(json.divergencias).toBe(2);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
