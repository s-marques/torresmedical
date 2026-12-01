import type { CreateFormaPagamentoInput, FormaPagamentoTipo } from './forma-pagamento';

/**
 * Forma de pagamento do legado (DrIntelli, tabela `formas_pgto`) e o seu equivalente no novo
 * (issue #309). Fonte do mapeamento usado pela migração de dados (#178) e do documento
 * `docs/requisitos-cliente/mapeamento-formas-pagamento-legado.md`.
 */
export interface FormaPagamentoLegado {
  nome: string;
  tipo: string;
  taxa_percentual: number | null;
  prazo_recebimento: number | null;
  ativo: boolean | null;
  max_parcelas: number | null;
  movimenta_banco: boolean | null;
  sistema: boolean | null;
}

const TIPO_RECEBER: Readonly<Record<string, FormaPagamentoTipo>> = {
  dinheiro: 'dinheiro',
  pix: 'pix',
  debito: 'cartao_debito',
  credito: 'cartao_credito',
  convenio: 'convenio',
  boleto: 'boleto',
  permuta: 'permuta',
  cortesia: 'cortesia',
};

/** Forma de saída (`tipo = 'pagar'`): o tipo vem do nome; Fatura, Voucher e Débito em conta viram Pagamento. */
function tipoDaSaida(nome: string): FormaPagamentoTipo {
  const chave = nome.trim().toLowerCase();
  if (chave === 'pix') return 'pix';
  if (chave === 'boleto') return 'boleto';
  return 'pagamento';
}

export interface FormaPagamentoMigrada {
  dados: CreateFormaPagamentoInput;
  /** Forma protegida do novo (Permuta e Cortesia). */
  sistema: boolean;
  ativo: boolean;
}

/**
 * Converte uma linha de `formas_pgto`. Devolve `null` para a que não migra: as inativas que não
 * são do sistema (ex.: "teste" e o "Voucher" inativo de convênio), decisão do dev na #309.
 * A Cortesia do legado é inativa e de sistema, por isso migra inativa.
 */
export function mapearFormaPagamentoLegado(
  linha: FormaPagamentoLegado,
): FormaPagamentoMigrada | null {
  const sistema = linha.sistema === true;
  const ativo = linha.ativo !== false;
  if (!ativo && !sistema) return null;

  const pagar = linha.tipo === 'pagar';
  const tipo = pagar ? tipoDaSaida(linha.nome) : TIPO_RECEBER[linha.tipo];
  if (!tipo) throw new Error(`Tipo de forma de pagamento do legado desconhecido: ${linha.tipo}`);

  return {
    dados: {
      nome: linha.nome.trim(),
      finalidade: pagar ? 'pagar' : 'receber',
      tipo,
      prazoRecebimentoDias: linha.prazo_recebimento ?? 0,
      maxParcelas: linha.max_parcelas ?? 1,
      taxaPercentual: Number(linha.taxa_percentual ?? 0),
      movimentaContaBancaria: linha.movimenta_banco ?? true,
    },
    sistema,
    ativo,
  };
}
