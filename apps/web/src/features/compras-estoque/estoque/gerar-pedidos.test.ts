import type { SugestaoCompra } from '@torres/shared';
import { describe, expect, it } from 'vitest';
import { agruparPorFornecedor, hojeLocal } from './gerar-pedidos';

const F1 = '00000000-0000-4000-8000-0000000000f1';
const F2 = '00000000-0000-4000-8000-0000000000f2';

function sugestao(parcial: Partial<SugestaoCompra>): SugestaoCompra {
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    nome: 'Luva',
    sku: null,
    categoriaNome: null,
    prioridade: 'URGENTE',
    estoqueAtual: '1',
    estoqueMinimo: '5',
    qtdSugerida: 7,
    diasParaAcabar: 3,
    custoUnitario: '1.5',
    custoTotal: '10.5',
    fornecedorId: F1,
    fornecedorNome: 'Alfa',
    ...parcial,
  };
}

describe('agruparPorFornecedor', () => {
  it('agrupa por fornecedor, na ordem da seleção, com quantidade e custo da sugestão', () => {
    const { pedidos, semFornecedor } = agruparPorFornecedor(
      [
        sugestao({ id: 'p1' }),
        sugestao({ id: 'p2', fornecedorId: F2, qtdSugerida: 2, custoUnitario: '4' }),
        sugestao({ id: 'p3', qtdSugerida: 9, custoUnitario: null }),
      ],
      '2026-11-30',
    );

    expect(semFornecedor).toEqual([]);
    expect(pedidos.map((p) => [p.fornecedorId, p.produtoIds])).toEqual([
      [F1, ['p1', 'p3']],
      [F2, ['p2']],
    ]);
    expect(pedidos[0]?.valoresIniciais).toMatchObject({
      fornecedorId: F1,
      dataPedido: '2026-11-30',
      valorTotal: null,
      itens: [
        { produtoId: 'p1', quantidade: 7, valorUnitario: 1.5 },
        { produtoId: 'p3', quantidade: 9, valorUnitario: 0 },
      ],
    });
  });

  it('separa os produtos sem fornecedor e não gera pedido para eles', () => {
    const sem = sugestao({ id: 'p9', fornecedorId: null, fornecedorNome: null });
    const resultado = agruparPorFornecedor([sem]);
    expect(resultado.pedidos).toEqual([]);
    expect(resultado.semFornecedor).toEqual([sem]);
  });
});

describe('hojeLocal', () => {
  it('devolve a data no formato AAAA-MM-DD', () => {
    expect(hojeLocal(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30');
  });
});
