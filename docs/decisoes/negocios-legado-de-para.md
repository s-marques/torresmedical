# Negócios: de-para do legado (issue #295)

Regras que o script de carga da #178 deve seguir para os 214 negócios do funil "Vendas de locações".
Decisões aprovadas pelo dev na #295 (opção recomendada de cada pergunta). O script não faz parte da #295.

## Origem

Lista única: os códigos de `crm_opcoes.tipo='origem'` (18 valores) viram registros de `origens_cliente`,
criados pela carga quando ainda não existirem (nome legível a partir do código; `codigo` gerado por
`gerarCodigoOrigemCliente`). `negocios.origem` vazio (26) fica com `origem_cliente_id` nulo.
Conferir, na carga, que nenhum dos 188 negócios com origem fique sem destino.

Conferido no legado (somente leitura, 2026-12-01): os 18 códigos de `crm_opcoes` são `campanha_de_trafego_31082026`,
`campanha_trafego_280726`, `cliniprev`, `estrutura_incompativel`, `evento`, `evento_de_tenis_louvada_open`,
`evento_nutricionistas_25082026`, `facebook`, `financas_para_medicos_03102026`, `google`, `indicacao`,
`instagram`, `outro`, `presencial`, `site`, `telefone`, `wellness_spa_26092026`, `whatsapp`; o campo `label` de
cada um é o nome em `origens_cliente`. Só 9 estão em uso nos 214 negócios (52, 35, 34, 25, 18, 10, 10, 3 e 1);
26 negócios têm origem vazia. Os outros 9 códigos entram na lista mesmo sem negócio, para a clínica continuar
com as mesmas opções.

## Indicado por

`negocios.indicado_por` (texto) → `Negocio.indicadoPor` (texto livre, até 200 caracteres), copiado como está
(aparado; vazio vira nulo).

## Motivo da perda

`negocios.motivo_perda` é o código de `crm_opcoes.tipo='motivo_perda'` (15 opções) → `MotivoPerda` pelo `codigo`.
Dos 66 perdidos, 7 não têm motivo da lista: 3 com o texto "Não informado" e 4 com motivo vazio. Todos ficam
com `motivoPerdaId` nulo; a tela mostra "-". Os outros 59 usam códigos que existem nos 15 de
`crm_opcoes.tipo='motivo_perda'` (conferido); o `label` de cada um é o nome em `motivos_perda`. Código fora da
lista segue a mesma regra (nulo) e vai para o relatório de reconciliação.

## Datas

| Legado | Novo |
|---|---|
| `data_primeiro_contato` | `marcoPrimeiroContatoEm` |
| `data_visita` | `marcoVisitaEm` |
| `data_proposta` | `marcoPropostaEm` |
| `data_contrato` | `marcoContratoEm` |
| `data_fechamento` (vazio nos 214) | `fechadoEm` só para ganho e perdido (aberto fica nulo). **Ganho** (22): `data_contrato`, que a trigger sempre preenche. **Perdido** (66): `updated_at` (todos têm), mesmo nos 2 que têm `data_contrato` (restos de um ganho reaberto) |

## Funil inativo

`pipelines.ativo=false` não tem equivalente no novo (`Pipeline` não tem flag). O funil migra **visível**, para os
126 negócios abertos continuarem no quadro.

## Paridade com a trigger `trg_negocios_datas_funil`

- Criar um negócio grava `marcoPrimeiroContatoEm` (além do marco do estágio inicial, se houver).
- Virar ganho (botão "Ganho" do Pipeline ou edição na tela Negócios) grava `marcoContratoEm` se estiver vazio.
