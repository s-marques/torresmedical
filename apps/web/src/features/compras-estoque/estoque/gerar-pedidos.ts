import type { PedidoCompraFormulario, SugestaoCompra } from '@torres/shared';

/** Um pedido a gerar: os produtos selecionados cujo fornecedor é o mesmo. */
export interface PedidoSugerido {
  fornecedorId: string;
  /** Ids dos produtos do pedido, para tirá-los da seleção quando o pedido for criado. */
  produtoIds: string[];
  valoresIniciais: PedidoCompraFormulario;
}

export interface PedidosSugeridos {
  pedidos: PedidoSugerido[];
  /** Produtos sem fornecedor (sem compra recebida): não entram em nenhum pedido. */
  semFornecedor: SugestaoCompra[];
}

/** Hoje no fuso do navegador (AAAA-MM-DD), como o modal "Novo Pedido de Compra" abre. */
export function hojeLocal(agora = new Date()): string {
  const local = new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/**
 * Agrupa as linhas escolhidas da aba Sugestão em um pedido por fornecedor (issue #203). Cada
 * item nasce com a quantidade sugerida e o custo unitário da sugestão (sem custo, 0); o usuário
 * revisa tudo no modal "Novo Pedido de Compra" antes de salvar. A ordem segue a da seleção.
 */
export function agruparPorFornecedor(
  linhas: readonly SugestaoCompra[],
  hoje = hojeLocal(),
): PedidosSugeridos {
  const porFornecedor = new Map<string, PedidoSugerido>();
  const semFornecedor: SugestaoCompra[] = [];
  for (const linha of linhas) {
    if (!linha.fornecedorId) {
      semFornecedor.push(linha);
      continue;
    }
    let pedido = porFornecedor.get(linha.fornecedorId);
    if (!pedido) {
      pedido = {
        fornecedorId: linha.fornecedorId,
        produtoIds: [],
        valoresIniciais: {
          fornecedorId: linha.fornecedorId,
          numeroNf: '',
          dataPedido: hoje,
          dataPrevisao: '',
          valorTotal: null,
          observacoes: '',
          itens: [],
        },
      };
      porFornecedor.set(linha.fornecedorId, pedido);
    }
    pedido.produtoIds.push(linha.id);
    pedido.valoresIniciais.itens?.push({
      produtoId: linha.id,
      quantidade: linha.qtdSugerida,
      valorUnitario: Number(linha.custoUnitario ?? 0),
    });
  }
  return { pedidos: [...porFornecedor.values()], semFornecedor };
}
