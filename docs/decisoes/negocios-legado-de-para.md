# Negócios: de-para do legado (issue #295)

Regras que o script de carga da #178 deve seguir para os 214 negócios do funil "Vendas de locações".
Decisões aprovadas pelo dev na #295 (opção recomendada de cada pergunta). O script não faz parte da #295.

## Origem

Lista única: os códigos de `crm_opcoes.tipo='origem'` (18 valores) viram registros de `origens_cliente`,
criados pela carga quando ainda não existirem (nome legível a partir do código; `codigo` gerado por
`gerarCodigoOrigemCliente`). `negocios.origem` vazio (26) fica com `origem_cliente_id` nulo.
Conferir, na carga, que nenhum dos 188 negócios com origem fique sem destino.

Códigos vistos na issue: `campanha_trafego_280726`, `indicacao`, `whatsapp`,
`campanha_de_trafego_31082026`, `instagram`, `presencial`, `cliniprev`, `evento_nutricionistas_…`,
`evento_de_tenis_…` (os demais, como `telefone` e `estrutura_incompativel`, saem da própria tabela).

## Indicado por

`negocios.indicado_por` (texto) → `Negocio.indicadoPor` (texto livre, até 200 caracteres), copiado como está
(aparado; vazio vira nulo).

## Motivo da perda

`negocios.motivo_perda` é o código de `crm_opcoes.tipo='motivo_perda'` (15 opções) → `MotivoPerda` pelo `codigo`.
O texto "Não informado" (3 negócios) fica com `motivoPerdaId` nulo; a tela mostra "-".

## Datas

| Legado | Novo |
|---|---|
| `data_primeiro_contato` | `marcoPrimeiroContatoEm` |
| `data_visita` | `marcoVisitaEm` |
| `data_proposta` | `marcoPropostaEm` |
| `data_contrato` | `marcoContratoEm` |
| `data_fechamento` (vazio nos 214) | `fechadoEm`: `data_contrato` quando houver; senão `updated_at`. Só para status ganho e perdido; aberto fica nulo |

## Funil inativo

`pipelines.ativo=false` não tem equivalente no novo (`Pipeline` não tem flag). O funil migra **visível**, para os
126 negócios abertos continuarem no quadro.

## Paridade com a trigger `trg_negocios_datas_funil`

- Criar um negócio grava `marcoPrimeiroContatoEm` (além do marco do estágio inicial, se houver).
- Virar ganho (botão "Ganho" do Pipeline ou edição na tela Negócios) grava `marcoContratoEm` se estiver vazio.
