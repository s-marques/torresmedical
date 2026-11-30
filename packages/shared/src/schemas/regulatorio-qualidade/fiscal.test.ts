import { describe, expect, it } from 'vitest';
import { CONFIGURACAO_FISCAL_PADRAO, configuracaoFiscalInputSchema } from './configuracao-fiscal';
import { exportNotasFiscaisQuerySchema, listNotasFiscaisQuerySchema } from './nota-fiscal';

const BASE = {
  ambiente: 'HOMOLOGACAO',
  regimeTributario: 'SIMPLES_NACIONAL',
  serieNfe: 1,
  proximoNumeroNfe: 1,
  serieNfse: 1,
  proximoNumeroNfse: 1,
};

describe('configuracaoFiscalInputSchema', () => {
  it('só os campos com padrão do print são obrigatórios; o resto vira null', () => {
    expect(configuracaoFiscalInputSchema.parse(BASE)).toEqual({
      ...BASE,
      inscricaoEstadual: null,
      inscricaoMunicipal: null,
      codigoMunicipioIbge: null,
      cnaePrincipal: null,
      cscId: null,
      cscToken: null,
    });
  });

  it('o padrão da tela segue os prints do inventário', () => {
    expect(CONFIGURACAO_FISCAL_PADRAO).toMatchObject({
      ambiente: 'HOMOLOGACAO',
      regimeTributario: 'SIMPLES_NACIONAL',
      serieNfe: 1,
      proximoNumeroNfse: 1,
    });
  });

  it('vazios usam a mensagem padrão de obrigatório', () => {
    const erros = configuracaoFiscalInputSchema
      .safeParse({ ambiente: '', regimeTributario: '' })
      .error?.issues.map((i) => i.message);
    expect(erros).toEqual(
      expect.arrayContaining(['Ambiente é obrigatório.', 'Regime Tributário é obrigatório.']),
    );
  });

  it('IBGE e CNAE aceitam máscara e exigem 7 dígitos', () => {
    const lido = configuracaoFiscalInputSchema.parse({
      ...BASE,
      codigoMunicipioIbge: '3550308',
      cnaePrincipal: '8630-5/03',
    });
    expect(lido.cnaePrincipal).toBe('8630503');
    for (const campo of ['codigoMunicipioIbge', 'cnaePrincipal']) {
      expect(configuracaoFiscalInputSchema.safeParse({ ...BASE, [campo]: '123' }).success).toBe(
        false,
      );
      expect(configuracaoFiscalInputSchema.parse({ ...BASE, [campo]: '' })[campo as 'cscId']).toBe(
        null,
      );
    }
  });

  it('séries e números pedem inteiro maior que zero', () => {
    for (const valor of [0, -1, 1.5]) {
      expect(configuracaoFiscalInputSchema.safeParse({ ...BASE, serieNfe: valor }).success).toBe(
        false,
      );
    }
  });

  it('rejeita ambiente e regime fora das listas e campos desconhecidos', () => {
    expect(configuracaoFiscalInputSchema.safeParse({ ...BASE, ambiente: 'TESTE' }).success).toBe(
      false,
    );
    expect(
      configuracaoFiscalInputSchema.safeParse({ ...BASE, regimeTributario: 'X' }).success,
    ).toBe(false);
    expect(configuracaoFiscalInputSchema.safeParse({ ...BASE, extra: 1 }).success).toBe(false);
  });
});

describe('listNotasFiscaisQuerySchema', () => {
  it('usa data de emissão decrescente por padrão e aceita os chips de tipo e status', () => {
    const query = listNotasFiscaisQuerySchema.parse({ tipo: 'NFE', status: 'PENDENTE' });
    expect(query.sort).toEqual({ field: 'dataEmissao', direction: 'desc' });
    expect(query).toMatchObject({ tipo: 'NFE', status: 'PENDENTE' });
  });

  it('rejeita tipo, status e ordenação fora da lista', () => {
    expect(listNotasFiscaisQuerySchema.safeParse({ tipo: 'NF' }).success).toBe(false);
    expect(listNotasFiscaisQuerySchema.safeParse({ status: 'X' }).success).toBe(false);
    expect(listNotasFiscaisQuerySchema.safeParse({ sort: 'cnpj:asc' }).success).toBe(false);
  });

  it('a exportação aceita as colunas do grid', () => {
    const query = exportNotasFiscaisQuerySchema.parse({ format: 'xlsx', columns: 'tipo,numero' });
    expect(query.columns).toEqual(['tipo', 'numero']);
  });
});
