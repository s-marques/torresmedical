import { describe, expect, it } from 'vitest';
import {
  calcularSaldoInicialLegado,
  extrairAjusteLegado,
  mapearMovEstoqueLegado,
  mapearMovimentacaoManualLegada,
  mapearTipoEstoqueLegado,
  MOTIVO_SALDO_INICIAL_LEGADO,
  normalizarMotivoLegado,
  somarMovimentacoesLegado,
  tentarMapearMovimentacaoManualLegada,
} from './estoque-legado';

const base = { quantidade: 2, motivo: null, documento: null, custo_unitario: null };

describe('mapearTipoEstoqueLegado', () => {
  it('mapeia E, S e A (qualquer caixa)', () => {
    expect(mapearTipoEstoqueLegado('E')).toBe('ENTRADA');
    expect(mapearTipoEstoqueLegado('s')).toBe('SAIDA');
    expect(mapearTipoEstoqueLegado('A')).toBe('AJUSTE');
  });

  it('recusa tipo desconhecido', () => {
    expect(() => mapearTipoEstoqueLegado('X')).toThrow(/sem de-para/);
  });
});

describe('extrairAjusteLegado', () => {
  it('lê anterior e real', () => {
    expect(extrairAjusteLegado('Ajuste de inventário (anterior: 2.0, real: 1.0)')).toEqual({
      anterior: 2,
      real: 1,
    });
    expect(extrairAjusteLegado('anterior: 1,5; real: 3')).toEqual({ anterior: 1.5, real: 3 });
  });

  it('devolve null fora do padrão', () => {
    expect(extrairAjusteLegado('contagem')).toBeNull();
    expect(extrairAjusteLegado(null)).toBeNull();
  });
});

describe('normalizarMotivoLegado', () => {
  it('Uso Interno e Consumo Interno em qualquer caixa viram "Uso Interno" na saída', () => {
    expect(normalizarMotivoLegado('uso interno', 'SAIDA')).toBe('Uso Interno');
    expect(normalizarMotivoLegado('  USO  INTERNO ', 'SAIDA')).toBe('Uso Interno');
    expect(normalizarMotivoLegado('Consumo Interno', 'SAIDA')).toBe('Uso Interno');
    expect(normalizarMotivoLegado('perda/avaria', 'SAIDA')).toBe('Perda/Avaria');
  });

  it('entrada casa com os rótulos de entrada; o resto fica como texto livre', () => {
    expect(normalizarMotivoLegado('doacao', 'ENTRADA')).toBe('Doação');
    expect(normalizarMotivoLegado('Sobra do evento', 'SAIDA')).toBe('Sobra do evento');
  });

  it('vazio vira null', () => {
    expect(normalizarMotivoLegado('   ', 'SAIDA')).toBeNull();
    expect(normalizarMotivoLegado(null, 'ENTRADA')).toBeNull();
  });
});

describe('mapearMovimentacaoManualLegada', () => {
  it('saída: quantidade positiva, sem saldos, motivo normalizado', () => {
    expect(
      mapearMovimentacaoManualLegada({
        ...base,
        tipo: 'S',
        motivo: 'uso interno',
        documento: ' 123 ',
        custo_unitario: '4.50',
      }),
    ).toEqual({
      tipo: 'SAIDA',
      quantidade: 2,
      saldoAnterior: null,
      saldoPosterior: null,
      motivo: 'Uso Interno',
      documento: '123',
      custoUnitario: 4.5,
    });
  });

  it('ajuste: direção e quantidade pelos valores do motivo', () => {
    const r = mapearMovimentacaoManualLegada({
      ...base,
      tipo: 'A',
      quantidade: 1,
      motivo: 'Ajuste (anterior: 2.0, real: 1.0)',
    });
    expect(r).toMatchObject({
      tipo: 'AJUSTE',
      quantidade: 1,
      saldoAnterior: 2,
      saldoPosterior: 1,
    });
  });

  it('ajuste sem os valores no motivo é recusado', () => {
    expect(() =>
      mapearMovimentacaoManualLegada({ ...base, tipo: 'A', motivo: 'contagem' }),
    ).toThrow(/direção não determinada/);
  });

  it('recusa quantidade não positiva em entrada/saída', () => {
    expect(() => mapearMovimentacaoManualLegada({ ...base, tipo: 'E', quantidade: 0 })).toThrow(
      /positiva/,
    );
  });
});

