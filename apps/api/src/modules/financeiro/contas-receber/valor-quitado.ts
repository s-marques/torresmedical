import type { Prisma } from '../../../generated/prisma/client';

interface BaixaComAjustes {
  valorRecebido: Prisma.Decimal;
  juros: Prisma.Decimal;
  desconto: Prisma.Decimal;
}

/**
 * Quanto a baixa abate do título: o dinheiro recebido, sem os juros cobrados a mais e somando o
 * desconto concedido (R$ 970 com R$ 30 de desconto quitam R$ 1.000).
 */
export function valorQuitado(baixa: BaixaComAjustes): Prisma.Decimal {
  return baixa.valorRecebido.sub(baixa.juros).add(baixa.desconto);
}
