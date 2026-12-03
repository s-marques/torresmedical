import { MOTIVO_SALDO_INICIAL_LEGADO } from '@torres/shared';
import {
  codigoDescarteEstoque,
  montarCompraLegado,
  montarMovimentacaoManual,
  observacoesComForma,
  saldosIniciais,
  type CompraLegadoLinha,
  type EstoqueLegadoCompleta,
  type MovEstoqueLegadoCompleta,
} from './compras-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const COMPRA: CompraLegadoLinha = {
  id: 1,
  fornecedor_id: 30,
  numero_nf: ' 123 ',
  serie_nf: '1',
  chave_nf: '',
  valor_frete: '10.00',
  valor_desconto: '5.00',
  valor_total: '105.00',
  data_emissao: null,
  data_entrada: '0026-05-30',
  status: 'recebida',
  observacoes: ' Compra fictícia ',
  forma_pagamento: 'Outros',
  arquivo_nf_url: 'r2://bucket/nf.pdf',
  created_at: '2026-05-30 10:00:00',
  updated_at: null,
};

function entrada(id: number, produto: number, quantidade: string): MovEstoqueLegadoCompleta {
  return {
    id,
    produto_id: produto,
    tipo: 'entrada',
    quantidade,
    estoque_anterior: '0',
    estoque_posterior: quantidade,
    origem_id: 1,
    motivo: 'Entrada por compra NF 123',
    usuario_id: null,
    created_at: '2026-06-01 10:00:00',
  };
}

function manual(id: number, produto: number, parcial: Partial<EstoqueLegadoCompleta>) {
  return {
    id,
    produto_id: produto,
    tipo: 'S',
    quantidade: '1',
    custo_unitario: null,
    motivo: 'consumo interno',
    documento: null,
    usuario_id: null,
    created_at: '2026-06-02 10:00:00',
    ...parcial,
  };
}

describe('compras-legado (#178)', () => {
  it('compra: ano corrigido, NF nas observações, frete e desconto (#303)', () => {
    expect(montarCompraLegado(COMPRA)).toEqual({
      formaPagamento: 'Outros',
      avisos: ['ARQUIVO_DA_NF_NAO_MIGRADO', 'ENTRADA_ANO_CORRIGIDO'],
      dados: {
        numeroNf: '123',
        serieNf: '1',
        chaveNf: null,
        dataEmissao: null,
        dataEntrada: new Date('2026-05-30T00:00:00.000Z'),
        frete: 10,
        desconto: 5,
        valorTotal: 105,
        status: 'RECEBIDA',
        observacoes: 'Compra fictícia\n\nArquivo da NF no sistema anterior: r2://bucket/nf.pdf',
        createdAt: new Date('2026-05-30T13:00:00.000Z'),
      },
    });
    const simples = montarCompraLegado({
      ...COMPRA,
      arquivo_nf_url: null,
      observacoes: null,
      data_entrada: '2026-06-01',
      data_emissao: '2026-05-31',
    });
    expect(simples?.dados).toMatchObject({
      observacoes: null,
      dataEmissao: new Date('2026-05-31T00:00:00.000Z'),
    });
    expect(simples?.avisos).toEqual([]);
    expect(montarCompraLegado({ ...COMPRA, status: 'devolvida' })).toBeNull();
    expect(observacoesComForma(null, 'Outros')).toBe(
      'Forma de pagamento no sistema anterior: Outros',
    );
    expect(observacoesComForma('Obs', 'Outros')).toBe(
      'Obs\n\nForma de pagamento no sistema anterior: Outros',
    );
  });

  it('movimentação manual: motivo normalizado e descarte com código (#304)', () => {
    expect(montarMovimentacaoManual(manual(1, 10, {}))).toEqual({
      importada: true,
      movimentacao: expect.objectContaining({
        tipo: 'SAIDA',
        quantidade: 1,
        motivo: 'Uso Interno',
      }),
    });
    expect(montarMovimentacaoManual(manual(2, 10, { quantidade: '0' }))).toEqual({
      importada: false,
      codigo: 'QUANTIDADE_ZERO',
    });
    expect(montarMovimentacaoManual(manual(3, 10, { tipo: 'A', motivo: null }))).toEqual({
      importada: false,
      codigo: 'AJUSTE_SEM_DIRECAO',
    });
    expect(codigoDescarteEstoque('outro erro')).toBe('MOVIMENTACAO_INVALIDA');
  });

  it('saldo inicial só nos produtos em que a soma não fecha com o estoque do legado', () => {
    const saldos = saldosIniciais(
      [
        { id: 10, estoque_atual: '4' },
        { id: 11, estoque_atual: '2.000' },
        { id: 12, estoque_atual: '0' },
        { id: 13, estoque_atual: null },
      ],
      [entrada(1, 10, '5'), entrada(2, 11, '2')],
      [
        manual(1, 10, {}),
        manual(2, 12, {}),
        // Descartada: não entra na soma, o saldo inicial cobre.
        manual(3, 12, { quantidade: '0' }),
      ],
    );
    expect([...saldos.keys()]).toEqual([12]);
    expect(saldos.get(12)).toEqual({
      tipo: 'AJUSTE',
      quantidade: 1,
      saldoAnterior: -1,
      saldoPosterior: 0,
      motivo: MOTIVO_SALDO_INICIAL_LEGADO,
      documento: null,
      custoUnitario: null,
    });
  });
});