describe('saldo inicial', () => {
  const entrada = { tipo: 'ENTRADA', quantidade: 10, saldoAnterior: null, saldoPosterior: null };
  const saida = { tipo: 'SAIDA', quantidade: 3, saldoAnterior: null, saldoPosterior: null };
  const ajuste = { tipo: 'AJUSTE', quantidade: 1, saldoAnterior: 7, saldoPosterior: 6 } as const;

  it('soma entradas, saídas e ajustes (posterior − anterior)', () => {
    expect(somarMovimentacoesLegado([entrada, saida, ajuste] as never)).toBe(6);
  });

  it('não gera movimentação quando a soma já fecha', () => {
    expect(calcularSaldoInicialLegado(6, [entrada, saida, ajuste] as never)).toBeNull();
  });

  it('gera AJUSTE de saldo inicial com anterior = soma e posterior = saldo do legado', () => {
    expect(calcularSaldoInicialLegado('8.5', [entrada, saida, ajuste] as never)).toEqual({
      tipo: 'AJUSTE',
      quantidade: 2.5,
      saldoAnterior: 6,
      saldoPosterior: 8.5,
      motivo: MOTIVO_SALDO_INICIAL_LEGADO,
      documento: null,
      custoUnitario: null,
    });
  });

  it('produto sem movimentação e com saldo: saldo inicial parte de zero', () => {
    expect(calcularSaldoInicialLegado(4, [])).toMatchObject({
      saldoAnterior: 0,
      saldoPosterior: 4,
      quantidade: 4,
    });
  });

  it('saldo final nunca diverge do legado (sem erro de ponto flutuante)', () => {
    const movs = [0.1, 0.2].map((q) => ({
      tipo: 'ENTRADA' as const,
      quantidade: q,
      saldoAnterior: null,
      saldoPosterior: null,
    }));
    expect(somarMovimentacoesLegado(movs)).toBe(0.3);
    expect(calcularSaldoInicialLegado(0.3, movs)).toBeNull();
  });

  it('saldo legado menor que a soma gera ajuste para baixo', () => {
    const r = calcularSaldoInicialLegado(2, [entrada] as never);
    expect(r).toMatchObject({ quantidade: 8, saldoAnterior: 10, saldoPosterior: 2 });
  });
});

describe('mapearMovEstoqueLegado', () => {
  it('entrada de compra: mantém saldos e motivo do legado', () => {
    expect(
      mapearMovEstoqueLegado({
        tipo: 'entrada',
        quantidade: '3.000',
        estoque_anterior: '2.000',
        estoque_posterior: '5.000',
        motivo: 'Importação XML NF 10',
      }),
    ).toMatchObject({
      tipo: 'ENTRADA',
      quantidade: 3,
      saldoAnterior: 2,
      saldoPosterior: 5,
      motivo: 'Importação XML NF 10',
    });
  });

  it('recusa tipo diferente de entrada e quantidade não positiva', () => {
    const l = { quantidade: 1, estoque_anterior: 0, estoque_posterior: 1, motivo: null };
    expect(() => mapearMovEstoqueLegado({ ...l, tipo: 'saida' })).toThrow(/sem de-para/);
    expect(() => mapearMovEstoqueLegado({ ...l, tipo: 'entrada', quantidade: 0 })).toThrow(
      /positiva/,
    );
  });
});

describe('tentarMapearMovimentacaoManualLegada', () => {
  it('descarta saída de quantidade zero e ajuste sem motivo, com o porquê', () => {
    expect(
      tentarMapearMovimentacaoManualLegada({ ...base, tipo: 'S', quantidade: '0.000' }),
    ).toMatchObject({ importada: false, motivoDescarte: expect.stringContaining('positiva') });
    expect(tentarMapearMovimentacaoManualLegada({ ...base, tipo: 'A', motivo: '' })).toMatchObject({
      importada: false,
    });
  });

  it('importa o registro válido', () => {
    expect(tentarMapearMovimentacaoManualLegada({ ...base, tipo: 'E' })).toMatchObject({
      importada: true,
      movimentacao: { tipo: 'ENTRADA', quantidade: 2 },
    });
  });
});
