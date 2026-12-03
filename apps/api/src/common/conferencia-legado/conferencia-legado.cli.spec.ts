import type { FonteLegado } from '../migracao-legado/fonte-legado';
import { conferir, exigirEnv, lerArgumentos } from './conferencia-legado.cli';
import { SQL_LEGADO } from './medidas-legado';
import type { ApiSistemaNovo } from './medidas-novo';

describe('conferência: argumentos', () => {
  it('lê o período, o tenant e a pasta de saída', () => {
    expect(
      lerArgumentos(['--de', '2026-06-01', '--ate', '2026-06-30', '--saida', 'x', '--tenant', '3']),
    ).toEqual({ periodo: { de: '2026-06-01', ate: '2026-06-30' }, tenantId: 3, saida: 'x' });
  });

  it('usa o tenant do ambiente ou o padrão 8', () => {
    const argv = ['--de', '2026-06-01', '--ate', '2026-06-30'];
    expect(lerArgumentos(argv, { LEGADO_TENANT_ID: '5' }).tenantId).toBe(5);
    expect(lerArgumentos(argv, {})).toMatchObject({ tenantId: 8, saida: 'migracao-relatorios' });
  });

  it('recusa período ausente ou invertido e tenant inválido', () => {
    expect(() => lerArgumentos(['--de', '2026-06-01'], {})).toThrow('Informe --de e --ate');
    expect(() => lerArgumentos(['--de', '2026-07-01', '--ate', '2026-06-01'], {})).toThrow(
      'Informe --de e --ate',
    );
    expect(() =>
      lerArgumentos(['--de', '2026-06-01', '--ate', '2026-06-30', '--tenant', 'x'], {}),
    ).toThrow('Tenant do legado inválido');
  });

  it('exige as variáveis de ambiente', () => {
    expect(exigirEnv('A', { A: 'valor' })).toBe('valor');
    expect(() => exigirEnv('A', {})).toThrow('Defina A');
  });
});

describe('conferir', () => {
  it('compara as medidas do legado e do sistema novo no período', async () => {
    const fonte: FonteLegado = {
      consultar: <T>(sql: string) =>
        Promise.resolve((sql === SQL_LEGADO.faturamento ? [{ total: '10' }] : []) as T[]),
      encerrar: () => Promise.resolve(),
    };
    const vazia = { data: [], meta: { page: 1, totalPages: 0, total: 0 } };
    const api: ApiSistemaNovo = {
      get: <T>(caminho: string) =>
        Promise.resolve(
          (caminho.endsWith('/resumo') ? { enviadas: 0, respondidas: 0, score: 0 } : vazia) as T,
        ),
    };
    const resultado = await conferir(
      { periodo: { de: '2026-06-01', ate: '2026-06-30' }, tenantId: 8, saida: 'x' },
      fonte,
      api,
    );
    expect(resultado.periodo).toEqual({ de: '2026-06-01', ate: '2026-06-30' });
    expect(resultado.linhas.find((l) => l.metrica === 'faturamento')).toMatchObject({
      legado: 10,
      novo: 0,
      confere: false,
    });
    expect(resultado.divergencias).toBeGreaterThan(0);
  });
});
