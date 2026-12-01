import { describe, expect, it } from 'vitest';
import {
  baixarContaPagarSchema,
  CONTA_PAGAR_APROVACOES,
  CONTA_PAGAR_ROTULO_APROVACAO,
  recusarContaPagarSchema,
  createContaPagarSchema,
  listContasPagarQuerySchema,
  rotuloParcelaContaPagar,
  statusExibicaoContaPagar,
} from './conta-pagar';

describe('createContaPagarSchema', () => {
  const base = { descricao: 'Água Cuiaba', valor: 150, dataVencimento: '2026-12-10' };

  it('exige a descrição', () => {
    const r = createContaPagarSchema.safeParse({ ...base, descricao: '  ' });
    expect(r.error?.issues[0]?.message).toBe('Descrição é obrigatório.');
  });

  it('exige o valor e rejeita valor zero ou negativo', () => {
    const semValor = { descricao: base.descricao, dataVencimento: base.dataVencimento };
    expect(createContaPagarSchema.safeParse(semValor).error?.issues[0]?.message).toBe(
      'Valor é obrigatório.',
    );
    expect(createContaPagarSchema.safeParse({ ...base, valor: 0 }).success).toBe(false);
    expect(createContaPagarSchema.safeParse({ ...base, valor: -10 }).success).toBe(false);
  });

  it('exige a data de vencimento', () => {
    const r = createContaPagarSchema.safeParse({ ...base, dataVencimento: '' });
    expect(r.error?.issues[0]?.message).toBe('Data de vencimento é obrigatória.');
  });

  it('aceita sem beneficiário; tipo padrão Fornecedor e status padrão Pendente', () => {
    const r = createContaPagarSchema.parse(base);
    expect(r).toMatchObject({
      beneficiarioTipo: 'FORNECEDOR',
      beneficiarioId: null,
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      status: 'PENDENTE',
      observacoes: null,
    });
  });

  it('aceita beneficiarioTipo FUNCIONARIO', () => {
    const r = createContaPagarSchema.parse({ ...base, beneficiarioTipo: 'FUNCIONARIO' });
    expect(r.beneficiarioTipo).toBe('FUNCIONARIO');
  });

  it('rejeita campos fora do schema', () => {
    expect(createContaPagarSchema.safeParse({ ...base, extra: 'x' }).success).toBe(false);
  });
});

describe('listContasPagarQuerySchema', () => {
  it('ordena por vencimento asc por padrão e filtra por status e período', () => {
    const q = listContasPagarQuerySchema.parse({
      status: 'VENCIDO',
      vencimentoDe: '2026-01-01',
      vencimentoAte: '2026-01-31',
    });
    expect(q.sort).toEqual({ field: 'dataVencimento', direction: 'asc' });
    expect(q.status).toBe('VENCIDO');
    expect(listContasPagarQuerySchema.safeParse({ status: 'x' }).success).toBe(false);
  });
});

describe('statusExibicaoContaPagar', () => {
  const HOJE = new Date().toISOString().slice(0, 10);
  const ONTEM = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  it('mostra "Vencido" só quando pendente e com vencimento no passado', () => {
    expect(statusExibicaoContaPagar({ status: 'PENDENTE', dataVencimento: ONTEM })).toBe('VENCIDO');
    expect(statusExibicaoContaPagar({ status: 'PENDENTE', dataVencimento: HOJE })).toBe('PENDENTE');
    expect(statusExibicaoContaPagar({ status: 'PAGO', dataVencimento: ONTEM })).toBe('PAGO');
    expect(statusExibicaoContaPagar({ status: 'CANCELADO', dataVencimento: ONTEM })).toBe(
      'CANCELADO',
    );
  });
});

describe('baixarContaPagarSchema', () => {
  const base = { dataPagamento: '2026-11-04', valorPago: 100 };

  it('exige a data de pagamento e o valor pago', () => {
    expect(baixarContaPagarSchema.safeParse({ valorPago: 100 }).error?.issues[0]?.message).toBe(
      'Data de pagamento é obrigatória.',
    );
    expect(
      baixarContaPagarSchema.safeParse({ dataPagamento: '2026-11-04' }).error?.issues[0]?.message,
    ).toBe('Valor pago é obrigatório.');
  });

  it('rejeita valor pago zero ou negativo', () => {
    expect(baixarContaPagarSchema.safeParse({ ...base, valorPago: 0 }).success).toBe(false);
    expect(baixarContaPagarSchema.safeParse({ ...base, valorPago: -1 }).success).toBe(false);
  });

  it('juros e desconto são opcionais com padrão 0', () => {
    const r = baixarContaPagarSchema.parse(base);
    expect(r).toMatchObject({
      juros: 0,
      desconto: 0,
      formaPagamentoId: null,
      contaBancariaId: null,
    });
  });
});

