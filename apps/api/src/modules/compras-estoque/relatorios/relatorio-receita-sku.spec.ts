import type { ConsultaRelatorio } from '../../../common/relatorios/relatorio.types';
import type { VendasService } from '../../comercial-atendimento/vendas/vendas.service';
import type { ContratosSalaService } from '../../gestao-profissionais/salas/contratos-sala.service';
import type { SkusCoworkingService } from '../skus-coworking/skus-coworking.service';
import {
  montarLinhasReceitaSku,
  RelatorioReceitaSku,
  SEM_SKU,
  type SkuCatalogado,
} from './relatorio-receita-sku';

const SALA_MENSAL = 'sku-mensal';
const SALA_HORA = 'sku-hora';
const MIDIA = 'sku-midia';

const CATALOGO = new Map<string, SkuCatalogado>([
  [
    SALA_MENSAL,
    { codigo: 'LOC-MES', nome: 'Sala mensal', categoria: 'LOCACAO_MENSAL', unidade: 'MES' },
  ],
  [
    SALA_HORA,
    { codigo: 'LOC-HORA', nome: 'Sala por hora', categoria: 'LOCACAO_HORA', unidade: 'HORA' },
  ],
  [
    MIDIA,
    { codigo: 'MID-01', nome: 'Painel do hall', categoria: 'MIDIA_INDOOR', unidade: 'INSERCAO' },
  ],
]);

describe('montarLinhasReceitaSku', () => {
  it('volume e faturamento são percentuais separados (5 de 10 vendas não são 50% do faturamento)', () => {
    // Exemplo do documento do cliente: o SKU A tem 5 das 10 vendas (50% do volume), mas vende
    // barato; o SKU B tem as outras 5 e vende caro.
    const linhas = montarLinhasReceitaSku(
      [
        { skuId: SALA_HORA, quantidade: 5, receita: 250 },
        { skuId: MIDIA, quantidade: 5, receita: 750 },
      ],
      CATALOGO,
      'sku',
    );

    const hora = linhas.find((l) => l.item.startsWith('LOC-HORA'));
    const midia = linhas.find((l) => l.item.startsWith('MID-01'));
    expect(hora).toMatchObject({
      quantidade: 5,
      receita: 250,
      valorMedio: 50,
      participacaoVolume: 50,
      participacaoFaturamento: 25,
    });
    expect(midia).toMatchObject({
      quantidade: 5,
      receita: 750,
      valorMedio: 150,
      participacaoVolume: 50,
      participacaoFaturamento: 75,
    });
  });

  it('soma contratos e vendas do mesmo SKU numa linha só', () => {
    const linhas = montarLinhasReceitaSku(
      [
        { skuId: SALA_MENSAL, quantidade: 3, receita: 3600 },
        { skuId: SALA_MENSAL, quantidade: 1, receita: 1300 },
      ],
      CATALOGO,
      'sku',
    );

    expect(linhas).toEqual([
      {
        item: 'LOC-MES · Sala mensal',
        categoria: 'Locação mensal',
        unidade: 'Mês',
        quantidade: 4,
        valorMedio: 1225,
        receita: 4900,
        participacaoVolume: 100,
        participacaoFaturamento: 100,
      },
    ]);
  });

  it('agrupa por categoria, sem unidade (as unidades se misturam)', () => {
    const linhas = montarLinhasReceitaSku(
      [
        { skuId: SALA_MENSAL, quantidade: 2, receita: 2400 },
        { skuId: SALA_HORA, quantidade: 8, receita: 400 },
        { skuId: MIDIA, quantidade: 10, receita: 1000 },
      ],
      CATALOGO,
      'categoria',
    );

    expect(linhas.map((l) => [l.item, l.unidade, l.quantidade, l.receita])).toEqual([
      ['Locação mensal', null, 2, 2400],
      ['Locação por hora', null, 8, 400],
      ['Mídia indoor', null, 10, 1000],
    ]);
    expect(linhas.map((l) => l.participacaoVolume)).toEqual([10, 40, 50]);
    expect(linhas.map((l) => l.participacaoFaturamento)).toEqual([63.2, 10.5, 26.3]);
  });

  it('contrato sem SKU (anterior ao catálogo) aparece à parte', () => {
    const linhas = montarLinhasReceitaSku(
      [
        { skuId: null, quantidade: 1, receita: 900 },
        { skuId: SALA_MENSAL, quantidade: 1, receita: 1100 },
      ],
      CATALOGO,
      'sku',
    );

    expect(linhas.map((l) => l.item)).toEqual([SEM_SKU, 'LOC-MES · Sala mensal']);
    expect(linhas[0]).toMatchObject({ unidade: null, participacaoFaturamento: 45 });
  });

  it('sem movimento não há linhas; quantidade zero não divide por zero', () => {
    expect(montarLinhasReceitaSku([], CATALOGO, 'sku')).toEqual([]);
    expect(
      montarLinhasReceitaSku([{ skuId: SALA_HORA, quantidade: 0, receita: 0 }], CATALOGO, 'sku'),
    ).toMatchObject([{ valorMedio: 0, participacaoVolume: 0, participacaoFaturamento: 0 }]);
  });
});

