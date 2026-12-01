# Mapeamento das formas de pagamento do legado (issue #309)

> Origem: banco do DrIntelli (backup de 30/11/2026, tabela `formas_pgto`, 18 linhas, tenant 8).
> Fonte no código: `packages/shared/src/schemas/financeiro/forma-pagamento-legado.ts`
> (`mapearFormaPagamentoLegado`). A migração dos dados é a #178.

## Decisões (confirmadas pelo dev na #309)

- **Migram 16 das 18 formas.** Não migram as inativas que não são do sistema: `teste` (id 28) e
  `Voucher` de convênio (id 19). Nenhuma das duas é usada: `vendas` e `conciliacao_cartao` estão vazias
  e só os ids 13 e 15 aparecem em `agendamentos`. `CORTESIA` (id 23) é inativa, mas é do sistema e migra inativa.
- **Taxa:** `taxa_percentual` vira `taxaPercentual` (débito 1,5%; crédito 3,5%). Só é guardada; o cálculo
  do valor líquido de cartão fica para a conciliação (#46).
- **Sistema:** `sistema=true` (PERMUTA e CORTESIA) vira `sistema=true`: não exclui nem muda nome, tipo,
  finalidade e "movimenta conta bancária"; só ativa/desativa e ajusta prazo, parcelas e taxa.
- **Duplicidade de nomes:** com as inativas fora, `PIX`, `Boleto` e `Voucher` ficam únicos por
  (nome, finalidade), então nenhum nome é alterado.
- **`agendamentos.convenio_id`:** os 67 agendamentos com valor (62 → `Convênio`, 5 → `Permuta (agenda)`)
  migram para `convenio = true`, sem `formaPagamentoId` (que no novo é a forma do recebimento). Os 1.306
  sem convênio ficam `convenio = false`. A distinção Convênio x Permuta (agenda) se perde.

## Tipo do legado → tipo do novo

| `formas_pgto.tipo` | Finalidade | Tipo no novo |
|---|---|---|
| dinheiro | Receber | Dinheiro |
| pix | Receber | Pix |
| debito | Receber | Cartão de Débito |
| credito | Receber | Cartão de Crédito |
| convenio | Receber | Convênio |
| boleto | Receber | Boleto |
| permuta | Receber | Permuta (sistema) |
| cortesia | Receber | Cortesia (sistema) |
| pagar | **Pagar** | pelo nome: `PIX` → Pix, `Boleto` → Boleto; `Fatura`, `Voucher`, `Débito em conta` → Pagamento |

## As 18 linhas

| id | Nome | Tipo legado | Taxa | Prazo | Parcelas | Migra | Resultado |
|---|---|---|---|---|---|---|---|
| 8 | Dinheiro | dinheiro | 0 | 0 | 1 | sim | Receber / Dinheiro |
| 9 | PIX | pix | 0 | 0 | 1 | sim | Receber / Pix |
| 10 | Cartão de Débito | debito | 1,5 | 1 | 1 | sim | Receber / Cartão de Débito |
| 11 | Cartão de Crédito | credito | 3,5 | 30 | 12 | sim | Receber / Cartão de Crédito |
| 12 | Transferência Bancária | dinheiro | 0 | 0 | 1 | sim | Receber / Dinheiro |
| 13 | Convênio | convenio | 0 | 30 | 1 | sim | Receber / Convênio |
| 14 | Boleto | boleto | 0 | 3 | 1 | sim | Receber / Boleto |
| 15 | Permuta (agenda) | convenio | 0 | 0 | 1 | sim | Receber / Convênio |
| 17 | PIX | pagar | 0 | 0 | 1 | sim | Pagar / Pix |
| 18 | Voucher | dinheiro | 0 | 0 | 1 | sim | Receber / Dinheiro |
| 19 | Voucher | convenio (inativo) | 0 | 0 | 1 | **não** | descartada |
| 21 | PERMUTA | permuta (sistema) | 0 | 0 | 1 | sim | Receber / Permuta, sistema, não movimenta banco |
| 23 | CORTESIA | cortesia (sistema, inativa) | 0 | 0 | 1 | sim | Receber / Cortesia, sistema, inativa |
| 24 | Boleto | pagar | 0 | 0 | 1 | sim | Pagar / Boleto |
| 25 | Fatura | pagar | 0 | 0 | 1 | sim | Pagar / Pagamento |
| 27 | Voucher | pagar | 0 | 0 | 1 | sim | Pagar / Pagamento |
| 28 | teste | dinheiro (inativo) | 0 | 0 | 1 | **não** | descartada |
| 29 | Débito em conta | pagar | 0 | 0 | 1 | sim | Pagar / Pagamento |

`receber.forma_pagamento` e `pagar.forma_pagamento` (PIX, Boleto, PERMUTA, Fatura, Débito em conta, Voucher)
são texto livre no legado, sem FK para `formas_pgto`: o vínculo com a forma do novo é feito pelo nome na
migração das contas (#178).
