# Fuso horário da clínica (issue #364)

**Decisão (Alternativa A, confirmada pelo dev):** a empresa guarda um **fuso horário único**, que vale
para a API e para o front, independente do fuso do computador de quem abre o sistema.

## Problema

A API convertia a hora digitada para instante usando `America/Sao_Paulo` fixo, e o calendário da
Agenda mostrava o instante no fuso do navegador. Num computador em `America/Cuiaba` (UTC-4), 11:00
digitado era gravado como `14:00Z` e aparecia como 10:00.

## Como funciona

- **Onde se escolhe:** Configurações → Minha Empresa → Dados → "Fuso horário da clínica". Lista fixa
  de fusos do Brasil (`FUSOS_HORARIOS`, em `packages/shared`). Padrão: `America/Sao_Paulo`.
- **Banco:** coluna `empresas.fuso_horario` (migration `20261209150000_empresa_fuso_horario`).
- **API:** o sistema tem uma única empresa, então o fuso é um valor do processo
  (`apps/api/src/common/clinica/fuso-clinica.ts`). `FusoClinicaService` o carrega da empresa ao subir
  e o `PUT /api/configuracoes-gestao/minha-empresa` o atualiza na hora. Quem formata datas/horas usa
  `fusoClinica()` ou `formatadorNoFuso(...)`, nunca um fuso fixo no topo do arquivo.
- **Front:** o login e o `GET /api/auth/me` trazem `fusoHorario`. `apps/web/src/lib/fuso-clinica.ts`
  guarda o valor; `hojeISO`, `agenda-datas` (`minutosDoDia`, `diaLocal`, `horaLocal`) e a hora inicial do
  Novo Agendamento leem dele, em vez do relógio do navegador.
- **Ao trocar o fuso:** vale já para quem salvou (a sessão é atualizada). Os outros usuários o recebem
  no próximo login ou renovação da sessão.

## Agendadores (issue #366)

As rotinas diárias usam `@CronClinica('<cron>', '<nome>')` (`common/clinica/cron-clinica.ts`) em vez
de `@Cron(..., { timeZone })`, que fixava o fuso na anotação. O `AgendadorClinicaService` encontra os
métodos anotados, cria cada job no `fusoClinica()` na subida da API e se inscreve em `aoMudarFuso`:
quando o fuso é trocado em Minha Empresa, todos os jobs são reagendados **na hora** (decisão do dev),
sem reiniciar a API. `proximoDisparo(cron, fuso, aPartirDe)` calcula o disparo em qualquer fuso.

| Rotina                         | Horário (relógio da clínica)            |
| ------------------------------ | --------------------------------------- |
| Régua de cobrança              | de hora em hora, 8h às 18h              |
| Alertas do dia                 | 6h                                      |
| Pesquisa do profissional       | 9h                                      |
| Aviso de reajuste de contrato  | 9h                                      |
| Acesso do profissional         | 2h                                      |
| Classificação do parceiro      | 3h                                      |
| Backup / restauração de teste  | `BACKUP_CRON` / `BACKUP_RESTAURACAO_CRON` |

As rotinas de minuto em minuto (campanhas, confirmações, atendimento humano) continuam com `@Cron`:
não dependem do fuso para disparar e já leem a hora por `agoraNaClinica()`. O "dia" e o "mês" que as
rotinas calculam já vêm do fuso da clínica (`hojeEmSaoPaulo`, `hojeNaClinica`, `agoraNaClinica`,
`toLocalWallClock` passam por `formatadorNoFuso`; o nome `hojeEmSaoPaulo` ficou por histórico).

**Efeito colateral aceito (dev):** no dia da troca, uma rotina pode rodar de novo (o novo horário
ainda não passou) ou não rodar (o novo horário já passou). As rotinas repetidas são idempotentes no
dia (alertas, régua, avisos, acesso, classificação); o backup faria uma cópia a mais. Uma rotina
pulada volta no dia seguinte. Trocar o fuso é raro e não há recuperação automática.

**Uma instância da API:** o fuso vive no processo, então a troca só chega à instância que recebeu o
`PUT` (como na #364). Com mais de uma instância, os crons também rodariam em dobro.

## O que não muda

- Agendamentos já gravados são **instantes** (`timestamptz`) e não se movem. Trocar o fuso muda só o
  horário em que eles aparecem. Quem trocar o fuso de uma clínica com agenda futura deve conferir os
  horários.
- A retenção do backup agrupa os dumps por dia em UTC (`backup-retencao.ts`), não no dia da clínica
  (fora da #366, decisão do dev).
- A migração do legado (`FUSO_LEGADO`) continua em `America/Sao_Paulo`: descreve como o DrIntelli gravou
  as datas, não a clínica.
- Os rótulos de data/hora de telas fora da Agenda que formatam no navegador (por exemplo
  `ConsultasRealizadas`, com `America/Sao_Paulo` fixo) não foram revisados nesta issue.
