# Evoluções e receitas do legado sem atendimento (#290)

No legado `atendimentos_medicos` está vazia: `evolucoes_atendimento.id_atendimento` e
`receitas.atendimento_id` são nulos (12 evoluções, 2 receitas). Para o script da #178 usar a regra,
chame `montarAtendimentosLegado` (`apps/api/src/common/migracao-legado/atendimento-legado.ts`) e
grave o resultado em `Atendimento`, `AtendimentoEvolucao` e `AtendimentoReceita`.

| Regra | Valor |
|---|---|
| Atendimento | 1 por `id_agendamento` das evoluções; `status=FINALIZADO`; `agendamentoId`, paciente e profissional do agendamento |
| Datas | atendimento: `agendamentos.data_hora`; evolução e receita: `created_at` original (hora de São Paulo → UTC, `converterTimestampLegado`) |
| Assinatura | **não assinado** (`assinadoEm` nulo); assinar e adendo seguem a #151 |
| Evolução em agendamento cancelado | migrada |
| Evolução | `tipo` `evolucao`/`prescricao` (e os demais do enum) → `EvolucaoTipo`; `descricao` → `texto` |
| Receita | `medicamentos` (`[{descricao}]`) → `texto` (itens separados por linha em branco); `branca` → `controlada=false`; `validade_dias` (padrão 30) |
| Receita sem agendamento | vai para o atendimento do mesmo paciente e profissional cuja evolução está mais próxima no tempo (empate: menor id de agendamento) |
| Recusados (relatório de conciliação) | evolução sem agendamento/texto/tipo conhecido ou agendamento ausente; receita sem texto, de tipo desconhecido ou sem atendimento candidato |

Ids de paciente, profissional e agendamento chegam já convertidos para uuid (card de rastreio do id
legado). Idempotência: `Atendimento.agendamentoId` é único.
