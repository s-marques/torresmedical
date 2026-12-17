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
 * Converte uma linha de `formas_pgto`. A inativa migra inativa, inclusive as que não são do
 * sistema ("teste" e o "Voucher" de convênio): o dev pediu em 04/12/2026 que tudo que o novo aceita
 * seja migrado (antes, a #309 descartava as duas).
 */
export function mapearFormaPagamentoLegado(linha: FormaPagamentoLegado): FormaPagamentoMigrada {
  const sistema = linha.sistema === true;
  const ativo = linha.ativo !== false;

  const pagar = linha.tipo === 'pagar';
  const tipoLegado = pagar ? tipoDaSaida(linha.nome) : TIPO_RECEBER[linha.tipo];
  if (!tipoLegado) {
    throw new Error(`Tipo de forma de pagamento do legado desconhecido: ${linha.tipo}`);
  }
  // O "Voucher" de recebimento (dinheiro) é a permuta com a profissional: não entra no caixa (#388).
  const voucher =
    !pagar && tipoLegado === 'dinheiro' && linha.nome.trim().toLowerCase() === 'voucher';
  const tipo: FormaPagamentoTipo = voucher ? 'voucher' : tipoLegado;

  return {
    dados: {
      nome: linha.nome.trim(),
      finalidade: pagar ? 'pagar' : 'receber',
      tipo,
      prazoRecebimentoDias: linha.prazo_recebimento ?? 0,
      maxParcelas: linha.max_parcelas ?? 1,
      taxaPercentual: Number(linha.taxa_percentual ?? 0),
      movimentaContaBancaria: voucher ? false : (linha.movimenta_banco ?? true),
    },
    sistema: sistema || voucher,
    ativo,
  };
}
