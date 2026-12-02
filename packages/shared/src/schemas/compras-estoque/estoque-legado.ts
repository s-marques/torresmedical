import {
  MOTIVOS_ENTRADA,
  MOTIVOS_SAIDA,
  ROTULO_MOTIVO_ENTRADA,
  ROTULO_MOTIVO_SAIDA,
} from './estoque';
import type { TipoMovimentacao } from './estoque';

/**
 * Regras de de-para do histórico de estoque do sistema legado (issue #304).
 * Funções puras, sem acesso a banco: o script de migração (issue #178) as usa e resolve os ids
 * (produto, compra) pelo de-para `migracao_legado_ids`.
 *
 * Fonte da verdade do saldo: `produtos.estoque_atual` do legado. As movimentações importadas
 * mais, quando faltar, uma movimentação de saldo inicial fecham o saldo do produto.
 */

export const MOTIVO_SALDO_INICIAL_LEGADO = 'Saldo inicial (migração do legado)';

/** Colunas do legado sem correspondente no novo sistema. `origem` fica só em `compraId`. */
export const ESTOQUE_LEGADO_CAMPOS_DESCARTADOS = ['tenant_id', 'origem', 'origem_id'] as const;

const TIPO: Readonly<Record<string, TipoMovimentacao>> = {
  E: 'ENTRADA',
  S: 'SAIDA',
  A: 'AJUSTE',
};

/** Sinônimos do legado (já sem acento e em minúsculas) → rótulo padrão do novo sistema. */
const SINONIMOS_SAIDA: Readonly<Record<string, string>> = {
  'consumo interno': ROTULO_MOTIVO_SAIDA.USO_INTERNO,
};

/** Linha da tabela `estoque` (movimentações manuais) do legado. */
export interface EstoqueLegadoLinha {
  tipo: string;
  quantidade: number | string;
  motivo: string | null;
  documento: string | null;
  custo_unitario: number | string | null;
}

export interface MovimentacaoLegadaMapeada {
  tipo: TipoMovimentacao;
  quantidade: number;
  saldoAnterior: number | null;
  saldoPosterior: number | null;
  motivo: string | null;
  documento: string | null;
  custoUnitario: number | null;
}

/** Soma em milésimos, para não acumular erro de ponto flutuante (a coluna é decimal(12,3)). */
const emMilesimos = (valor: number): number => Math.round(valor * 1000);
const deMilesimos = (valor: number): number => valor / 1000;

