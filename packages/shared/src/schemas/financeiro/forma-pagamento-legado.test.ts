import { describe, expect, it } from 'vitest';
import { createFormaPagamentoSchema } from './forma-pagamento';
import { mapearFormaPagamentoLegado, type FormaPagamentoLegado } from './forma-pagamento-legado';

function legado(parcial: Partial<FormaPagamentoLegado>): FormaPagamentoLegado {
  return {
    nome: 'Dinheiro',
    tipo: 'dinheiro',
    taxa_percentual: 0,
    prazo_recebimento: 0,
    ativo: true,
    max_parcelas: 1,
    movimenta_banco: true,
    sistema: false,
    ...parcial,
  };
}

describe('mapearFormaPagamentoLegado', () => {
  it('converte os tipos de recebimento com taxa, prazo e parcelas', () => {
    expect(
      mapearFormaPagamentoLegado(
        legado({
          nome: 'Cartão de Crédito',
          tipo: 'credito',
          taxa_percentual: 3.5,
          prazo_recebimento: 30,
          max_parcelas: 12,
        }),
      ),
    ).toEqual({
      dados: {
        nome: 'Cartão de Crédito',
        finalidade: 'receber',
        tipo: 'cartao_credito',
        prazoRecebimentoDias: 30,
        maxParcelas: 12,
        taxaPercentual: 3.5,
        movimentaContaBancaria: true,
      },
      sistema: false,
      ativo: true,
    });
    expect(
      mapearFormaPagamentoLegado(legado({ tipo: 'debito', taxa_percentual: 1.5 }))?.dados,
    ).toMatchObject({
      tipo: 'cartao_debito',
      taxaPercentual: 1.5,
    });
  });

  it('"pagar" vira finalidade pagar e o tipo sai do nome', () => {
    const tipoDe = (nome: string) =>
      mapearFormaPagamentoLegado(legado({ nome, tipo: 'pagar' }))?.dados;
    expect(tipoDe('PIX')).toMatchObject({ finalidade: 'pagar', tipo: 'pix' });
    expect(tipoDe('Boleto')).toMatchObject({ finalidade: 'pagar', tipo: 'boleto' });
    expect(tipoDe('Fatura')).toMatchObject({ finalidade: 'pagar', tipo: 'pagamento' });
    expect(tipoDe('Voucher')).toMatchObject({ finalidade: 'pagar', tipo: 'pagamento' });
    expect(tipoDe('Débito em conta')).toMatchObject({ finalidade: 'pagar', tipo: 'pagamento' });
  });

  it('Permuta e Cortesia do sistema migram protegidas; a Cortesia fica inativa', () => {
    expect(
      mapearFormaPagamentoLegado(
        legado({ nome: 'PERMUTA', tipo: 'permuta', sistema: true, movimenta_banco: false }),
      ),
    ).toMatchObject({
      sistema: true,
      ativo: true,
      dados: { tipo: 'permuta', movimentaContaBancaria: false },
    });
    expect(
      mapearFormaPagamentoLegado(
        legado({
          nome: 'CORTESIA',
          tipo: 'cortesia',
          sistema: true,
          ativo: false,
          movimenta_banco: false,
        }),
      ),
    ).toMatchObject({ sistema: true, ativo: false, dados: { tipo: 'cortesia' } });
  });

  it('o Voucher de recebimento vira o tipo Voucher: forma de sistema que não movimenta banco (#388)', () => {
    const migrada = mapearFormaPagamentoLegado(legado({ nome: ' Voucher ', tipo: 'dinheiro' }));
    expect(migrada).toMatchObject({
      dados: {
        nome: 'Voucher',
        finalidade: 'receber',
        tipo: 'voucher',
        movimentaContaBancaria: false,
      },
      sistema: true,
      ativo: true,
    });
    expect(createFormaPagamentoSchema.safeParse(migrada.dados).success).toBe(true);
    // Só o Voucher em dinheiro: o de convênio (inativo) e o de saída seguem como estavam.
    expect(
      mapearFormaPagamentoLegado(legado({ nome: 'Voucher', tipo: 'convenio', ativo: false })).dados
        .tipo,
    ).toBe('convenio');
    expect(mapearFormaPagamentoLegado(legado({ nome: 'Voucher', tipo: 'pagar' })).dados.tipo).toBe(
      'pagamento',
    );
  });

  it('migra inativas as que não são do sistema ("teste" e o Voucher inativo)', () => {
    expect(mapearFormaPagamentoLegado(legado({ nome: 'teste', ativo: false }))).toMatchObject({
      sistema: false,
      ativo: false,
      dados: { tipo: 'dinheiro' },
    });
    expect(
      mapearFormaPagamentoLegado(legado({ nome: 'Voucher', tipo: 'convenio', ativo: false })),
    ).toMatchObject({ sistema: false, ativo: false, dados: { tipo: 'convenio' } });
  });

  it('o resultado passa no schema de criação e tipo desconhecido falha', () => {
    const migrada = mapearFormaPagamentoLegado(
      legado({ nome: 'Convênio', tipo: 'convenio', prazo_recebimento: 30 }),
    );
    expect(createFormaPagamentoSchema.safeParse(migrada?.dados).success).toBe(true);
    expect(() => mapearFormaPagamentoLegado(legado({ tipo: 'cheque' }))).toThrow(/desconhecido/);
  });
});
