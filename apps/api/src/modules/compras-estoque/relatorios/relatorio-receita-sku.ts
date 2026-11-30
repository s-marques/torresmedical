import { forwardRef, Inject, Injectable } from '@nestjs/common';
import {
  participacaoPercentual,
  SKU_CATEGORIA_ROTULOS,
  SKU_UNIDADE_ROTULOS,
  type FiltroRelatorio,
  type SkuCategoria,
  type SkuUnidade,
} from '@torres/shared';
import {
  definirRelatorio,
  type ColunaRelatorioDef,
  type ConsultaRelatorio,
  type ReportDefinition,
} from '../../../common/relatorios/relatorio.types';
import { ordenarEPaginar } from '../../comercial-atendimento/relatorios/relatorios-comercial';
import { VendasService } from '../../comercial-atendimento/vendas/vendas.service';
import { ContratosSalaService } from '../../gestao-profissionais/salas/contratos-sala.service';
import { SkusCoworkingService } from '../skus-coworking/skus-coworking.service';

export const SEM_SKU = 'Sem SKU (contratos anteriores ao catálogo)';

export interface LinhaReceitaSku {
  item: string;
  categoria: string;
  unidade: string | null;
  quantidade: number;
  /** Receita ÷ quantidade: o valor médio cobrado por unidade. */
  valorMedio: number;
  receita: number;
  /** Quantidade do item ÷ quantidade total, em %. */
  participacaoVolume: number;
  /** Receita do item ÷ receita total, em %. */
  participacaoFaturamento: number;
}

/** Movimento de um SKU no período (`skuId` nulo = contrato sem SKU). */
export interface MovimentoSku {
  skuId: string | null;
  quantidade: number;
  receita: number;
}

export interface SkuCatalogado {
  codigo: string;
  nome: string;
  categoria: SkuCategoria;
  unidade: SkuUnidade;
}

const arredondar = (valor: number, casas = 2): number => {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
};

/**
 * Junta contratos e vendas, soma por SKU (ou por categoria) e calcula as participações. Volume e
 * faturamento são percentuais separados: 5 de 10 vendas de um SKU são 50% do volume, e não
 * necessariamente 50% do faturamento (requisito do cliente, mapa mental p. 3).
 */
export function montarLinhasReceitaSku(
  movimentos: readonly MovimentoSku[],
  catalogo: ReadonlyMap<string, SkuCatalogado>,
  agrupar: 'sku' | 'categoria',
): LinhaReceitaSku[] {
  interface Grupo {
    item: string;
    categoria: string;
    unidade: string | null;
    quantidade: number;
    receita: number;
  }
  const grupos = new Map<string, Grupo>();
  for (const m of movimentos) {
    const sku = m.skuId ? catalogo.get(m.skuId) : undefined;
    const categoria = sku ? SKU_CATEGORIA_ROTULOS[sku.categoria] : SEM_SKU;
    const chave = agrupar === 'categoria' ? categoria : (m.skuId ?? 'sem-sku');
    const grupo = grupos.get(chave) ?? {
      item: agrupar === 'categoria' ? categoria : sku ? `${sku.codigo} · ${sku.nome}` : SEM_SKU,
      categoria,
      unidade: agrupar === 'sku' && sku ? SKU_UNIDADE_ROTULOS[sku.unidade] : null,
      quantidade: 0,
      receita: 0,
    };
    grupo.quantidade += m.quantidade;
    grupo.receita += m.receita;
    grupos.set(chave, grupo);
  }
  const lista = [...grupos.values()];
  const totalQuantidade = lista.reduce((soma, g) => soma + g.quantidade, 0);
  const totalReceita = lista.reduce((soma, g) => soma + g.receita, 0);
  return lista.map((g) => ({
    item: g.item,
    categoria: g.categoria,
    unidade: g.unidade,
    quantidade: arredondar(g.quantidade, 2),
    valorMedio: g.quantidade === 0 ? 0 : arredondar(g.receita / g.quantidade),
    receita: arredondar(g.receita),
    participacaoVolume: participacaoPercentual(g.quantidade, totalQuantidade),
    participacaoFaturamento: participacaoPercentual(g.receita, totalReceita),
  }));
}

const FILTRO_AGRUPAR: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'agrupar',
  rotulo: 'Agrupar por',
  opcoes: [
    { valor: 'sku', rotulo: 'SKU' },
    { valor: 'categoria', rotulo: 'Categoria' },
  ],
};

const coluna = (
  key: keyof LinhaReceitaSku & string,
  header: string,
  extra: Partial<ColunaRelatorioDef<LinhaReceitaSku>> = {},
): ColunaRelatorioDef<LinhaReceitaSku> => ({
  key,
  header,
  value: (linha) => linha[key] as never,
  ordenavel: true,
  ...extra,
});

/**
 * EST-15: quantidade, valor e receita por SKU do coworking (issue #169). Reúne a receita dos
 * contratos de sala (contas a receber das competências do período) e das vendas com item de SKU
 * (finalizadas no período). O financeiro é do coworking, não do locatário.
 */
@Injectable()
export class RelatorioReceitaSku {
  constructor(
    private readonly skus: SkusCoworkingService,
    @Inject(forwardRef(() => ContratosSalaService))
    private readonly contratos: ContratosSalaService,
    @Inject(forwardRef(() => VendasService)) private readonly vendas: VendasService,
  ) {}

  async linhas({ periodo, intervalo, filtros }: ConsultaRelatorio): Promise<LinhaReceitaSku[]> {
    const [doContrato, dasVendas, catalogo] = await Promise.all([
      this.contratos.receitaPorSku(periodo.de.slice(0, 7), periodo.ate.slice(0, 7)),
      this.vendas.receitaPorSku(intervalo),
      this.skus.paraRelatorio(),
    ]);
    const agrupar = filtros.agrupar === 'categoria' ? 'categoria' : 'sku';
    return montarLinhasReceitaSku([...doContrato, ...dasVendas], catalogo, agrupar);
  }

  definicao(): ReportDefinition {
    return definirRelatorio<LinhaReceitaSku>({
      id: 'EST-15',
      nome: 'Receita por SKU do Coworking',
      permissao: 'compras-estoque.skus-coworking.ver',
      colunas: [
        coluna('item', 'SKU / Categoria', { width: 3 }),
        coluna('categoria', 'Categoria', { width: 2 }),
        coluna('unidade', 'Unidade'),
        coluna('quantidade', 'Quantidade', { type: 'number' }),
        coluna('valorMedio', 'Valor médio (R$)', { type: 'currency' }),
        coluna('receita', 'Receita (R$)', { type: 'currency' }),
        coluna('participacaoVolume', 'Volume (%)', { type: 'number' }),
        coluna('participacaoFaturamento', 'Faturamento (%)', { type: 'number' }),
      ],
      ordenacaoPadrao: 'receita:desc',
      filtros: [FILTRO_AGRUPAR],
      buscar: async (c, p) => ordenarEPaginar(await this.linhas(c), c.sort, p),
      contar: async (c) => (await this.linhas(c)).length,
      totais: async (c) => {
        const linhas = await this.linhas(c);
        const quantidade = linhas.reduce((soma, l) => soma + l.quantidade, 0);
        const receita = linhas.reduce((soma, l) => soma + l.receita, 0);
        return {
          quantidade: arredondar(quantidade),
          receita: arredondar(receita),
          valorMedio: quantidade === 0 ? 0 : arredondar(receita / quantidade),
          participacaoVolume: linhas.length > 0 ? 100 : 0,
          participacaoFaturamento: linhas.length > 0 ? 100 : 0,
        };
      },
    });
  }
}
