# Contratos de sala do legado: regras de de-para (issue #312)

Regras para o script de migração (issue #178). O código está em
`packages/shared/src/schemas/gestao-profissionais/contrato-sala-legado.ts`, com testes.
O legado tem 24 contratos (`contratos_sala`) e 45 dias (`contratos_sala_dias`); `contratos_sala_horas`
está vazia. As regras foram conferidas contra esses registros (leitura direta do banco do legado).

| Campo do legado | Regra no novo sistema | Função |
|---|---|---|
| `tipo_contrato` | mensal → MENSAL, turno → TURNO, hora → HORA. Valor desconhecido interrompe a carga. | `mapearContratoSalaLegado` |
| `status` | ativo → ATIVO, cancelado → CANCELADO, encerrado → ENCERRADO (13 / 8 / 3). | idem |
| `tipo_receita` | fixo → FIXO, variavel → VARIAVEL. **`permuta` → `permuta = true` e `tipoReceita = FIXO`** (sem mudar o enum). | idem |
| `quantidade_turnos` / `quantidade_horas` | Viram `quantidadeMensal`: turnos nos contratos TURNO, horas nos HORA; MENSAL fica nulo. Nunca coexistem. | idem |
| `profissional_id` / `cliente_id` | Com profissional: locatário PROFISSIONAL. Sem profissional (contratos 26 e 35): locatário CLIENTE, e o `cliente_id` vira `pacienteId` pelo de-para da migração de pacientes. | idem |
| `indice_reajuste` | vazio → NENHUM; igpm → IGPM. | idem |
| `data_encerramento` / `observacao_encerramento` | `encerradoEm` / `motivoEncerramento`. | idem |
| `dia_semana` (1 a 6) | Mantido: 1 = segunda … 6 = sábado, 0 = domingo, igual ao novo sistema. | `mapearDiaSemanaLegado` |
| `hora_inicio` / `hora_fim` (`time`) | Texto "HH:MM". | `mapearHoraLegado` |
| `especialidade`, `permite_indicacao`, `participa_eventos`, `dia_vencimento`, valores e datas | Migram como estão (os dois booleanos têm um só valor no legado). | — |

## Para o script do #178

- Contratos migrados ficam sem SKU (`skuId` nulo), como os anteriores ao catálogo (#169).
- Os 165 títulos de `receber` ligados a 20 contratos não fazem parte desta regra. Os contratos 5 e 35
  têm 13 e 8 títulos; confirmar com o cliente se entram no financeiro, pois no novo sistema
  permuta não gera parcela.

## Pendências com o cliente

- **Contrato 5** (Agência de Marketing, R$ 6.750): a observação diz "CONTRATO DE PERMUTA", mas
  `tipo_receita` é `fixo`. Até a resposta, migra pelo campo (`permuta = false`).
- **PDFs** (`arquivo_contrato` dos contratos 6, 7 e 8): o backup não traz a pasta `arquivos/`. Pedir
  os arquivos ao cliente; se não vierem, registrar o descarte. O script usa `pdfLegado` para importar.

## Confirmações do dev

Confirmadas na issue #312 (recomendações aceitas): permuta como boolean com `tipoReceita` FIXO (sem
novo valor no enum), dia da semana igual ao novo (1 = segunda), cliente como locatário CLIENTE com
paciente migrado, e pedido dos PDFs ao cliente. O script de carga é do #178.
