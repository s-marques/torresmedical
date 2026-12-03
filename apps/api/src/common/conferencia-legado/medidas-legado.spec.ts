import type { FonteLegado } from '../migracao-legado/fonte-legado';
import { medidasLegado, SQL_LEGADO } from './medidas-legado';
import type { Medida } from './medidas';

/** Fonte falsa: responde pela consulta (comparando o SQL) e guarda os parâmetros recebidos. */
function fonteFalsa(respostas: Partial<Record<keyof typeof SQL_LEGADO, unknown[]>>) {
  const chamadas: { sql: string; parametros: readonly unknown[] }[] = [];
  const fonte: FonteLegado = {
    consultar: <T>(sql: string, parametros: readonly unknown[] = []) => {
      chamadas.push({ sql, parametros });
      const nome = (Object.keys(SQL_LEGADO) as (keyof typeof SQL_LEGADO)[]).find(
        (chave) => SQL_LEGADO[chave] === sql,
      );
      return Promise.resolve((nome ? (respostas[nome] ?? []) : []) as T[]);
    },
    encerrar: () => Promise.resolve(),
  };
  return { fonte, chamadas };
}

const valor = (medidas: Medida[], metrica: string) =>
  medidas.find((m) => m.metrica === metrica)?.valor;

const PERIODO = { de: '2026-06-01', ate: '2026-06-03' };

describe('medidasLegado', () => {
  it('calcula as medidas de cada falha a partir das consultas', async () => {
    const { fonte, chamadas } = fonteFalsa({
      faturamento: [{ total: '1500.50' }],
      recebido: [{ total: '900.00' }],
      despesas: [{ total: '400.25' }],
      porConta: [
        { tipo: 'receita', codigo: '1.01', lancamentos: '3', valor: '1500.50' },
        { tipo: 'despesa', codigo: '', lancamentos: '1', valor: '400.25' },
      ],
      nps: [{ enviadas: '10', promotores: '6', neutros: '2', detratores: '1' }],
      cancelamentos: [{ total: '4' }],
      contratos: [
        { sala: 'Sala 1', dataInicio: '2026-06-02', dataFim: null, valorMensal: '1000.10' },
        { sala: 'Sala 2', dataInicio: '2026-01-01', dataFim: '2026-06-01', valorMensal: '200.20' },
      ],
      estoque: [{ produtos: '5', saldo: '12.5', valor: '330.00' }],
    });

    const medidas = await medidasLegado(fonte, 8, PERIODO);

    expect(valor(medidas, 'faturamento')).toBe(1500.5);
    expect(valor(medidas, 'recebido')).toBe(900);
    expect(valor(medidas, 'receitas')).toBe(1500.5);
    expect(valor(medidas, 'despesas')).toBe(400.25);
    expect(valor(medidas, 'resultado')).toBe(1100.25);
    expect(valor(medidas, 'receita 1.01: lançamentos')).toBe(3);
    expect(valor(medidas, 'despesa (sem conta): valor')).toBe(400.25);
    expect(valor(medidas, 'enviadas')).toBe(10);
    expect(valor(medidas, 'respondidas')).toBe(9);
    expect(valor(medidas, 'score')).toBe(56);
    expect(valor(medidas, 'cancelamentos')).toBe(4);
    expect(valor(medidas, 'contratos vigentes')).toBe(2);
    expect(valor(medidas, 'valor mensal')).toBe(1200.3);
    expect(valor(medidas, 'sala sala 1: dias ocupados')).toBe(2);
    expect(valor(medidas, 'sala sala 2: dias ocupados')).toBe(1);
    expect(valor(medidas, 'produtos')).toBe(5);
    expect(valor(medidas, 'saldo')).toBe(12.5);
    expect(valor(medidas, 'valor em estoque')).toBe(330);
    expect(medidas.find((m) => m.metrica === 'cancelamentos')).toMatchObject({
      falha: 'C4',
      relatorio: 'GES-05',
    });

    // Tenant e período parametrizados; o estoque (foto de hoje) só recebe o tenant.
    const doEstoque = chamadas.find((c) => c.sql === SQL_LEGADO.estoque);
    expect(doEstoque?.parametros).toEqual([8]);
    for (const chamada of chamadas.filter((c) => c.sql !== SQL_LEGADO.estoque)) {
      expect(chamada.parametros).toEqual([8, '2026-06-01', '2026-06-03']);
    }
  });

  it('sem linhas no legado, as medidas valem zero', async () => {
    const { fonte } = fonteFalsa({});
    const medidas = await medidasLegado(fonte, 8, PERIODO);
    expect(valor(medidas, 'faturamento')).toBe(0);
    expect(valor(medidas, 'score')).toBe(0);
    expect(valor(medidas, 'contratos vigentes')).toBe(0);
    expect(medidas.some((m) => m.falha === 'C2' || m.falha === 'C9')).toBe(false);
  });

  it('as consultas só leem (nenhum comando de escrita)', () => {
    for (const sql of Object.values(SQL_LEGADO)) {
      expect(sql.trim().toLowerCase()).toMatch(/^select\b/);
      expect(sql).not.toMatch(/\b(insert|update|delete|drop|alter|truncate)\b/i);
    }
  });
});
