import { describe, expect, it } from 'vitest';
import { createProtocoloSchema, listProtocolosQuerySchema, valorPorSemana } from './protocolo';

const PRODUTO = '00000000-0000-4000-8000-0000000000b1';
const OUTRO = '00000000-0000-4000-8000-0000000000b2';

describe('createProtocoloSchema', () => {
  it('aplica os padrões do modal e normaliza vazios', () => {
    expect(createProtocoloSchema.parse({ nome: '  Limpeza de pele ', categoria: '' })).toEqual({
      nome: 'Limpeza de pele',
      tipo: 'procedimento',
      categoria: 'Geral',
      profissionalId: null,
      totalSemanas: 1,
      sessoes: 1,
      valorSessao: 0,
      valorTotal: 0,
      ativo: true,
      observacoes: null,
      itens: [],
    });
  });

  it('nome é obrigatório, com a mensagem padrão', () => {
    for (const nome of [undefined, '', '   ']) {
      const resultado = createProtocoloSchema.safeParse({ nome });
      expect(resultado.error?.issues.map((i) => [i.path[0], i.message])).toEqual([
        ['nome', 'Nome é obrigatório.'],
      ]);
    }
  });

  it('valida valor, semanas e itens', () => {
    const resultado = createProtocoloSchema.safeParse({
      nome: 'X',
      valorTotal: -1,
      totalSemanas: 0,
      itens: [{ produtoId: PRODUTO, quantidade: 0 }],
    });
    expect(resultado.error?.issues.map((i) => i.message)).toEqual(
      expect.arrayContaining([
        'O valor não pode ser negativo',
        'O total de semanas deve ser de pelo menos 1',
        'A quantidade deve ser de pelo menos 1',
      ]),
    );
  });

  it('valida sessões, valor por sessão e valor unitário do item', () => {
    const resultado = createProtocoloSchema.safeParse({
      nome: 'X',
      sessoes: 0,
      valorSessao: -5,
      itens: [{ produtoId: PRODUTO, quantidade: 1, valorUnitario: -1 }],
    });
    expect(resultado.error?.issues.map((i) => i.message)).toEqual(
      expect.arrayContaining([
        'O número de sessões deve ser de pelo menos 1',
        'O valor não pode ser negativo',
      ]),
    );
    expect(resultado.error?.issues).toHaveLength(3);
  });

  it('aceita sessões, valor por sessão, ativo e valor unitário', () => {
    const dados = createProtocoloSchema.parse({
      nome: 'X',
      sessoes: 4,
      valorSessao: 302.5,
      valorTotal: 1210,
      ativo: false,
      itens: [{ produtoId: PRODUTO, quantidade: 4, valorUnitario: 12.5 }],
    });
    expect(dados).toMatchObject({ sessoes: 4, valorSessao: 302.5, valorTotal: 1210, ativo: false });
    expect(dados.itens[0]?.valorUnitario).toBe(12.5);
    expect(createProtocoloSchema.safeParse({ nome: 'X', ativo: 'sim' }).success).toBe(false);
  });

  it('recusa produto repetido na composição', () => {
    const resultado = createProtocoloSchema.safeParse({
      nome: 'X',
      itens: [
        { produtoId: PRODUTO, quantidade: 1 },
        { produtoId: PRODUTO, quantidade: 2 },
      ],
    });
    expect(resultado.error?.issues[0]?.message).toBe(
      'Há produtos/serviços repetidos na composição',
    );
    expect(
      createProtocoloSchema.safeParse({
        nome: 'X',
        itens: [
          { produtoId: PRODUTO, quantidade: 1 },
          { produtoId: OUTRO, quantidade: 2 },
        ],
      }).success,
    ).toBe(true);
  });
});

describe('listProtocolosQuerySchema', () => {
  it('aceita filtros e ordena por nome por padrão', () => {
    const query = listProtocolosQuerySchema.parse({ categoria: ' Estética ', search: 'pele' });
    expect(query).toMatchObject({ categoria: 'Estética', search: 'pele' });
    expect(query.sort).toEqual({ field: 'nome', direction: 'asc' });
  });

  it('aceita o filtro de status ativo/inativo e rejeita outro valor', () => {
    expect(listProtocolosQuerySchema.parse({ status: 'inativo' }).status).toBe('inativo');
    expect(listProtocolosQuerySchema.safeParse({ status: 'outro' }).success).toBe(false);
  });

  it('rejeita sort fora da whitelist', () => {
    expect(listProtocolosQuerySchema.safeParse({ sort: 'categoria:asc' }).success).toBe(false);
  });
});

describe('helpers', () => {
  it('valorPorSemana divide o valor pelas semanas', () => {
    expect(valorPorSemana(1210, 4)).toBe(302.5);
    expect(valorPorSemana(250, 1)).toBe(250);
  });
});
