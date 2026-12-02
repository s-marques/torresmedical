# IA de primeiro atendimento no WhatsApp (#174)

- **Status:** implementado como motor desacoplado do provedor. O que ainda **precisa de confirmação do dev**
  está na seção 5.
- **Requisito do cliente:** IA p. 2 (item 3 e REGRA) e p. 3; R §21. Matriz em
  `docs/requisitos-cliente/matriz-rastreabilidade.md`.

## 1. Como funciona

A integração com o provedor (#173) grava a mensagem do cliente em `mensagens_whatsapp` (conversa em `BOT`)
e publica o evento `comercial.whatsapp.mensagem-recebida` com `{ conversaId, mensagemId }`. O consumidor
`comercial.responder-primeiro-atendimento` chama o `PrimeiroAtendimentoIaService`:

1. Ignora quando a conversa não está em `BOT`, a mensagem não é do cliente, já tem decisão
   (`decisoes_ia_whatsapp.mensagem_id` é único) ou chegou outra mensagem mais nova do cliente.
2. Telefone em **Bypass Agente** (ativo): a conversa vai para `AGUARDANDO`, sem resposta.
3. Mensagem que não é texto: avisa e transfere.
4. **Risco clínico** (lista de termos, sem passar pelo modelo): envia o protocolo e transfere.
5. Sem instrução **publicada e ativa**: transfere. Com ela, monta o prompt com as regras fixas, o script, as
   instruções extras ativas e **só os documentos indexados** da Base de Conhecimento (do profissional do canal
   e os gerais) e pede ao modelo um JSON (`respostaIaSchema`).
6. Decide (`decisor-ia.ts`):
   - risco apontado pelo modelo → protocolo e transferência;
   - `sabeResponder = false` ou resposta vazia → mensagem padrão e transferência (**não inventa**);
   - agendar, remarcar, cancelar → agenda automática (#175, seção 6);
   - `LEAD_PROFISSIONAL` → cria o negócio no pipeline com próxima ação (`LeadsWhatsappService`);
   - demais → responde e segue em `BOT`.
7. A resposta é gravada como `ASSISTENTE_VIRTUAL` (aparece como IA na conversa) e o comando
   `comercial.whatsapp.enviar-mensagem` pede o envio ao provedor.

## 2. Privacidade (LGPD)

- Ao modelo vai só o texto da conversa e a base de conhecimento. **Nome, telefone e dados do paciente não
  vão**: o prompt só diz se o contato já é paciente cadastrado.
- O texto das mensagens nunca vai para log; o log traz o id da conversa e o tipo da decisão.
- `decisoes_ia_whatsapp` guarda intenção, decisão e motivo, sem o texto.
- A chamada ao modelo roda dentro da transação do consumidor (prazo de 90 s); se falhar, a mensagem volta
  para nova tentativa e, esgotadas, vai para a DLQ.

## 3. Configuração

- `OPENAI_API_KEY` (e opcionalmente `OPENAI_MODEL`, `OPENAI_TIMEOUT_MS`). Sem chave, a IA fica indisponível e
  toda conversa vai para a recepção (motivo `IA_INDISPONIVEL`).
- O modelo, a temperatura e o limite de tokens vêm da **instrução publicada** (tela Instruções Agente).
- Lead: usa a origem de cliente chamada **WhatsApp** (se cadastrada), o primeiro estágio do primeiro pipeline e
  uma atividade "Follow-up" para as 09:00 do dia seguinte (fuso da clínica).

## 4. Testes

- `whatsapp/ia/roteiros/roteiros.json`: conversas de teste com o resultado esperado, rodadas no `pnpm test`
  (`roteiros.spec.ts`, provedor falso). Para cobrir um caso novo, acrescente um item ao JSON.
- `test/comercial-atendimento/ia-primeiro-atendimento.e2e-spec.ts`: o motor com banco de teste.

## 5. Pendências (precisam de confirmação do dev)

1. **Texto do protocolo de risco e para quem a transferência vai.** Hoje: mensagem padrão que manda ligar
   para o SAMU (192) e a conversa entra na fila `AGUARDANDO` da recepção. O texto está em
   `MENSAGEM_PROTOCOLO_RISCO` (`packages/shared`) e é provisório.
2. **Provedor de IA e LGPD.** Hoje: OpenAI, enviando só o texto da conversa e a base. A decisão final sobre
   dado de saúde sair do servidor é do dev.
3. **Quem publica o evento de mensagem recebida** é a integração com o provedor (#173/#176/#177). Enquanto ela
   não existe, o motor só roda em teste.
4. Alerta à recepção por conversa sem resposta, contexto completo da transferência e monitoramento são das
   issues #176 e #177. Aqui a decisão e o motivo ficam gravados em `decisoes_ia_whatsapp`.

## 6. Agenda automática (#175)

O modelo só diz o que a pessoa quer, no bloco `agenda` do JSON: profissional e tipo pelo código da lista do
prompt (`P1`, `T1`), dia, período (manhã/tarde/noite), qual agendamento da lista e se aceitou a oferta.
Quem busca, reserva e grava é o `AgendamentoIaService`, com as regras da Agenda (#136).

- **Disponibilidade:** `DisponibilidadeAgendaService` (também em `GET .../agendamentos/horarios-livres`).
  Horário de atendimento do profissional, de `duração do tipo` em `duração do tipo` minutos, só na **sala do
  contrato dele** (sem contrato no horário, não oferece: evita uso avulso cobrado). Cada horário passa pelo
  mesmo `AgendaConflitosService` da gravação. A IA procura nos próximos 14 dias.
- **Um horário por vez**, escrito pelo sistema (o modelo nunca escreve horário). Regras do legado mantidas
  (`regras_agente`): `nao_oferecer_multiplas_opcoes_horario`, `nao_inventar_horarios` e
  `nao_confirmar_agendamento_sem_confirmacao_paciente`.
- **Reserva:** o horário oferecido fica em `propostas_agenda_ia` (status `OFERECIDA`) por **10 minutos** e não
  é oferecido a outra conversa. Sala e profissional são travados antes de reservar e antes de gravar, então
  duas conversas ao mesmo tempo não recebem o mesmo horário. A reserva **não bloqueia a recepção**: se o
  horário for ocupado antes do "sim", a IA avisa e oferece o próximo.
- **Agendar:** depois do "sim", grava `CONFIRMADO` (status e confirmação), origem `IA_WHATSAPP`, auditado
  como `system`. Aparece na Agenda e na Recepção com o selo "IA/WhatsApp".
- **Remarcar:** troca sala, data e hora do mesmo agendamento (como a Agenda, #136) e o deixa confirmado.
- **Cancelar:** pede confirmação; depois do "sim", cancela com o motivo `paciente_sem_condicoes_de_comparecer`
  (#162) e a observação "Cancelado pelo paciente na conversa com a IA do WhatsApp.".
- **Com mais de um agendamento futuro**, a IA lista (até 5) e pergunta qual.
- **Vai para a recepção:** contato sem paciente cadastrado (`PACIENTE_NAO_IDENTIFICADO`), sem horário livre
  (`SEM_HORARIO_DISPONIVEL`), sem agendamento futuro (`AGENDAMENTO_NAO_ENCONTRADO`) ou nada configurado
  para a IA agendar (`PEDIDO_DE_AGENDA`).
- **Configuração:** só os tipos marcados como "Agendável pela IA do WhatsApp" (tela Tipos de Agendamento)
  são oferecidos; com o número ligado a um profissional, só ele. O prompt leva só nomes da clínica, nenhum
  dado de paciente.
