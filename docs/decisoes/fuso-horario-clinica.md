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

## O que não muda

- Agendamentos já gravados são **instantes** (`timestamptz`) e não se movem. Trocar o fuso muda só o
  horário em que eles aparecem. Quem trocar o fuso de uma clínica com agenda futura deve conferir os
  horários.
- Os agendadores `@Cron(..., { timeZone: 'America/Sao_Paulo' })` (régua de cobrança, alertas, backup,
  classificação, aviso de reajuste etc.) **continuam em São Paulo**: o horário de disparo é fixo na
  anotação. Tornar isso dinâmico é um passo à parte.
- A migração do legado (`FUSO_LEGADO`) continua em `America/Sao_Paulo`: descreve como o DrIntelli gravou
  as datas, não a clínica.
- Os rótulos de data/hora de telas fora da Agenda que formatam no navegador (por exemplo
  `ConsultasRealizadas`, com `America/Sao_Paulo` fixo) não foram revisados nesta issue.
