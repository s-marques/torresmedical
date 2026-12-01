import { describe, expect, it } from 'vitest';
import {
  createFormaPagamentoSchema,
  listFormasPagamentoQuerySchema,
  updateFormaPagamentoSchema,
} from './forma-pagamento';

function mensagens(resultado: { success: boolean; error?: { issues: { message: string }[] } }) {
  return resultado.error?.issues.map((i) => i.message);
}

describe('createFormaPagamentoSchema', () => {
  it('só o nome é obrigatório: aplica os padrões do modal e apara o nome', () => {
    expect(createFormaPagamentoSchema.parse({ nome: '  Pix  ' })).toEqual({
      nome: 'Pix',
      finalidade: 'receber',
      tipo: 'dinheiro',
      prazoRecebimentoDias: 0,
      maxParcelas: 1,
      taxaPercentual: 0,
      movimentaContaBancaria: true,
    });
  });

  it('exige o nome', () => {
    expect(mensagens(createFormaPagamentoSchema.safeParse({ nome: '' }))).toEqual([
      'Nome é obrigatório.',
    ]);
    expect(mensagens(createFormaPagamentoSchema.safeParse({}))).toEqual(['Nome é obrigatório.']);
  });

  it('valida prazo (inteiro ≥ 0), parcelas (inteiro ≥ 1), finalidade e tipo', () => {
    const base = { nome: 'X' };
    expect(
      createFormaPagamentoSchema.safeParse({ ...base, prazoRecebimentoDias: -1 }).success,
    ).toBe(false);
    expect(
      createFormaPagamentoSchema.safeParse({ ...base, prazoRecebimentoDias: 1.5 }).success,
    ).toBe(false);
    expect(createFormaPagamentoSchema.safeParse({ ...base, maxParcelas: 0 }).success).toBe(false);
    expect(createFormaPagamentoSchema.safeParse({ ...base, maxParcelas: 12 }).success).toBe(true);
    expect(createFormaPagamentoSchema.safeParse({ ...base, finalidade: 'x' }).success).toBe(false);
    expect(createFormaPagamentoSchema.safeParse({ ...base, tipo: 'x' }).success).toBe(false);
    expect(createFormaPagamentoSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
});

describe('taxaPercentual', () => {
  it('aceita de 0 a 100 com até 2 casas e rejeita o resto', () => {
    const base = { nome: 'X' };
    for (const taxa of [0, 1.5, 3.5, 12.25, 100]) {
      expect(createFormaPagamentoSchema.safeParse({ ...base, taxaPercentual: taxa }).success).toBe(
        true,
      );
    }
    expect(
      mensagens(createFormaPagamentoSchema.safeParse({ ...base, taxaPercentual: -1 })),
    ).toEqual(['A taxa não pode ser negativa']);
    expect(
      mensagens(createFormaPagamentoSchema.safeParse({ ...base, taxaPercentual: 100.01 })),
    ).toEqual(['A taxa deve ser de no máximo 100%']);
    expect(
      mensagens(createFormaPagamentoSchema.safeParse({ ...base, taxaPercentual: 1.234 })),
    ).toEqual(['A taxa deve ter no máximo 2 casas decimais']);
    expect(updateFormaPagamentoSchema.safeParse({ taxaPercentual: 3.5 }).success).toBe(true);
  });

  it('sistema não é aceito na entrada', () => {
    expect(createFormaPagamentoSchema.safeParse({ nome: 'X', sistema: true }).success).toBe(false);
    expect(updateFormaPagamentoSchema.safeParse({ sistema: false }).success).toBe(false);
  });
});

describe('updateFormaPagamentoSchema', () => {
  it('aceita alteração parcial, inclusive só o ativo (Ativar/Desativar)', () => {
    expect(updateFormaPagamentoSchema.parse({ ativo: false })).toEqual({ ativo: false });
    expect(updateFormaPagamentoSchema.parse({ maxParcelas: 3 })).toEqual({ maxParcelas: 3 });
  });

  it('exige ao menos um campo', () => {
    expect(mensagens(updateFormaPagamentoSchema.safeParse({}))).toEqual([
      'Informe ao menos um campo para alterar',
    ]);
  });
});

describe('listFormasPagamentoQuerySchema', () => {
  it('padrão nome:asc e filtros opcionais', () => {
    const query = listFormasPagamentoQuerySchema.parse({ status: 'ativo', tipo: 'pix' });
    expect(query.sort).toEqual({ field: 'nome', direction: 'asc' });
    expect(query).toMatchObject({ status: 'ativo', tipo: 'pix' });
  });

  it('rejeita ordenação fora da whitelist', () => {
    expect(listFormasPagamentoQuerySchema.safeParse({ sort: 'finalidade:asc' }).success).toBe(
      false,
    );
  });
});
