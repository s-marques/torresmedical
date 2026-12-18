/** `AAAA-MM` → `MM/AAAA`; vazio vira `null` (o item do detalhe mostra "-"). */
export function formatarCompetencia(competencia: string | null): string | null {
  if (!competencia) return null;
  const [ano, mes] = competencia.split('-');
  return `${mes}/${ano}`;
}

/** Centavos inteiros: evita que 0,1 + 0,2 vire uma "diferença" de 0,0000000000000001. */
export const centavos = (valor: number | null | undefined) => Math.round((valor ?? 0) * 100);

/** Valor a pagar em pagamento integral: saldo mais juros, menos desconto (em reais, 2 casas). */
export function valorIntegralDaBaixa(
  saldo: number,
  juros: number | null | undefined,
  desconto: number | null | undefined,
): number {
  return (centavos(saldo) + centavos(juros) - centavos(desconto)) / 100;
}

/**
 * Diferença (em centavos) entre o que a baixa abate (pago − juros + desconto) e o saldo do
 * título. Pagar menos de propósito, com "Pagamento parcial" marcado, não é divergência. Mesma
 * regra da API.
 */
export function divergenciaEmCentavos(
  saldo: number,
  valorPago: number | null | undefined,
  parcial: boolean,
  juros?: number | null,
  desconto?: number | null,
): number {
  const diferenca = centavos(valorPago) - centavos(juros) + centavos(desconto) - centavos(saldo);
  return parcial && diferenca < 0 ? 0 : diferenca;
}