describe('RelatorioReceitaSku', () => {
  const consulta = (filtros: Record<string, string> = {}): ConsultaRelatorio => ({
    periodo: { de: '2026-10-05', ate: '2026-11-20' },
    intervalo: { gte: new Date('2026-10-05T03:00:00Z'), lt: new Date('2026-11-21T03:00:00Z') },
    filtros,
  });

  function criar() {
    const contratos = {
      receitaPorSku: jest
        .fn()
        .mockResolvedValue([{ skuId: SALA_MENSAL, quantidade: 2, receita: 2400 }]),
    };
    const vendas = {
      receitaPorSku: jest.fn().mockResolvedValue([{ skuId: MIDIA, quantidade: 4, receita: 800 }]),
    };
    const skus = { paraRelatorio: jest.fn().mockResolvedValue(CATALOGO) };
    const relatorio = new RelatorioReceitaSku(
      skus as unknown as SkusCoworkingService,
      contratos as unknown as ContratosSalaService,
      vendas as unknown as VendasService,
    );
    return { relatorio, contratos, vendas };
  }

  it('consulta os contratos pelas competências do período e as vendas pelo intervalo', async () => {
    const { relatorio, contratos, vendas } = criar();
    const consultaPadrao = consulta();

    const linhas = await relatorio.linhas(consultaPadrao);

    expect(contratos.receitaPorSku).toHaveBeenCalledWith('2026-10', '2026-11');
    expect(vendas.receitaPorSku).toHaveBeenCalledWith(consultaPadrao.intervalo);
    expect(linhas.map((l) => [l.item, l.receita])).toEqual([
      ['LOC-MES · Sala mensal', 2400],
      ['MID-01 · Painel do hall', 800],
    ]);
  });

  it('o filtro "Agrupar por categoria" troca as linhas', async () => {
    const { relatorio } = criar();

    const linhas = await relatorio.linhas(consulta({ agrupar: 'categoria' }));

    expect(linhas.map((l) => l.item)).toEqual(['Locação mensal', 'Mídia indoor']);
  });

  it('definição: EST-15, ordenação por receita, filtro de agrupamento, página e totais', async () => {
    const { relatorio } = criar();
    const definicao = relatorio.definicao();

    expect(definicao).toMatchObject({
      id: 'EST-15',
      permissao: 'compras-estoque.skus-coworking.ver',
      ordenacaoPadrao: 'receita:desc',
    });
    expect(definicao.filtros?.[0]).toMatchObject({ parametro: 'agrupar' });
    expect(definicao.colunas.map((c) => c.key)).toEqual([
      'item',
      'categoria',
      'unidade',
      'quantidade',
      'valorMedio',
      'receita',
      'participacaoVolume',
      'participacaoFaturamento',
    ]);

    const c = consulta();
    const ordenadas = await definicao.buscar({
      ...c,
      sort: { field: 'receita', direction: 'desc' },
    });
    expect((ordenadas as Array<{ receita: number }>).map((l) => l.receita)).toEqual([2400, 800]);
    const segunda = await definicao.buscar(
      { ...c, sort: { field: 'receita', direction: 'desc' } },
      { skip: 1, take: 1 },
    );
    expect(segunda).toHaveLength(1);
    expect(await definicao.contar(c)).toBe(2);
    expect(await definicao.totais?.(c)).toEqual({
      quantidade: 6,
      receita: 3200,
      valorMedio: 533.33,
      participacaoVolume: 100,
      participacaoFaturamento: 100,
    });
  });
});
