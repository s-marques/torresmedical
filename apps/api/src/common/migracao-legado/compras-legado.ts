import {
  calcularSaldoInicialLegado,
  mapearMovEstoqueLegado,
  tentarMapearMovimentacaoManualLegada,
  type MovimentacaoLegadaMapeada,
} from '@torres/shared';
import { textoLegado } from './cadastros-legado';
import { datasOriginais, decimalLegado } from './catalogos-legado';
import { dataTituloLegado } from './financeiro-legado';

/**
 * De-paras puros do domínio `compras-estoque` da migração (#178): compras e itens (#303) e o
 * histórico e o saldo de estoque (#304, `docs/decisoes/estoque-legado-de-para.md`). A carga
 * (`carga-compras-estoque.ts`) resolve as FKs.
 */

type Texto = string | null | undefined;

export interface CompraLegadoLinha {
  id: number;
  fornecedor_id: number | null;
  numero_nf: Texto;
  serie_nf: Texto;
  chave_nf: Texto;
  valor_frete: Texto;
  valor_desconto: Texto;
  valor_total: Texto;
  data_emissao: string | null;
  data_entrada: string;
  status: Texto;
  observacoes: Texto;
  forma_pagamento: Texto;
  arquivo_nf_url: Texto;
  created_at: Texto;
  updated_at: Texto;
}

const STATUS_COMPRA: Readonly<Record<string, string>> = {
  pendente: 'PENDENTE',
  recebida: 'RECEBIDA',
  cancelada: 'CANCELADA',
};

export interface CompraMontada {
  dados: Record<string, unknown>;
  avisos: string[];
  /** Texto da forma de pagamento, casado pela carga com as formas de pagar (#303). */
  formaPagamento: string | null;
}

/**
 * Compra (#303), sem fornecedor e forma de pagamento (a carga resolve). `valor_produtos` não
 * migra (o novo calcula pelos itens). A data com ano de dois dígitos (`0026`) vira 20xx, com
 * aviso; o arquivo da NF (fora do backup) fica como caminho nas observações, com aviso: mesmas
 * decisões do dev na #178 para o contas a pagar. `null` com status desconhecido.
 */
export function montarCompraLegado(linha: CompraLegadoLinha): CompraMontada | null {
  const status = STATUS_COMPRA[(linha.status ?? '').trim().toLowerCase()];
  if (!status) return null;
  const avisos: string[] = [];
  const arquivo = textoLegado(linha.arquivo_nf_url);
  if (arquivo) avisos.push('ARQUIVO_DA_NF_NAO_MIGRADO');
  const observacoes = [
    linha.observacoes?.trim() || null,
    arquivo ? `Arquivo da NF no sistema anterior: ${arquivo}` : null,
  ].filter(Boolean);
  return {
    avisos,
    formaPagamento: textoLegado(linha.forma_pagamento),
    dados: {
      numeroNf: textoLegado(linha.numero_nf),
      serieNf: textoLegado(linha.serie_nf),
      chaveNf: textoLegado(linha.chave_nf),
      dataEmissao: linha.data_emissao
        ? dataTituloLegado(linha.data_emissao, avisos, 'EMISSAO')
        : null,
      dataEntrada: dataTituloLegado(linha.data_entrada, avisos, 'ENTRADA'),
      frete: decimalLegado(linha.valor_frete) ?? 0,
      desconto: decimalLegado(linha.valor_desconto) ?? 0,
      valorTotal: decimalLegado(linha.valor_total) ?? 0,
      status,
      observacoes: observacoes.length > 0 ? observacoes.join('\n\n') : null,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

/** Acrescenta às observações a forma de pagamento do legado que não tem forma de pagar no novo. */
export function observacoesComForma(observacoes: unknown, forma: string): string {
  const linha = `Forma de pagamento no sistema anterior: ${forma}`;
  return typeof observacoes === 'string' && observacoes ? `${observacoes}\n\n${linha}` : linha;
}

export interface MovEstoqueLegadoCompleta {
  id: number;
  produto_id: number;
  tipo: string;
  quantidade: string;
  estoque_anterior: string | null;
  estoque_posterior: string | null;
  origem_id: number | null;
  motivo: string | null;
  usuario_id: number | null;
  created_at: string;
}

export interface EstoqueLegadoCompleta {
  id: number;
  produto_id: number;
  tipo: string;
  quantidade: string;
  custo_unitario: string | null;
  motivo: string | null;
  documento: string | null;
  usuario_id: number | null;
  created_at: string;
}

/** Código de recusa da movimentação manual descartada (`tentarMapearMovimentacaoManualLegada`). */
export function codigoDescarteEstoque(motivoDescarte: string): string {
  if (/positiva/i.test(motivoDescarte)) return 'QUANTIDADE_ZERO';
  if (/ajuste/i.test(motivoDescarte)) return 'AJUSTE_SEM_DIRECAO';
  return 'MOVIMENTACAO_INVALIDA';
}

export type MovimentacaoMontada =
  | { importada: true; movimentacao: MovimentacaoLegadaMapeada }
  | { importada: false; codigo: string };

export function montarMovimentacaoManual(linha: EstoqueLegadoCompleta): MovimentacaoMontada {
  const resultado = tentarMapearMovimentacaoManualLegada(linha);
  return resultado.importada
    ? resultado
    : { importada: false, codigo: codigoDescarteEstoque(resultado.motivoDescarte) };
}

export function montarEntradaDeCompra(linha: MovEstoqueLegadoCompleta): MovimentacaoLegadaMapeada {
  return mapearMovEstoqueLegado(linha);
}

/**
 * Movimentações de saldo inicial (#304), por produto do legado: uma para cada produto em que a
 * soma das movimentações importadas não chega ao `estoque_atual`. Usada pela carga e pela
 * contagem do legado (reconciliação).
 */
export function saldosIniciais(
  produtos: readonly { id: number; estoque_atual: string | null }[],
  entradas: readonly MovEstoqueLegadoCompleta[],
  manuais: readonly EstoqueLegadoCompleta[],
): Map<number, MovimentacaoLegadaMapeada> {
  const porProduto = new Map<number, MovimentacaoLegadaMapeada[]>();
  const somar = (produtoId: number, movimentacao: MovimentacaoLegadaMapeada) =>
    porProduto.set(produtoId, [...(porProduto.get(produtoId) ?? []), movimentacao]);
  for (const entrada of entradas) somar(entrada.produto_id, montarEntradaDeCompra(entrada));
  for (const manual of manuais) {
    const montada = montarMovimentacaoManual(manual);
    if (montada.importada) somar(manual.produto_id, montada.movimentacao);
  }
  const saldos = new Map<number, MovimentacaoLegadaMapeada>();
  for (const produto of produtos) {
    const saldo = calcularSaldoInicialLegado(
      produto.estoque_atual ?? 0,
      porProduto.get(produto.id) ?? [],
    );
    if (saldo) saldos.set(produto.id, saldo);
  }
  return saldos;
}
