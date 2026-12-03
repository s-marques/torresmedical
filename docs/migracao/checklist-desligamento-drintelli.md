# Checklist de desligamento do DrIntelli (issue #179)

Roteiro para desligar o DrIntelli (sistema legado) sem comprometer a operação da clínica. Cada item
do escopo da issue #179 só é marcado com **evidência (link ou print) num comentário do card**.

Fontes: **Mapa mental: visão geral do sistema substituto ao DrIntelli**, p. 3 ("Checklist antes de
desligar o DrIntelli") e **Mapa mental: falhas documentadas no DrIntelli + IA como primeiro
atendimento**, p. 1 (falhas C1 a C9) e p. 4 ("Testar contra dados conhecidos"), em
`docs/requisitos-cliente/`.

## Itens e evidências

| # | Item da #179 | Como executar | Evidência no card | Quem |
|---|---|---|---|---|
| 1 | Migração concluída e conciliada | Rodar todos os domínios da carga (`docs/migracao/README.md`) em homologação e depois em produção | Os relatórios `<data>-<dominio>.json` sem `naoExplicado` (saída 0 do comando), e o aceite da amostra pelo cliente (#178) | Dev + cliente |
| 2 | Operação em paralelo (agenda, recepção, prontuários) | Seção [Operação em paralelo](#operação-em-paralelo) | Link da busca das issues `divergencia-paralelo`, todas fechadas ou aceitas pelo cliente | Clínica + dev |
| 3 | Backup e restauração testados | Tela de backups em Configurações: rodar o backup e a **restauração de teste** (`README.md`, seção "Backup e restauração", #157) | Print do registro do backup e da restauração de teste com sucesso, em produção | Dev |
| 4 | Usuários e perfis criados e testados | Conferir que cada colaborador e profissional tem usuário, perfil (#154) e profissionais vinculados (#153); cada um entra uma vez | Print da lista de usuários e confirmação de cada setor (recepção, médicos, financeiro, comercial, gerência) | Clínica + dev |
| 5 | Segregação de prontuário validada | Entrar com dois médicos e conferir que cada um só vê os próprios prontuários (#150); um terceiro perfil restrito sem vínculo não vê nenhum | Prints dos dois acessos | Clínica |
| 6 | Relatórios críticos conferidos (C1 a C9) | Seção [Conferência dos relatórios críticos](#conferência-dos-relatórios-críticos) | O CSV da conferência sem divergência não explicada, com a explicação de cada diferença restante | Dev + gestão |
| 7 | Contratos que citam o DrIntelli e comunicação aos profissionais | Levantar os contratos (com os profissionais e com o fornecedor do DrIntelli) que citam o sistema, revisar e enviar o comunicado | Lista dos contratos revisados e cópia (ou print) do comunicado enviado | Clínica |
| 8 | Data de corte aprovada pelo cliente | Propor a data depois dos itens 1 a 7 | Comentário ou e-mail do cliente aprovando a data | Cliente |

Os itens 7 e 8 dependem só da clínica: o sistema não tem tela para eles.

Modelo de comentário de evidência no card:

```markdown
**Evidência: <item>**
- O que foi feito: ...
- Onde/quando: produção, dd/mm/aaaa
- Link/print: ...
- Conferido por: @...
```

## Operação em paralelo

Durante o período combinado com o cliente, a clínica usa os dois sistemas em **agenda, recepção e
prontuários**. A duração do período e quem lança em cada sistema são decisões da clínica.

- Toda diferença encontrada vira uma issue com o modelo **"Divergência na operação em paralelo"**
  (label `divergencia-paralelo`), com o módulo, os passos, o esperado (legado) e o obtido (novo).
- **Sem dados pessoais na issue:** nada de nome, CPF, telefone ou conteúdo clínico. Use o id do
  registro, o número do agendamento ou um print com os dados pessoais cobertos.
- Cada divergência termina corrigida (com PR) ou aceita pelo cliente (diferença esperada do sistema
  novo), registrada no comentário de fechamento.
- Evidência do item 2: a busca
  `is:issue label:divergencia-paralelo` sem issue aberta.

## Conferência dos relatórios críticos

O script compara, no mesmo período, os números do **banco do legado** (somente leitura) com os
**relatórios do sistema novo lidos pela própria API**: o teste cobre o relatório que o usuário vê,
com as mesmas regras e permissões. Ele só faz `SELECT` no legado e `GET` na API.

```bash
cd apps/api
export LEGADO_DATABASE_URL=postgresql://...      # banco do legado (só leitura)
export CONFERENCIA_API_URL=https://...           # endereço do sistema novo (sem /api)
export CONFERENCIA_EMAIL=...                     # usuário administrador do sistema novo
export CONFERENCIA_SENHA=...                     # não deixe no histórico do shell
pnpm conferencia:legado --de 2026-06-01 --ate 2026-06-30
```

| Opção | Padrão | Uso |
|---|---|---|
| `--de`, `--ate` | (obrigatórias) | período (`AAAA-MM-DD`), inclusive |
| `--saida` | `migracao-relatorios` | pasta do resultado (no `.gitignore`) |
| `--tenant` | `LEGADO_TENANT_ID` ou `8` | tenant do legado |

- **Resultado:** `conferencia-<de>-a-<ate>.json` e `.csv` (falha, relatório, métrica, legado, novo,
  diferença, confere) e o resumo das divergências no terminal. Só números, códigos de conta e nomes
  de sala: nenhum dado pessoal. Sai com código 2 se houver divergência e 1 em erro.
- **Tolerância:** meio centavo.
- **Quando rodar:** depois de cada carga da #178 em homologação e, por fim, em produção antes da data
  de corte. Rode pelo menos um mês fechado conhecido pela gestão (o mapa cita junho para NPS e
  contratos) e o mês corrente.
- Para ver o erro completo de uma falha inesperada: `CONFERENCIA_DEBUG=1`.

### O que é medido

| Falha | Relatório no novo | Medidas | Regra no legado |
|---|---|---|---|
| C1 Receita total | FIN-22 Receita Total | faturamento; recebido | `receber`: soma do valor por vencimento no período, sem cancelados; soma do `valor_recebido` por data de recebimento |
| C6 DRE zerada | FIN-23 DRE | receitas; despesas; resultado | receitas como o faturamento; despesas: `pagar` por vencimento, sem cancelados |
| C9 Conta contábil | FIN-24 Conta Contábil | lançamentos e valor por tipo e código da conta | `receber`/`pagar` agrupados pelo código do plano de contas |
| C3 NPS | Pesquisa NPS (dashboard) | enviadas; respondidas; score | `pesquisa_satisfacao` por data de envio; respondida = `finalizado` com nota; score = % promotores (9-10) − % detratores (0-6) |
| C4 Cancelamentos | GES-05 Cancelamentos | cancelamentos | `agendamentos` cancelados, pela data do cancelamento (ou a última alteração, como na carga da #178) |
| C5 Contratos | Contratos de sala (status Ativo) | contratos vigentes; valor mensal | `contratos_sala` ativos com vigência no período; Turno e Hora = valor × quantidade |
| C2 Ocupação | GES-03 Ocupação por Sala | dias ocupados por sala | dias do período com contrato ativo vigente, por sala (pelo nome) |
| C7 Estoque | EST-05 Posição de Estoque | produtos; saldo; valor em estoque | `produtos` ativos que controlam estoque, sem serviços (foto de hoje: o período não se aplica) |

C8 (receita por SKU do coworking) não entra: o catálogo de SKUs é novo (#169) e não existe no legado.

### Diferenças esperadas

Cada diferença do CSV precisa de explicação antes de marcar o item 6. Já se sabe que:

- **Domínio ainda não migrado:** enquanto a #178 não carregar o financeiro, os contratos, o NPS e o
  estoque, as medidas desses relatórios divergem (o novo tem só o que foi lançado nele).
- **Competência (C6 e C9):** o legado não tem competência; vale o vencimento. No novo, a conta com
  competência preenchida entra pelo mês da competência.
- **Bloqueios de sala (C2):** o GES-03 também conta os bloqueios de sala que ocupam a sala; o legado
  não tem esse cadastro.
- **Lançamentos feitos só no novo** durante a operação em paralelo aparecem como diferença: confira
  pela issue da divergência ou pelo registro.
- **Estoque (C7):** é a foto do momento; rode com os dois sistemas sem movimentação entre as leituras.
