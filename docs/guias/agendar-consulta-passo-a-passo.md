# Como agendar uma consulta: passo a passo

Para quem usa o sistema da Torres Medical no dia a dia (recepção e secretaria).

## Antes de começar: confira se o profissional pode ser agendado

Um profissional só aparece com horário livre na Agenda se tiver **Horários de Atendimento**
cadastrados. Sem isso, ao salvar o agendamento o sistema avisa:

> O profissional não tem horário de atendimento cadastrado.

Isso **não é um defeito**: é um cadastro que falta. Faça uma única vez por profissional (parte 1).
Se o profissional já tem horários, vá direto para a parte 2.

## Parte 1: cadastrar o horário de atendimento do profissional (uma vez)

1. No menu lateral, abra **GESTÃO PROFISSIONAIS → Profissionais**.
2. Clique no nome do profissional. Abre o detalhe; clique em **Editar** (abre o modal **Editar Profissional**).
3. Role o modal até a seção **Horários de Atendimento**.
4. Na aba **Semanal**, clique em **Adicionar Dia**. Aparece uma linha com os campos:
   - **Dia**: o dia da semana;
   - **Início** e **Fim**: o expediente (por exemplo, 08:00 às 18:00);
   - **Almoço de** e **Almoço até**: a pausa, se houver.
5. Repita para cada dia em que o profissional atende. Para um dia avulso, use a aba **Por Data**.
6. Clique em **Salvar Horários**. Aparece a mensagem **"Horários salvos."**

Para remover um horário, use o botão **Remover horário** da linha e salve de novo.

## Parte 2: criar o agendamento

1. No menu lateral, abra **COMERCIAL / ATENDIMENTO → Agenda**.
2. Clique em **Novo Agendamento**.
3. Em **Paciente**, busque pelo nome. Se for novo, clique em **+ Novo**, ao lado do campo.
4. Escolha o **Profissional**.
5. Em **Sala**, busque e escolha a sala. Ela é obrigatória. Quando o profissional tem contrato, o sistema sugere a sala do contrato.
6. Informe a **Data** e a **Hora**. A hora é a da clínica: o que você digita é o que aparece no calendário.
7. Confira a **Duração (min)** (padrão de 30) e, se quiser, **Tipo**, **Valor (R$)**, **Convênio**, **Agendamento recorrente** e **Observações**.
8. Clique em **Agendar**. O agendamento aparece no calendário com status **Agendado**.

## Se o sistema recusar o agendamento

| Mensagem | O que significa | O que fazer |
|---|---|---|
| O profissional não tem horário de atendimento cadastrado. | Falta o cadastro da parte 1. | Cadastre os horários e tente de novo. |
| O horário solicitado (…) está fora do horário de atendimento do profissional. | A hora cai fora do expediente. | Escolha um horário dentro do expediente. |
| O horário solicitado (…) coincide com o almoço do profissional. | A hora cai na pausa do almoço. | Escolha outro horário. |
| O profissional tem bloqueio de agenda (…). | Há um bloqueio de agenda nesse período. | Escolha outro horário. |
| (Nome) já tem agendamento (…). | O profissional já tem outro agendamento nesse horário. | Escolha outro horário. |
| A sala (nome) já tem agendamento (…). | A sala está ocupada nesse horário. | Escolha outra sala ou outro horário. |
| A sala (nome) tem (bloqueio) (…) e não pode receber agendamentos. | A sala está bloqueada. | Escolha outra sala. |

## Fuso horário da clínica (para o administrador)

Se um computador estiver com o relógio em outro fuso (por exemplo, Cuiabá), a hora podia aparecer
deslocada em uma hora. A correção (PR 365) usa um fuso único da clínica, configurado em
**CONFIGURAÇÕES / GESTÃO → Minha Empresa → aba Dados → Fuso horário da clínica**. Enquanto essa correção não estiver
publicada, o agendamento funciona, mas a hora exibida pode variar conforme o fuso do computador.
