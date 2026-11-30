import { describe, expect, it } from 'vitest';
import '../../zod-pt-br';
import {
  createSkuCoworkingSchema,
  createSkuPrecoSchema,
  exportSkusCoworkingQuerySchema,
  listSkusCoworkingQuerySchema,
  participacaoPercentual,
  precoNaData,
  skuAtendeModalidade,
  SKU_CATEGORIAS,
  SKU_CODIGO_MAX,
  SKU_UNIDADES,
  updateSkuCoworkingSchema,
} from './sku-coworking';

const NOVO = {
  codigo: ' loc-mes-01 ',
  nome: ' Sala mensal ',
  categoria: 'LOCACAO_MENSAL',
  unidade: 'MES',
  valor: 1200,
  vigenciaInicio: '2026-01-01',
};

function mensagens(resultado: {
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}): Record<string, string> {
  return Object.fromEntries(
    (resultado.error?.issues ?? []).map((i) => [i.path.join('.') || '_', i.message]),
  );
}

describe('categorias e unidades do catálogo', () => {
  it('traz as categorias e unidades pedidas pelo cliente', () => {
    expect(SKU_CATEGORIAS).toEqual([
      'LOCACAO_MENSAL',
      'LOCACAO_PERIODO',
      'LOCACAO_HORA',
      'MIDIA_INDOOR',
      'EVENTOS',
      'OUTRAS',
    ]);
    expect(SKU_UNIDADES).toEqual(['MES', 'PERIODO', 'HORA', 'EVENTO', 'INSERCAO']);
  });
});

describe('createSkuCoworkingSchema', () => {
  it('limpa o texto, deixa o código em maiúsculas e a descrição nula', () => {
    expect(createSkuCoworkingSchema.parse(NOVO)).toEqual({
      codigo: 'LOC-MES-01',
      nome: 'Sala mensal',
      categoria: 'LOCACAO_MENSAL',
      unidade: 'MES',
      descricao: null,
      valor: 1200,
      vigenciaInicio: '2026-01-01',
    });
  });

  it('exige código, nome, categoria, unidade, valor e início da vigência', () => {
    expect(mensagens(createSkuCoworkingSchema.safeParse({}))).toMatchObject({
      codigo: 'Código é obrigatório.',
      nome: 'Nome é obrigatório.',
      valor: 'Valor é obrigatório.',
      vigenciaInicio: 'Início da vigência é obrigatório.',
    });
    expect(Object.keys(mensagens(createSkuCoworkingSchema.safeParse({}))).sort()).toEqual([
      'categoria',
      'codigo',
      'nome',
      'unidade',
      'valor',
      'vigenciaInicio',
    ]);
  });

  it('recusa código só com espaços, código longo, enum inválido, valor negativo e data inválida', () => {
    expect(mensagens(createSkuCoworkingSchema.safeParse({ ...NOVO, codigo: '   ' }))).toEqual({
      codigo: 'Código é obrigatório.',
    });
    expect(
      Object.keys(
        mensagens(
          createSkuCoworkingSchema.safeParse({ ...NOVO, codigo: 'A'.repeat(SKU_CODIGO_MAX + 1) }),
        ),
      ),
    ).toEqual(['codigo']);
    expect(
      Object.keys(
        mensagens(
          createSkuCoworkingSchema.safeParse({
            ...NOVO,
            categoria: 'X',
            unidade: 'Y',
            valor: -1,
            vigenciaInicio: '2026-13-45',
          }),
        ),
      ).sort(),
    ).toEqual(['categoria', 'unidade', 'valor', 'vigenciaInicio']);
  });

  it('não aceita campos fora do formulário', () => {
    expect(mensagens(createSkuCoworkingSchema.safeParse({ ...NOVO, ativo: false }))).toHaveProperty(
      '_',
    );
  });
});

