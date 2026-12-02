# Especialidades, serviços profissionais e salas do legado (#314)

Sem mudança de modelo: `Especialidade`, `ServicoProfissional` e `Sala` cobrem os campos do legado.
O script da #178 chama `montarEspecialidadesLegado`, `montarServicosLegado` e `montarSalasLegado`
(`apps/api/src/common/migracao-legado/especialidades-servicos-legado.ts`) e grava o resultado.

| Entidade | Legado | Regra |
|---|---|---|
| Especialidades | 52 | Duplicata ignorando maiúsculas vira uma só (52 → 51). Mantém "Médico de Família" (ids 39 e 104 apontam para ela). `trim` e espaços internos colapsados |
| Serviços | 82 | Migram todos, inclusive os 4 pares de mesmo nome no mesmo profissional (valores diferentes em 3). Categoria texto livre (`trim`; vazia → `null`); descrição vazia → `null` |
| Salas | 12 | 1:1 em `Sala`. `tipo` consultorio/reuniao → `CONSULTORIO`/`REUNIAO` (desconhecido → `OUTRO`). `valor_turno` (290,00) → `valorTurno`; `valorHora` e `valorMensal` ficam nulos |

O id do profissional chega já convertido para uuid (card de rastreio do id legado).
Decisões confirmadas pelo dev na #314: nome "Médico de Família"; serviços repetidos migrados; categoria sem padronização.