describe('aprovação da conta a pagar (#164)', () => {
  it('recusar exige o motivo, sem espaços nas pontas e com limite', () => {
    expect(recusarContaPagarSchema.safeParse({}).error?.issues[0]?.message).toBe(
      'Motivo é obrigatório.',
    );
    expect(recusarContaPagarSchema.safeParse({ motivo: '   ' }).success).toBe(false);
    expect(recusarContaPagarSchema.parse({ motivo: '  Valor errado ' })).toEqual({
      motivo: 'Valor errado',
    });
    expect(recusarContaPagarSchema.safeParse({ motivo: 'x'.repeat(501) }).success).toBe(false);
    expect(recusarContaPagarSchema.safeParse({ motivo: 'ok', extra: 1 }).success).toBe(false);
  });

  it('a listagem aceita o filtro de aprovação e rejeita valor desconhecido', () => {
    expect(listContasPagarQuerySchema.parse({ aprovacao: 'LANCADA' }).aprovacao).toBe('LANCADA');
    expect(listContasPagarQuerySchema.parse({}).aprovacao).toBeUndefined();
    expect(listContasPagarQuerySchema.safeParse({ aprovacao: 'OUTRA' }).success).toBe(false);
  });

  it('os rótulos cobrem todas as situações', () => {
    expect(CONTA_PAGAR_APROVACOES.map((a) => CONTA_PAGAR_ROTULO_APROVACAO[a])).toEqual([
      'Aguardando aprovação',
      'Aprovada',
      'Recusada',
    ]);
  });
});

describe('parcela, emissão e compra (#308)', () => {
  const base = { descricao: 'Água Cuiaba', valor: 150, dataVencimento: '2026-12-10' };
  const COMPRA = '5a9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

  it('os três campos são opcionais e vazios viram nulo', () => {
    expect(createContaPagarSchema.parse(base)).toMatchObject({
      numeroParcela: null,
      dataEmissao: null,
      compraId: null,
    });
    expect(createContaPagarSchema.parse({ ...base, dataEmissao: '' }).dataEmissao).toBeNull();
  });

  it('aceita parcela dentro do total, emissão e compra', () => {
    const r = createContaPagarSchema.parse({
      ...base,
      totalParcelas: 12,
      numeroParcela: 3,
      dataEmissao: '2026-11-30',
      compraId: COMPRA,
    });
    expect(r).toMatchObject({ numeroParcela: 3, dataEmissao: '2026-11-30', compraId: COMPRA });
  });

  it('recusa parcela maior que o total, parcela zero e compra inválida', () => {
    const maior = createContaPagarSchema.safeParse({ ...base, totalParcelas: 2, numeroParcela: 3 });
    expect(maior.error?.issues[0]).toMatchObject({
      message: 'O número da parcela não pode passar do total de parcelas',
      path: ['numeroParcela'],
    });
    expect(createContaPagarSchema.safeParse({ ...base, numeroParcela: 0 }).success).toBe(false);
    expect(createContaPagarSchema.safeParse({ ...base, compraId: 'x' }).success).toBe(false);
  });

  it('recusa emissão inválida ou com ano absurdo (como o 0026 do legado)', () => {
    expect(createContaPagarSchema.safeParse({ ...base, dataEmissao: '0026-10-15' }).success).toBe(
      false,
    );
    expect(createContaPagarSchema.safeParse({ ...base, dataEmissao: '31/11/2026' }).success).toBe(
      false,
    );
  });

  it('o rótulo da parcela é x/y só quando há parcelamento', () => {
    expect(rotuloParcelaContaPagar({ numeroParcela: 3, totalParcelas: 12 })).toBe('3/12');
    expect(rotuloParcelaContaPagar({ numeroParcela: 1, totalParcelas: 1 })).toBe('');
    expect(rotuloParcelaContaPagar({ numeroParcela: null, totalParcelas: 6 })).toBe('');
  });

  it('a listagem aceita o filtro por grupo de parcelas e a ordenação por emissão', () => {
    const GRUPO = '6b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    const r = listContasPagarQuerySchema.parse({ grupoParcelaId: GRUPO, sort: 'dataEmissao:desc' });
    expect(r.grupoParcelaId).toBe(GRUPO);
    expect(r.sort).toEqual({ field: 'dataEmissao', direction: 'desc' });
    expect(listContasPagarQuerySchema.safeParse({ grupoParcelaId: 'x' }).success).toBe(false);
  });
});