function paraNumero(valor: number | string, campo: string): number {
  const n = typeof valor === 'number' ? valor : Number(String(valor).trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error(`Valor numérico inválido em ${campo}: "${valor}"`);
  return n;
}

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function mapearTipoEstoqueLegado(tipo: string): TipoMovimentacao {
  const mapeado = TIPO[tipo.trim().toUpperCase()];
  if (mapeado === undefined) throw new Error(`Tipo de movimentação sem de-para: "${tipo}"`);
  return mapeado;
}

/**
 * Lê "anterior: 2.0, real: 1.0" do motivo de um ajuste. Devolve `null` se o texto não seguir
 * o padrão (a carga deve recusar o registro e avisar, nunca adivinhar a direção).
 */
export function extrairAjusteLegado(
  motivo: string | null,
): { anterior: number; real: number } | null {
  const m = /anterior:\s*(-?\d+(?:[.,]\d+)?)\s*[,;]\s*real:\s*(-?\d+(?:[.,]\d+)?)/i.exec(
    motivo ?? '',
  );
  if (!m) return null;
  return { anterior: paraNumero(m[1] ?? '', 'anterior'), real: paraNumero(m[2] ?? '', 'real') };
}

/**
 * Normaliza o motivo livre do legado: "uso interno" em qualquer caixa vira "Uso Interno" e
 * "consumo interno" também. O que não casar com um rótulo padrão do tipo fica como texto livre
 * (sem espaços sobrando). Vazio vira `null`.
 */
export function normalizarMotivoLegado(
  motivo: string | null,
  tipo: TipoMovimentacao,
): string | null {
  const texto = (motivo ?? '').replace(/\s+/g, ' ').trim();
  if (texto === '') return null;
  const chave = semAcento(texto);
  if (tipo === 'SAIDA') {
    const sinonimo = SINONIMOS_SAIDA[chave];
    if (sinonimo) return sinonimo;
    const rotulo = MOTIVOS_SAIDA.map((k) => ROTULO_MOTIVO_SAIDA[k]).find(
      (r) => semAcento(r) === chave,
    );
    return rotulo ?? texto;
  }
  if (tipo === 'ENTRADA') {
    const rotulo = MOTIVOS_ENTRADA.map((k) => ROTULO_MOTIVO_ENTRADA[k]).find(
      (r) => semAcento(r) === chave,
    );
    return rotulo ?? texto;
  }
  return texto;
}

/**
 * Movimentação manual (`estoque`) → `MovimentacaoEstoque`. No ajuste (`A`) a direção vem dos
 * valores do texto do motivo; sem eles o registro é recusado (erro).
 */
export function mapearMovimentacaoManualLegada(
  linha: EstoqueLegadoLinha,
): MovimentacaoLegadaMapeada {
  const tipo = mapearTipoEstoqueLegado(linha.tipo);
  const custo =
    linha.custo_unitario === null || linha.custo_unitario === ''
      ? null
      : paraNumero(linha.custo_unitario, 'custo_unitario');
  const documento = linha.documento?.trim() || null;

  if (tipo === 'AJUSTE') {
    const valores = extrairAjusteLegado(linha.motivo);
    if (!valores) {
      throw new Error('Ajuste sem "anterior: X, real: Y" no motivo: direção não determinada');
    }
    return {
      tipo,
      quantidade: deMilesimos(Math.abs(emMilesimos(valores.real) - emMilesimos(valores.anterior))),
      saldoAnterior: valores.anterior,
      saldoPosterior: valores.real,
      motivo: normalizarMotivoLegado(linha.motivo, tipo),
      documento,
      custoUnitario: custo,
    };
  }

  const quantidade = paraNumero(linha.quantidade, 'quantidade');
  if (quantidade <= 0) throw new Error(`Quantidade deve ser positiva: ${quantidade}`);
  return {
    tipo,
    quantidade,
    saldoAnterior: null,
    saldoPosterior: null,
    motivo: normalizarMotivoLegado(linha.motivo, tipo),
    documento,
    custoUnitario: custo,
  };
}

type MovimentacaoParaSaldo = Pick<
  MovimentacaoLegadaMapeada,
  'tipo' | 'quantidade' | 'saldoAnterior' | 'saldoPosterior'
>;

/** Efeito da movimentação no saldo, em milésimos (ajuste: posterior − anterior). */
function efeitoEmMilesimos(m: MovimentacaoParaSaldo): number {
  if (m.tipo === 'ENTRADA') return emMilesimos(m.quantidade);
  if (m.tipo === 'SAIDA') return -emMilesimos(m.quantidade);
  if (m.saldoAnterior === null || m.saldoPosterior === null) {
    throw new Error('Ajuste sem saldo anterior/posterior');
  }
  return emMilesimos(m.saldoPosterior) - emMilesimos(m.saldoAnterior);
}

/** Soma o efeito das movimentações importadas de um produto. */
export function somarMovimentacoesLegado(movimentacoes: readonly MovimentacaoParaSaldo[]): number {
  return deMilesimos(movimentacoes.reduce((total, m) => total + efeitoEmMilesimos(m), 0));
}

/**
 * Movimentação de saldo inicial: fecha a diferença entre `produtos.estoque_atual` do legado
 * (fonte da verdade) e a soma das movimentações importadas. É um `AJUSTE` com saldo anterior =
 * soma importada e posterior = `estoque_atual`, ou seja, `Produto.estoqueAtual` termina igual ao
 * legado. Devolve `null` quando a soma já fecha (produto não divergente).
 */
export function calcularSaldoInicialLegado(
  estoqueAtualLegado: number | string,
  movimentacoes: readonly MovimentacaoParaSaldo[],
): MovimentacaoLegadaMapeada | null {
  const atual = emMilesimos(paraNumero(estoqueAtualLegado, 'estoque_atual'));
  const somado = movimentacoes.reduce((total, m) => total + efeitoEmMilesimos(m), 0);
  if (atual === somado) return null;
  return {
    tipo: 'AJUSTE',
    quantidade: deMilesimos(Math.abs(atual - somado)),
    saldoAnterior: deMilesimos(somado),
    saldoPosterior: deMilesimos(atual),
    motivo: MOTIVO_SALDO_INICIAL_LEGADO,
    documento: null,
    custoUnitario: null,
  };
}

/** Linha da tabela `mov_estoque` (entradas de compra e importação XML) do legado. */
export interface MovEstoqueLegadoLinha {
  tipo: string;
  quantidade: number | string;
  estoque_anterior: number | string | null;
  estoque_posterior: number | string | null;
  motivo: string | null;
}

/**
 * Entrada de compra (`mov_estoque`) → `MovimentacaoEstoque`. Mantém o saldo anterior/posterior e
 * o motivo do legado ("Entrada por compra NF…", "Importação XML NF…"). O vínculo com a compra
 * (`compraId`) vem de `origem_id` pelo de-para de `compras`, resolvido pelo script de carga.
 */
export function mapearMovEstoqueLegado(linha: MovEstoqueLegadoLinha): MovimentacaoLegadaMapeada {
  const tipo = mapearTipoEstoqueLegado(linha.tipo === 'entrada' ? 'E' : linha.tipo);
  if (tipo !== 'ENTRADA') throw new Error(`mov_estoque só tem entradas: "${linha.tipo}"`);
  const quantidade = paraNumero(linha.quantidade, 'quantidade');
  if (quantidade <= 0) throw new Error(`Quantidade deve ser positiva: ${quantidade}`);
  const converter = (v: number | string | null, campo: string) =>
    v === null || v === '' ? null : paraNumero(v, campo);
  return {
    tipo,
    quantidade,
    saldoAnterior: converter(linha.estoque_anterior, 'estoque_anterior'),
    saldoPosterior: converter(linha.estoque_posterior, 'estoque_posterior'),
    motivo: normalizarMotivoLegado(linha.motivo, tipo),
    documento: null,
    custoUnitario: null,
  };
}

export type ResultadoMapeamentoLegado =
  | { importada: true; movimentacao: MovimentacaoLegadaMapeada }
  | { importada: false; motivoDescarte: string };

/**
 * Versão da carga: em vez de interromper, descarta o registro que não pode ser importado sem
 * adivinhar (quantidade zero ou ajuste sem "anterior/real"), com o motivo para o relatório. O
 * saldo inicial (`calcularSaldoInicialLegado`) absorve a diferença, então o saldo final continua
 * igual ao `estoque_atual` do legado.
 */
export function tentarMapearMovimentacaoManualLegada(
  linha: EstoqueLegadoLinha,
): ResultadoMapeamentoLegado {
  try {
    return { importada: true, movimentacao: mapearMovimentacaoManualLegada(linha) };
  } catch (erro) {
    return { importada: false, motivoDescarte: (erro as Error).message };
  }
}