describe('updateSkuCoworkingSchema e createSkuPrecoSchema', () => {
  it('a edição não traz preço e mantém o SKU ativo por padrão', () => {
    const dados = Object.fromEntries(
      Object.entries(NOVO).filter(([chave]) => chave !== 'valor' && chave !== 'vigenciaInicio'),
    );
    expect(updateSkuCoworkingSchema.parse(dados)).toMatchObject({
      codigo: 'LOC-MES-01',
      ativo: true,
    });
    expect(updateSkuCoworkingSchema.parse({ ...dados, ativo: false }).ativo).toBe(false);
    expect(mensagens(updateSkuCoworkingSchema.safeParse({ ...dados, valor: 10 }))).toHaveProperty(
      '_',
    );
  });

  it('o novo preço pede valor e data de início', () => {
    expect(createSkuPrecoSchema.parse({ valor: 99.9, vigenciaInicio: '2026-07-01' })).toEqual({
      valor: 99.9,
      vigenciaInicio: '2026-07-01',
    });
    expect(Object.keys(mensagens(createSkuPrecoSchema.safeParse({}))).sort()).toEqual([
      'valor',
      'vigenciaInicio',
    ]);
  });
});

describe('listagem e exportação', () => {
  it('padrão: código crescente, primeira página', () => {
    expect(listSkusCoworkingQuerySchema.parse({})).toMatchObject({
      sort: { field: 'codigo', direction: 'asc' },
      page: 1,
    });
  });

  it('aceita status e categoria; recusa ordenação fora da lista', () => {
    expect(
      listSkusCoworkingQuerySchema.parse({ status: 'inativo', categoria: 'EVENTOS' }),
    ).toMatchObject({ status: 'inativo', categoria: 'EVENTOS' });
    expect(listSkusCoworkingQuerySchema.safeParse({ sort: 'valor:asc' }).success).toBe(false);
    expect(listSkusCoworkingQuerySchema.safeParse({ categoria: 'x' }).success).toBe(false);
  });

  it('exportação: formato obrigatório e colunas da lista', () => {
    expect(
      exportSkusCoworkingQuerySchema.parse({ format: 'xlsx', columns: 'codigo,precoVigente' })
        .columns,
    ).toEqual(['codigo', 'precoVigente']);
    expect(
      exportSkusCoworkingQuerySchema.safeParse({ format: 'xlsx', columns: 'senha' }).success,
    ).toBe(false);
  });
});

describe('precoNaData (vigência)', () => {
  const PRECOS = [
    { valor: 130, vigenciaInicio: '2026-07-01' },
    { valor: 100, vigenciaInicio: '2026-01-01' },
    { valor: 115, vigenciaInicio: '2026-04-01' },
  ];

  it('vale o preço de início mais recente que não passa da data, em qualquer ordem', () => {
    expect(precoNaData(PRECOS, '2026-01-01')?.valor).toBe(100);
    expect(precoNaData(PRECOS, '2026-03-31')?.valor).toBe(100);
    expect(precoNaData(PRECOS, '2026-04-01')?.valor).toBe(115);
    expect(precoNaData(PRECOS, '2026-06-30')?.valor).toBe(115);
    expect(precoNaData(PRECOS, '2026-07-01')?.valor).toBe(130);
    expect(precoNaData(PRECOS, '2030-01-01')?.valor).toBe(130);
  });

  it('antes do primeiro preço, ou sem preços, não há preço vigente', () => {
    expect(precoNaData(PRECOS, '2025-12-31')).toBeNull();
    expect(precoNaData([], '2026-01-01')).toBeNull();
  });
});

describe('skuAtendeModalidade', () => {
  it('Mensal usa mês, Por Turno usa período e Hora Avulsa usa hora', () => {
    expect(skuAtendeModalidade('MES', 'MENSAL')).toBe(true);
    expect(skuAtendeModalidade('PERIODO', 'TURNO')).toBe(true);
    expect(skuAtendeModalidade('HORA', 'HORA')).toBe(true);
    expect(skuAtendeModalidade('HORA', 'MENSAL')).toBe(false);
    expect(skuAtendeModalidade('EVENTO', 'TURNO')).toBe(false);
    expect(skuAtendeModalidade('INSERCAO', 'HORA')).toBe(false);
  });
});

describe('participacaoPercentual', () => {
  it('arredonda em 1 casa e não divide por zero', () => {
    expect(participacaoPercentual(5, 10)).toBe(50);
    expect(participacaoPercentual(1, 3)).toBe(33.3);
    expect(participacaoPercentual(0, 0)).toBe(0);
    expect(participacaoPercentual(5, 0)).toBe(0);
  });
});
