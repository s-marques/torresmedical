# Estoque do legado: migração do histórico e do saldo (issue #304)

Regras para o script de migração (issue #178). O código está em
`packages/shared/src/schemas/compras-estoque/estoque-legado.ts`, com testes. Os números abaixo foram
conferidos no banco do legado (leitura direta): 219 produtos, `mov_estoque` com 217 entradas e
`estoque` com 67 movimentações manuais (S 45, E 13, A 9).

## Regra do saldo

`Produto.estoqueAtual` = `produtos.estoque_atual` do legado, que é a fonte da verdade. As
movimentações importadas valem como histórico. Quando a soma delas não chega ao `estoque_atual`, o
script grava uma movimentação de **saldo inicial** para a diferença (`calcularSaldoInicialLegado`):

- tipo `AJUSTE`, motivo "Saldo inicial (migração do legado)";
- `saldoAnterior` = soma das movimentações importadas, `saldoPosterior` = `estoque_atual`;
- `quantidade` = diferença em módulo;
- não é criada quando a soma já fecha.

Assim o saldo de todos os produtos fica igual ao do legado. O script deve conferir isso ao final e
reportar qualquer produto diferente.

## De-para de campos

| Origem | Novo | Regra |
|---|---|---|
| `mov_estoque` (217, todas `entrada`) | `MovimentacaoEstoque` `ENTRADA` | `mapearMovEstoqueLegado`: mantém `estoque_anterior`/`estoque_posterior` e o motivo ("Entrada por compra NF…", "Importação XML NF…"). |
| `mov_estoque.origem_id` | `compraId` | De-para de `compras` (`migracao_legado_ids`); as 217 apontam para compras existentes. |
| `mov_estoque.origem` (`compra` 171, `compra_xml` 46) | — | **Não vira campo**: a origem fica só em `compraId` e no motivo (confirmado pelo dev). |
| `estoque.tipo` `E` / `S` / `A` | `ENTRADA` / `SAIDA` / `AJUSTE` | `mapearTipoEstoqueLegado`. |
| `estoque` `A` | `AJUSTE` | Direção pelo texto do motivo, "anterior: X, real: Y" (às vezes seguido de ", dif: N"): `saldoAnterior` = X, `saldoPosterior` = Y, `quantidade` = \|Y − X\|. |
| `estoque.motivo` | `motivo` | `normalizarMotivoLegado`: "uso interno" (39) e "consumo interno" (2), em qualquer caixa, viram "Uso Interno". Sem motivo (17) fica nulo. Outro texto é mantido como está. |
| `estoque.documento`, `custo_unitario` | `documento`, `custoUnitario` | Como estão. |
| `tenant_id`, `origem` (manual, 29), `origem_id` (sempre vazio em `estoque`) | — | Descartados. |
| `usuario_id` | `usuarioId` | De-para de usuários, resolvido pelo script. |
| `created_at` | `createdAt` | `converterTimestampLegado` (hora de São Paulo). |

## Registros que não são importados

`tentarMapearMovimentacaoManualLegada` descarta, com o motivo no relatório, o que só poderia ser
importado adivinhando. O saldo inicial cobre a diferença.

| `estoque.id` | Produto (legado) | Motivo |
|---|---|---|
| 51 | 59 | Saída com quantidade 0 (o novo sistema só aceita quantidade positiva). |
| 50 | 241 | Ajuste (quantidade 2) sem motivo: não há "anterior/real", logo a direção é desconhecida. |

## Produtos divergentes

A issue cita **25** produtos em que `estoque_atual` não bate com a soma das movimentações. Essa
conta soma só entradas e saídas, sem os ajustes. Com a direção dos ajustes lida do motivo, são
**23** os produtos que recebem a movimentação de saldo inicial.

Soma simples, sem ajustes (os 25 da issue), ids legados de `produtos`:
121, 122, 123, 124, 127, 129, 130, 131, 132, 144, 158, 178, 179, 188, 190, 192, 204, 205, 207, 220,
221, 229, 241, 242, 266.

Com os ajustes, 229, 242 e 266 passam a fechar sozinhos e o 191 passa a divergir. Os 23 que recebem
saldo inicial (diferença = `estoque_atual` − soma das movimentações):

| Produto | Diferença | Produto | Diferença | Produto | Diferença |
|---|---|---|---|---|---|
| 121 | +1 | 158 | +1 | 204 | +2 |
| 122 | +3 | 178 | +3 | 205 | +6,315 |
| 123 | +1 | 179 | +7 | 207 | +2 |
| 124 | +1 | 188 | +1 | 220 | −1 |
| 127 | +2 | 190 | +2 | 221 | −2 |
| 129 | +1 | 191 | +2 | 241 | −3 |
| 130 | +1 | 192 | +6 | | |
| 131 | +1 | 132 | +7 | | |
| 144 | +1 | | | | |

Observações:

- Em 15 dos 23 produtos o `estoque_atual` é 0 e as saídas manuais superam as entradas importadas; o saldo inicial devolve o saldo ao valor do legado.
- O produto 204 tem `estoque_atual` **negativo** (−1), o único do legado. A migração mantém o valor; confirmar com o cliente.
- O produto 241 também tem o ajuste descartado (estoque 50), citado acima.

## Pendências com o cliente

- Confirmar que o `estoque_atual` do legado é o saldo correto nos 23 produtos acima (e que os 25 da
  contagem simples não escondem outra divergência). Até a resposta, a migração usa o saldo do legado.
- Confirmar o saldo negativo do produto 204.

## Confirmações do dev

Na issue #304, recomendações aceitas: origem só em `compraId` (sem campo novo), ajuste com direção
pelo texto do motivo (sem adivinhar), saldo inicial como `AJUSTE`, divergências registradas como
pendência com o cliente e motivos normalizados só nos casos óbvios. O script de carga é do #178.
