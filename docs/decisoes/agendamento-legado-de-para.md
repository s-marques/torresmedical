# De-para do agendamento do legado

Issue #287. Mapa que a migração (#178) usa para carregar os 1373 agendamentos de `agendamentos` do
legado. A carga em si é da #178; aqui ficam só as decisões e as constantes que o código já expõe
(`packages/shared/src/schemas/comercial-atendimento/agendamento.ts`).

## Status (`agendamentos.status`)

Constante `AGENDAMENTO_STATUS_LEGADO`. Decisão do dev: `realizado` vira `ATENDIDO`, sem valor novo.

| Legado | Novo | Linhas |
|---|---|---|
| `atendido` | `ATENDIDO` | 539 |
| `cancelado` | `CANCELADO` | 288 |
| `aguardando` | `AGUARDANDO` | 176 |
| `agendado` | `AGENDADO` | 96 |
| `confirmado` | `CONFIRMADO` | 94 |
| `reagendar` | `REAGENDAR` | 88 |
| `faltou` | `FALTOU` | 53 |
| `realizado` | `ATENDIDO` | 29 |
| `em_atendimento` | `EM_ATENDIMENTO` | 10 |

## Confirmação (`confirmado` e `data_confirmacao`)

Fica separada do status: `Agendamento.confirmacao` e `confirmadoEm`. Constante
`AGENDAMENTO_CONFIRMACAO_LEGADO`: `pendente` → `PENDENTE`, `confirmado` → `CONFIRMADO`, `reagendar` →
`REAGENDAR`, `cancelado` → `CANCELADO`. `data_confirmacao` vai para `confirmadoEm`. Assim "confirmou,
mas faltou" (22 casos) não se perde. Na tela, a confirmação só é gravada pelo fluxo de Confirmações
(Confirmar e Cancelar) e pela migração.

## Tipo (`tipo`, texto sem FK)

Normalizar maiúsculas e casar com `TipoAgendamento.nome`: `consulta` → `Consulta`; `Reunião Online` →
`Reunião` (não existe em `tipos_agendamento`). Os 392 nulos ficam sem tipo (`tipoAgendamentoId` já
aceita nulo).

## Procedimento, convênio, pacote e recorrência

| Legado | Novo |
|---|---|
| `produto_id` (147) | `produtoId` (só quando o tipo permite procedimento) |
| `convenio_id` (67: Convênio 62, Permuta (agenda) 5) | `convenioFormaPagamentoId` (forma tipo Convênio ou Permuta) e `convenio = true` |
| `pacote_id` (1) | `pacoteId` (pacote do mesmo paciente) |
| `recorrencia_id` (232 linhas, 49 séries) | `recorrenciaId`: um uuid novo por série legada; cada linha segue um agendamento |

A migração não valida `permiteProcedimento`/`permitePacote`: o legado pode ter procedimento em tipo que
o sistema novo não permite, e o dado vale mais que a regra de tela. O id legado (int) vai para
`migracao_legado_ids`.

## Cancelados

Cada agendamento com `status = cancelado` gera uma linha em `Cancelamento` (tipo `CONSULTA`, entidade
`Agendamento`) com `canceladoEm = cancelado_em`, motivo "Outro" e `observacao = motivo_cancelamento`.
`cancelado_em` preenchido em agendamentos que não estão cancelados (reagendar 51, atendido 13,
aguardando 3, confirmado 2, faltou 2) é ignorado.

## Demais campos

- `sala_id` vazio em 100%: os migrados entram sem sala (o schema já aceita) e aparecem na agenda; só a
  Agenda matricial não os desenha, porque ela é por sala.
- `data_hora` é timestamp sem fuso: converter pelo fuso da clínica (America/Sao_Paulo) para `inicio`.
- Datas de 1968 e 1981 (2 linhas): provável erro de digitação; a #178 corrige ou descarta e registra no
  relatório de reconciliação.
- Sem ação, vazios no legado: `unidade_id`, `cor`, `no_show`, `horario_chegada`, `horario_atendimento`,
  `tipo_consulta`, `canal_agendamento`, `conveniado`.

## Recorrência no sistema novo

O modal "Novo Agendamento" tem "Agendamento recorrente": frequência semanal (7 dias) ou quinzenal (14
dias) e quantidade total de 2 a 52, com a mesma hora. Cria um agendamento por data, todos com o mesmo
`recorrenciaId`. Se uma data tiver conflito de sala ou de profissional, nada é criado. Cada
agendamento da série tem seu próprio registro de auditoria.

No legado há séries que repetem em mais de um dia da semana (ex.: segunda e quarta). O modal ainda não
faz isso: cada dia da semana é uma série própria. Pendente de confirmação, se for necessário.
