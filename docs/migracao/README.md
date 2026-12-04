# Migração de dados do legado (DrIntelli)

Base da migração idempotente da issue #178. Origem: issue #299. O script de carga dos dados de cada
domínio é da #178; aqui ficam o de-para de ids, o helper de datas e o relatório de reconciliação.

Depois da carga, o roteiro de desligamento do DrIntelli (operação em paralelo, conferência dos
relatórios críticos com o legado e evidências) está em
[checklist-desligamento-drintelli.md](checklist-desligamento-drintelli.md) (issue #179).

## Como rodar (#178)

A carga lê o banco do legado (restaurado do backup) e grava no banco do sistema novo, um **domínio**
por vez, numa transação: erro no meio desfaz o domínio inteiro.

```bash
cd apps/api
export DATABASE_URL=postgresql://...          # banco do sistema novo (homologação primeiro)
export LEGADO_DATABASE_URL=postgresql://...   # banco do legado (só leitura)
pnpm migracao:legado --dominio cadastros --dry-run   # executa e desfaz: só o relatório
pnpm migracao:legado --dominio cadastros             # grava
pnpm migracao:legado --dominio catalogos
pnpm migracao:legado --dominio agenda
pnpm migracao:legado --dominio prontuario
pnpm migracao:legado --dominio gestao-profissionais
pnpm migracao:legado --dominio financeiro
pnpm migracao:legado --dominio compras-estoque
pnpm migracao:legado --dominio whatsapp
pnpm migracao:legado --dominio crm
pnpm migracao:legado --dominio configuracoes
```

| Opção | Padrão | Uso |
|---|---|---|
| `--dominio` | (obrigatório) | `cadastros`, `catalogos`, `agenda`, `prontuario`, `gestao-profissionais`, `financeiro`, `compras-estoque`, `whatsapp`, `crm` ou `configuracoes`, nessa ordem |
| `--dry-run` | desligado | executa tudo e desfaz no fim |
| `--saida` | `migracao-relatorios` | pasta do relatório (no `.gitignore`) |
| `--tenant` | `LEGADO_TENANT_ID` ou `8` | tenant do legado (só o 8 tem dados) |

- **Somente leitura no legado:** a sessão abre com `default_transaction_read_only=on`.
- **Ordem:** pré-requisitos no sistema novo: migrations aplicadas (inclusive os perfis do legado da
  #300) e a empresa cadastrada (Minha Empresa); sem empresa, a carga de usuários para. Os domínios
  rodam em ordem (`cadastros` → `catalogos` → `agenda` → `prontuario` → `gestao-profissionais` → `financeiro` → `compras-estoque` → `whatsapp` → `crm` → `configuracoes`): cada
  um lê o de-para dos anteriores e para
  com `DOMINIO_PRE_REQUISITO` se eles ainda não rodaram.
- **Relatório** (em `--saida`): `<data>-<dominio>.json` (contagens, reconciliação, recusas e avisos),
  `-recusas.csv` e `-avisos.csv`. Só ids do legado e códigos: nenhum dado pessoal. A reconciliação
  traz, por entidade, `legado`, `novo` (de-para), `recusados` e `naoExplicado` (`legado − novo −
  recusados`, que deve ser 0; se não for, o comando sai com código 2).
- **Auditoria:** cada criação e alteração grava o `audit_log` com o usuário `system`.
- **Reexecutar** não duplica: o registro sem mudança é contado como `inalterados` e não é regravado
  nem auditado de novo; o que mudou no legado é atualizado (`UPDATE` no `audit_log`). O registro que
  já existia no novo e só foi vinculado continua sem alteração (`vinculoExistente`).
- Para ver o erro completo de uma falha inesperada: `MIGRACAO_DEBUG=1`.

### Domínio `cadastros`

| Tabela do legado | Destino | Chave de idempotência |
|---|---|---|
| `origens_cliente` | `OrigemCliente` | código da origem: se já existe no novo, só vincula |
| `especialidades` | `Especialidade` | nome (sem diferenciar maiúsculas); duplicatas viram uma (#314) |
| `salas` | `Sala` | nome (sem diferenciar maiúsculas) |
| `profissionais` | `Profissional` (+ `ProfissionalRqe`) | id do legado; de-paras da #311 |
| `servicos_profissionais` | `ServicoProfissional` | id do legado (#314) |
| `clientes` (+ `enderecos`) | `Paciente` | id do legado; regras da #292 |
| `usuarios` | `Usuario` (+ `UsuarioProfissional`) | e-mail: se já existe no novo, só vincula (#300) |

"Só vincula": o registro que a clínica já cadastrou no sistema novo não é alterado; o de-para aponta
para ele. O código está em `apps/api/src/common/migracao-legado/carga-cadastros.ts` (leitura e
gravação) e `cadastros-legado.ts` (de-paras, com testes).

Regras próprias desta carga (além das dos cards #292, #300, #311 e #314):

- **Pacientes:** `status_paciente='novo'` → `ATIVO`, `ativo=false` → `INATIVO`; o endereço principal
  de `enderecos` prevalece; responsável preenchido marca `menorIdade`; documento, telefones e CEP só
  com dígitos, sem validar o CPF (o cadastro migrado com CPF inválido continua editável, #292). PJ
  não guarda RG, sexo e responsável; PF não guarda razão social, nome fantasia e inscrição estadual
  (mesma regra do cadastro): quando o legado tem esses dados, o relatório avisa.
- **Datas de nascimento** impossíveis ou anteriores a 1900 (ex.: `0001-12-03`) ficam nulas, com aviso.
- **Documento repetido** (no legado ou com paciente do sistema novo que não veio do legado) migra
  normalmente e gera aviso: nada é mesclado automaticamente.
- **Profissionais:** o RQE escrito no registro ("CRM 5682 / RQE 3132") vira `ProfissionalRqe` da
  especialidade do profissional; sem especialidade, fica só no registro (aviso). Especialidade citada
  e inexistente é criada (#311). Foto, arquivos da receita, Memed e certificado A1 não migram (aviso).
- **Usuários:** sem senha e com troca obrigatória no primeiro acesso; o perfil vem da equivalência da
  #300; `usuarios.profissional_id` vira o vínculo do escopo. Avatares não migram (aviso). Nenhum
  e-mail é enviado pela carga.

Códigos de recusa: `SEM_NOME`, `SEM_EMAIL`, `PROFISSIONAL_NAO_MIGRADO`, `PERFIL_SEM_EQUIVALENTE`,
`PERFIL_NOVO_INEXISTENTE`, `EMAIL_DE_USUARIO_EXCLUIDO`.

### Domínio `catalogos`

| Tabela do legado | Destino | Chave de idempotência |
|---|---|---|
| `formas_pgto` | `FormaPagamento` | nome (sem diferenciar maiúsculas) + finalidade: se já existe no novo, só vincula |
| `categorias` | `Categoria` | nome + tipo; nomes repetidos no legado viram uma categoria |
| `fornecedores` | `Fornecedor` | id do legado |
| `produtos` | `Produto` | id do legado |

- **Formas de pagamento:** regras da #309 (`mapearFormaPagamentoLegado`). As inativas migram
  inativas, inclusive as que não são do sistema ("teste" e o "Voucher" de convênio): o dev pediu em
  04/12/2026 que tudo que o novo aceita seja migrado. A chave natural é nome + finalidade + tipo, para
  o "Voucher" de convênio não cair no "Voucher" em dinheiro.
- **Fornecedores:** documento, telefones e CEP só com dígitos, sem validar o CNPJ/CPF; documento fora
  de 11/14 dígitos gera aviso. Sem `logradouro`, o texto livre `endereco` vai para o logradouro.
- **Produtos:** tipo (`produto`, `revenda`, `uso_consumo`, `servico`) igual ao do novo; margem de lucro
  não migra (#302). `estoqueAtual` = `estoque_atual` do legado, fonte da verdade do saldo (#304); o
  histórico de movimentações vem com o domínio de compras e estoque. Foto não migra (aviso).

Códigos de recusa: `SEM_NOME`.

### Domínio `agenda`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `tipos_agendamento` | `TipoAgendamento` | nome: se já existe no novo, só vincula |
| `modelos_confirmacao` | `ModeloConfirmacao` | tipo (pelo nome): o modelo já configurado no novo prevalece |
| `horarios` | `HorarioAtendimento` (semanal) | id do legado |
| `bloqueios` | `BloqueioAgenda` | id do legado |
| `pacotes`, `pacote_itens`, `pacote_utilizacoes` | `Pacote`, `PacoteItem`, `PacoteUso` | id do legado |
| `agendamentos` | `Agendamento` | id do legado |
| `agendamentos.recorrencia_id` | `Agendamento.recorrenciaId` | entidade `agendamentos:recorrencias`: um uuid por série |
| `agendamentos` cancelados | `Cancelamento` | entidade `agendamentos:cancelamentos` (id do agendamento) |
| `confirmacoes_agendamentos` (envio) | `EnvioConfirmacao` | entidade `confirmacoes_agendamentos:envios` |
| `confirmacoes_agendamentos` (resposta) | `RespostaConfirmacao` | entidade `confirmacoes_agendamentos:respostas` |

As entidades com ":" separam destinos de uma mesma tabela e têm linha própria na reconciliação.

- **Agendamentos:** de-para da #287 ([`agendamento-legado-de-para.md`](../decisoes/agendamento-legado-de-para.md)):
  status e confirmação pelas constantes do shared, `tipo` pelo nome ("Reunião Online" → "Reunião"),
  procedimento, convênio (`convenioFormaPagamentoId`), pacote e série. Sem sala (o legado não tem).
  Procedimento, convênio ou pacote que não migrou deixa o campo vazio, com aviso.
- **Datas anteriores a 2000** (os agendamentos de 1968 e 1981): migram com a data do legado e o
  aviso de data fora da janela (`conferirData`). Antes eram recusados; o dev pediu em 04/12/2026 que
  tudo que o novo aceita seja migrado.
- **Cancelados:** cada agendamento `cancelado` ganha um `Cancelamento` (consulta, motivo de sistema
  "Outro", `observacao` = `motivo_cancelamento`). `canceladoEm` = `cancelado_em` ou, na falta (a maioria
  no legado), a última alteração do agendamento.
- **Confirmações** (#288): a etapa vem do prefixo da mensagem; reenvios da mesma etapa viram tentativas
  1, 2, 3… na ordem de envio. As falhas guardam um código (`SEM_WHATSAPP`, `TEMPO_ESGOTADO`,
  `FALHA_DE_CONEXAO`, `ERRO_DO_PROVEDOR`, `RESPOSTA_INVALIDA_DO_PROVEDOR`), não o texto do provedor, que
  traz o telefone do paciente. Respostas (confirmou, reagendar, cancelou) com o canal (WhatsApp ou
  manual) e `respondido_em`. As marcas `msg_confirmacao_*`/`lembrete_*` de `agendamentos` não são
  usadas: o histórico vem das linhas de `confirmacoes_agendamentos`.
- **Bloqueios:** 00:00–23:59 vira dia inteiro (período, se passa de um dia); hora dentro de um dia vira
  horário específico. O motivo casa com os rótulos do novo; outro texto vira "Outro" (aviso).
- **Pacotes** (#291): `status` cancelado → `CANCELADO`, os demais → `ATIVO` (finalizado e vencido são
  calculados); `sessoesTotal`/`sessoesUsadas` do legado; o uso traz o profissional do agendamento
  quando a linha não tem.

Códigos de recusa: `SEM_NOME`, `PACIENTE_NAO_MIGRADO`, `PROFISSIONAL_NAO_MIGRADO`,
`AGENDAMENTO_NAO_MIGRADO`, `PACOTE_NAO_MIGRADO`, `STATUS_DESCONHECIDO`,
`HORARIO_INVALIDO`, `ITEM_SEM_PRODUTO`, `TIPO_NAO_MIGRADO`, `CONFIRMACAO_DESCONHECIDA`,
`ENVIO_JA_REGISTRADO_NO_SISTEMA_NOVO`.

### Domínio `prontuario`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `prontuarios` | `Prontuario` (id = paciente) | id do legado; o prontuário que a clínica já preencheu no novo só é vinculado |
| agendamentos com evolução | `Atendimento` sintético | entidade `evolucoes_atendimento:atendimentos` (id do agendamento); atendimento já aberto no novo para o agendamento só é vinculado |
| `evolucoes_atendimento` | `AtendimentoEvolucao` | id do legado |
| `receitas` | `AtendimentoReceita` | id do legado |

- **Atendimentos, evoluções e receitas:** regra da #290 (`montarAtendimentosLegado`,
  [`290-atendimento-sintetico-evolucoes-receitas.md`](290-atendimento-sintetico-evolucoes-receitas.md)):
  um atendimento por agendamento com evolução, `FINALIZADO` e **não assinado**, com paciente,
  profissional e data do agendamento; evolução e receita mantêm o `created_at`. A receita vai para o
  atendimento do mesmo paciente e profissional com a evolução mais próxima no tempo.
- **Prontuário:** alergias, medicamentos em uso, doenças crônicas, cirurgias, antecedentes familiares
  (`historicoFamiliar`) e observações vão para os campos do novo; tipo sanguíneo e alertas clínicos,
  que o novo não tem, entram nas observações com rótulo. `numero` não migra (é o id do cliente). Sem
  nenhum conteúdo clínico (os 13 do legado), o prontuário migra vazio, com o aviso
  `PRONTUARIO_SEM_CONTEUDO` (o dev pediu em 04/12/2026 tudo que o novo aceita).

Códigos de recusa: `PACIENTE_NAO_MIGRADO`, `AGENDAMENTO_NAO_MIGRADO`,
`SEM_EVOLUCAO_VALIDA` e os da #290 (`EVOLUCAO_SEM_AGENDAMENTO`, `AGENDAMENTO_NAO_ENCONTRADO`,
`EVOLUCAO_SEM_TEXTO`, `EVOLUCAO_TIPO_DESCONHECIDO`, `RECEITA_SEM_TEXTO`, `RECEITA_TIPO_DESCONHECIDO`,
`RECEITA_SEM_ATENDIMENTO`).

### Domínio `gestao-profissionais`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `prescricoes_modelos` | `Protocolo` | nome (sem diferenciar maiúsculas): nomes repetidos no legado viram um protocolo; o que já existe no novo só é vinculado |
| `protocolo_itens` | `ProtocoloItem` | id do legado |
| `contratos_sala` | `ContratoSala` | id do legado |
| `contratos_sala_dias` | `ContratoSalaDia` | id do legado |

Pré-requisitos: `cadastros` (salas, profissionais e pacientes) e `catalogos` (produtos dos itens).

- **Protocolos** (#289): o `conteudo` vai para as observações (até 2000 caracteres; o que passa é
  cortado, com aviso); `ativo` do legado; total 0 com valor por sessão vira sessões × valor por
  sessão; tipo `produto` → `PRODUTO`, os demais → `PROCEDIMENTO`; sem categoria → "Geral". O
  profissional que não migrou deixa o protocolo sem profissional, com aviso. Os dois "teste" inativos
  do legado (mesmo nome) viram um protocolo só.
- **Itens:** `posicao` = `ordem`; o mesmo produto duas vezes no protocolo (o novo não repete) é recusado.
- **Contratos de sala** (#312): regras de `mapearContratoSalaLegado` (modalidade, status, permuta,
  receita fixa, índice e encerramento). Locatário `profissional_id` → profissional, `cliente_id` →
  paciente. Sem SKU (contrato anterior ao catálogo, #169). O PDF do contrato não vem no backup: aviso
  `PDF_DO_CONTRATO_NAO_MIGRADO`. Os títulos `receber` dos contratos ficam para o domínio financeiro.
- **Dias:** dia da semana e horas `HH:MM` pelos helpers da #312.

Códigos de recusa: `SEM_NOME`, `PROTOCOLO_NAO_MIGRADO`, `PRODUTO_NAO_MIGRADO`,
`PRODUTO_REPETIDO_NO_PROTOCOLO`, `SALA_NAO_MIGRADA`, `LOCATARIO_NAO_MIGRADO`, `CONTRATO_NAO_MIGRADO`.

### Domínio `financeiro`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `plano_contas` | `PlanoConta` | código: o que já existe no novo só é vinculado |
| `contas_bancarias` | `ContaBancaria` | nome (sem diferenciar maiúsculas): a conta que já existe no novo só é vinculada, sem ajuste de saldo |
| `cargos` | `Cargo` | nome (sem diferenciar maiúsculas) |
| `funcionarios` | `Funcionario` | CPF: se já existe no novo, só vincula |
| `receber` | `ContaReceber` | id do legado |
| `receber` recebidos | `ContaReceberBaixa` | entidade `receber:baixas` (id do título) |
| `receber` de contrato não cancelados | `ContratoSalaCobranca` | entidade `receber:cobrancas` (id do título) |
| `pagar` | `ContaPagar` | id do legado |
| `pagar` pagos | `ContaPagarBaixa` | entidade `pagar:baixas` (id do título) |
| `receber_profissionais` | `ContaReceber` com profissional | id do legado |

Pré-requisitos: `cadastros`, `catalogos`, `agenda` e `gestao-profissionais`.

- **Plano de contas** (#306): tipos D, R, A, P, C e X → `DESPESA`, `RECEITA`, `ATIVO`, `PASSIVO`, `CUSTO`
  e `APURACAO`; natureza devedora/credora (vazia fica vazia); código, nível e conta pai preservados.
  `pessoal` não migra.
- **Baixas** (decisão do dev na #178): uma baixa por título pago ou recebido, com valor pago,
  data, conta, forma, juros e desconto do próprio título. As `movimentacoes` do legado não viram
  baixa: cada clique em "pagar" gravou uma movimentação, com repetidas e juros em linha separada. No
  pagar, a diferença entre o valor pago e valor + juros − desconto fica como divergência da baixa.
- **Saldo das contas** (#310 e decisão do dev na #178): saldo de abertura = `saldo_atual` do legado −
  recebido + pago nas baixas migradas da conta. A data do saldo inicial é a da primeira baixa da
  conta. Assim o saldo do novo bate com o do legado e absorve as 16 movimentações avulsas e as
  duplicidades. Fica não confirmado até a clínica informar o saldo real. A carga confere o saldo
  final pela regra da #46 e avisa `SALDO_DIFERENTE_DO_LEGADO` se não bater.
- **Contas a receber** (#307): parcela, total, grupo (`grupo_parcela` vira `grupoParcelaId`), emissão,
  contrato e usuário da baixa. A forma é casada pelo texto, com a finalidade do título.
- **Cobranças de contrato** (decisão do dev na #178): a competência é o mês do vencimento. O primeiro
  título não cancelado de cada contrato e mês registra a cobrança, para o gerador mensal (#169) não
  cobrar de novo. Outro título do mesmo contrato e mês migra como título avulso: recusa
  `COMPETENCIA_JA_COBRADA` na cobrança e aviso `TITULO_AVULSO_DO_CONTRATO`.
- **Contas a pagar** (#308): entram `APROVADA` (o legado não tem aprovação; decisão do dev na #178).
  Os beneficiários funcionários usam os funcionários migrados aqui. Comprovante (arquivo fora do
  backup): o caminho vai nas observações da baixa, com aviso `COMPROVANTE_NAO_MIGRADO`. O
  vencimento com ano de dois dígitos (`0026`) vira 20xx, com aviso. `compra_id` fica para o
  domínio `compras-estoque`, que liga a compra ao título.
- **Receitas de profissionais** (#313): regras da seção abaixo; sem baixa, como a tela de receitas.
- **Formas de pagamento pelo texto:** "Permuta" (qualquer grafia) é a forma de sistema PERMUTA;
  "Transferência" e "Transferência Bancária" são a mesma; as demais pelo nome. Sem forma
  correspondente, o título fica sem forma, com aviso.
- `plano_conta_juros_id` (1 título a receber e 1 a pagar) não tem destino: aviso.

Códigos de recusa: `SEM_NOME`, `CODIGO_NOME_OU_TIPO_INVALIDO`, `STATUS_DESCONHECIDO`,
`PACIENTE_NAO_MIGRADO`, `PROFISSIONAL_NAO_MIGRADO`, `TITULO_NAO_MIGRADO`, `SEM_DATA_DE_BAIXA`,
`CONTRATO_NAO_MIGRADO`, `COMPETENCIA_JA_COBRADA`.

### Domínio `compras-estoque`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `compras` | `Compra` | id do legado |
| `itens_compra` | `CompraItem` | id do legado |
| `mov_estoque` | `MovimentacaoEstoque` (entradas de compra) | id do legado |
| `estoque` | `MovimentacaoEstoque` (manuais) | id do legado |
| produtos que não fecham | `MovimentacaoEstoque` de saldo inicial | entidade `produtos:saldo-inicial` (id do produto) |

Pré-requisitos: `cadastros`, `catalogos` (fornecedores e produtos) e `financeiro` (plano de contas e
títulos a pagar). Roda depois do financeiro para ligar as compras aos títulos.

- **Compras** (#303): NF, série, emissão, entrada, frete, desconto e total; `valor_produtos` não
  migra (o novo soma os itens). A forma de pagamento é casada com as formas de pagar; sem
  equivalente ("Outros", "Cartão Débito"), o texto vai para as observações, com aviso. Mesmas
  decisões do dev no contas a pagar: o arquivo da NF (fora do backup) vira caminho nas observações,
  com aviso `ARQUIVO_DA_NF_NAO_MIGRADO`, e a entrada com ano `0026` vira 2026, com aviso.
- **Estoque** (#304, [`estoque-legado-de-para.md`](../decisoes/estoque-legado-de-para.md)): entradas
  com saldo anterior/posterior e motivo do legado, ligadas à compra e ao fornecedor; manuais com
  o motivo normalizado; o que não dá para importar sem adivinhar é recusado (`QUANTIDADE_ZERO`,
  `AJUSTE_SEM_DIRECAO`). O saldo inicial (`AJUSTE`) fecha a soma com o `estoque_atual` do legado,
  que já é o `estoqueAtual` do produto (domínio `catalogos`). A carga confere o saldo de cada
  produto e avisa `ESTOQUE_DIFERENTE_DO_LEGADO` se não bater.
- **Títulos a pagar** (#308): `pagar.compra_id` liga o título migrado à compra (`UPDATE` no
  `audit_log`); o título que a clínica já ligou a outra compra não é alterado (aviso).

Códigos de recusa: `STATUS_DESCONHECIDO`, `FORNECEDOR_NAO_MIGRADO`, `COMPRA_NAO_MIGRADA`,
`PRODUTO_NAO_MIGRADO`, `QUANTIDADE_ZERO`, `AJUSTE_SEM_DIRECAO`, `MOVIMENTACAO_INVALIDA`.

### Domínio `whatsapp`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `tags` | `TagAtendimento` | id do legado (a tag com o mesmo nome no novo só é vinculada) |
| números distintos de `conversas` | `ContatoWhatsapp` | entidade `conversas:contato` (id da primeira conversa do número); o contato que já existe com o mesmo telefone só é vinculado |
| `conversas` | `ConversaWhatsapp` | id do legado |
| `conversa_tags` | `ConversaTag` | id do legado (o de-para aponta para a conversa: a tabela não tem id) |
| `mensagens` | `MensagemWhatsapp` | id do legado |
| `whatsapp_anuncio_origem` | `AnuncioOrigemWhatsapp` | id do legado (o clique com o mesmo `wa_message_id` no novo só é vinculado) |
| `regras_agente` | `AgenteRegra` | id do legado (a regra com o mesmo nome no novo só é vinculada) |

Pré-requisito: `cadastros` (pacientes e usuários). Regras em
[`whatsapp-legado-de-para.md`](../decisoes/whatsapp-legado-de-para.md) (#293).

- **Canal:** o legado não tem canais (#173). As conversas vão para o canal "Legado", criado pela
  carga sem número e desconectado.
- **Contatos:** um por número normalizado (`normalizarTelefoneWhatsapp`), com nome, foto e paciente
  da conversa mais recente que os tem. Número fora do formato brasileiro: aviso
  `TELEFONE_FORA_DO_PADRAO`.
- **Conversas:** status, atendente, última transferência, resumo do assistente e o resumo do
  anúncio mais recente (como o `AnunciosWhatsappService` grava).
- **Mensagens:** direção, autor, tipo e status pelo de-para da #293. Sem o bucket do fornecedor,
  toda mídia fica `midiaIndisponivel` (aviso `MIDIA_NAO_MIGRADA`). Placeholders (`media` e `text`
  com mídia) viram texto com mídia indisponível e `reaction` vira reação (dev, 03/12/2026). Apagada:
  o texto vai para `conteudoOriginal`. Edições: o array `edits` vai para `edicoes`; os eventos de
  edição em linhas separadas (`metadata.edicao_de`) entram na mensagem original, que passa a ter o
  texto da última edição (recusa `EDICAO_INCORPORADA`; dev, 03/12/2026). A citação de um evento
  aponta para a original.
- **Origem de anúncio** (#294): um registro por clique, ligado à conversa e à mensagem.
- **Regras do agente** (#297): modo, condição (validada pelo schema do cadastro), mensagens e
  ordem. O nome perde o acento (`nao_vender_convênio` → `nao_vender_convenio`, aviso
  `NOME_SEM_ACENTO`; dev, 03/12/2026).

Códigos de recusa: `TAG_SEM_NOME`, `STATUS_DESCONHECIDO`, `SEM_TELEFONE`, `CONVERSA_NAO_MIGRADA`,
`TAG_NAO_MIGRADA`, `REMETENTE_TIPO_OU_STATUS_DESCONHECIDO`, `EDICAO_INCORPORADA`,
`SEM_ID_EXTERNO`, `REGRA_INVALIDA`, `CONDICAO_INVALIDA`.

### Domínio `crm`

| Origem no legado | Destino | Chave de idempotência |
|---|---|---|
| `crm_opcoes` (tipo `origem`) | `OrigemCliente` | entidade `crm_opcoes:origem` (a origem com o mesmo código no novo só é vinculada) |
| `crm_opcoes` (tipo `motivo_perda`) | `MotivoPerda` | entidade `crm_opcoes:motivo_perda` (o motivo com o mesmo código no novo só é vinculado) |
| `pipelines` | `Pipeline` | id do legado (o funil com o mesmo nome no novo só é vinculado) |
| `estagios` | `EstagioPipeline` | id do legado (o estágio com o mesmo nome no funil só é vinculado) |
| `negocios` | `Negocio` | id do legado |
| `pesquisa_satisfacao` | `PesquisaNps` | id do legado |
| `mensagens_auto` | `MensagemAutomatica` | id do legado (a automação com o mesmo nome no novo só é vinculada) |
| `campanha_envios_log` | `EnvioCampanha` | id do legado (o envio do mesmo paciente no mesmo dia no novo só é vinculado) |

Pré-requisitos: `cadastros` (pacientes, usuários e profissionais), `agenda` (agendamentos) e
`prontuario` (atendimentos). Regras dos negócios em
[`negocios-legado-de-para.md`](../decisoes/negocios-legado-de-para.md) (#295).

- **Origens e motivos** (#295): lista única com as origens de cliente. O código sai do `label`
  (`gerarCodigoOrigemCliente`); a opção cujo código (gerado ou o valor do legado) já existe no novo
  só é vinculada, inclusive a origem migrada pelo `cadastros`. As novas entram no fim da lista. Os 6
  tipos de atividade não migram: a tabela `atividades` está vazia e o novo usa um enum fixo (dev,
  03/12/2026).
- **Funil:** migra visível, embora `ativo=false` no legado. Estágios na ordem do legado (posição e
  id), com o marco; a probabilidade não tem destino.
- **Negócios:** o cliente vira contato do tipo paciente. Origem e motivo pelo código da opção;
  código fora da lista (ex.: "Não informado") fica vazio, com aviso `MOTIVO_PERDA_FORA_DA_LISTA` ou
  `ORIGEM_FORA_DA_LISTA`. Datas do funil à meia-noite de São Paulo. `fechadoEm`: ganho na data do
  contrato, perdido no `updated_at`, aberto vazio.
- **Pesquisa NPS** (#296): só as respondidas (`finalizado`); as enviadas sem resposta são
  recusadas (`PESQUISA_NAO_RESPONDIDA`). A pesquisa liga ao agendamento e, quando ele virou
  atendimento sintético no `prontuario`, ao atendimento. As órfãs entram com os campos vazios.
- **Mensagem automática** (#298): só texto para pacientes. Entra no canal "Legado" (o mesmo do
  domínio `whatsapp`) e ativa como no legado, com o aviso `TROCAR_CANAL_ANTES_DO_CORTE`: troque o
  canal antes do corte, porque o canal "Legado" não envia (dev, 03/12/2026). O intervalo entre
  envios não tem campo no novo.
- **Histórico de envios** (#298): status `ENVIADO`, dia do envio em São Paulo, um por paciente por
  dia. Os repetidos no mesmo dia são recusados (`ENVIO_REPETIDO_NO_DIA`).

Códigos de recusa: `OPCAO_SEM_NOME`, `PIPELINE_SEM_NOME`, `PIPELINE_NAO_MIGRADO`,
`ESTAGIO_SEM_NOME`, `MARCO_DESCONHECIDO`, `ESTAGIO_NAO_MIGRADO`, `STATUS_DESCONHECIDO`,
`NEGOCIO_SEM_TITULO`, `PESQUISA_NAO_RESPONDIDA`, `NOTA_INVALIDA`, `MENSAGEM_AUTO_INCOMPLETA`,
`TIPO_NAO_SUPORTADO`, `DESTINO_NAO_SUPORTADO`, `FILTRO_DESCONHECIDO`, `AGENDA_INVALIDA`,
`AUTOMACAO_NAO_MIGRADA`, `PACIENTE_NAO_MIGRADO`, `SEM_DATA_ENVIO`, `ENVIO_REPETIDO_NO_DIA`.

### Domínio `configuracoes`

| Tabela do legado | Destino | Chave de idempotência |
|---|---|---|
| `horarios_funcionamento` | `HorarioFuncionamento` (+ `HorarioIntervalo`) | dia da semana da empresa: o dia já configurado no novo só é vinculado |
| `knowledge_base` | `DocumentoConhecimento` | id do legado |
| `instrucoes_extras` | `AgenteInstrucaoExtra` | título (sem diferenciar maiúsculas): se já existe no novo, só vincula |
| `agente_bypass_telefones` | `BypassAgente` | telefone: se já existe no novo, só vincula |

Pré-requisitos: `cadastros` (profissional do documento) e a empresa cadastrada (Minha Empresa); sem
empresa, a carga do horário para (`EMPRESA_INEXISTENTE`).

- **Horário de funcionamento:** o legado guarda até dois turnos por dia; o novo, abertura,
  fechamento e pausas. Abre no início do 1º turno e fecha no fim do último; o vão entre os turnos
  vira a pausa, e turnos encostados (12:00–13:00 logo depois de 08:00–12:00) viram um expediente
  só. Dia inativo vira fechado. O dia da semana é igual nos dois (0 = domingo … 6 = sábado).
  Segundo turno invertido ou incompleto é ignorado (avisos `SEGUNDO_TURNO_IGNORADO`,
  `SEGUNDO_TURNO_INCOMPLETO`); sobreposto, aviso `TURNOS_SOBREPOSTOS`.
- **Base de conhecimento:** o código da categoria vira o rótulo do novo (`orientacao` → "Orientação",
  `geral` → "Geral"…); desconhecida vira "Geral" (aviso `CATEGORIA_DESCONHECIDA`). O ativo entra
  indexado na data da última gravação (a IA do novo lê só os indexados); o inativo entra excluído.
  O `embedding` do legado não migra (vazio nos 11). Profissional sem de-para: documento geral, aviso
  `PROFISSIONAL_NAO_MIGRADO`.
- **Instruções extras:** `conteudo` vira `descricao`, com as quebras de linha; `ordem` não migra (0
  nas 4).
- **Bypass:** telefone com DDI (`normalizarTelefoneWhatsapp`, a regra do cadastro); nome e cargo
  vazios viram nulos.

Códigos de recusa: `HORARIO_INVALIDO`, `SEM_TITULO`, `SEM_CONTEUDO`, `TELEFONE_INVALIDO`.

### Tabelas do legado sem carga

Conferido no backup de 30/11/2026: toda tabela com dados do tenant 8 entra em algum domínio, menos
estas.

| Tabela | Linhas | Motivo |
|---|---|---|
| `movimentacoes` | 236 | Viram as baixas e o saldo de abertura das contas (domínio `financeiro`). |
| `tenants`, `planos`, `modulos`, `plano_modulos` | 1, 5, 18, 57 | Controle de assinatura do DrIntelli, não são dados da clínica. |
| `doencas_autoimunes_catalogo` | 20 | Catálogo global do DrIntelli (sem tenant); o novo não tem esse cadastro. |
| `creditos_paciente`, `extrato_creditos` | 1, 1 | O novo não tem crédito do paciente. |
| `agente_escalacoes` | 1 | O novo não guarda o histórico de escalações do agente. |

## Tabela de-para `migracao_legado_ids`

| Coluna | Conteúdo |
|---|---|
| `entidade` | tabela legada (ex.: `agendamentos`); é o que as FKs do legado referenciam |
| `legado_id` | id do legado, `bigint` (algumas tabelas, como `audit_log` e `uso_ia`, usam id bigint) |
| `novo_modelo` | delegate do Prisma que recebeu o registro (ex.: `agendamento`) |
| `novo_id` | uuid do registro no sistema novo |
| `migrado_em` | última carga do registro |

Único por `(entidade, legado_id)`. Uma só tabela, em vez de `legado_id` em cada model: não altera os
módulos e cada módulo continua sem acessar tabelas de outro. A tabela é mantida depois do corte, para
rastreio. SQL para produção: [`20261130232136_criar_migracao_legado_ids.sql`](20261130232136_criar_migracao_legado_ids.sql)
(o mesmo da migration do Prisma).

Só o tenant 8 tem dados no legado, então o de-para não guarda tenant. Fora do escopo do helper:
`grupo_parcela` (uuid de `receber`/`pagar`, chave de agrupamento de parcelas) e as tabelas sem coluna
`id` (`integracoes_globais`, `scheduler_jobs`, `schema_migrations`); cada card de domínio decide.

## Helper (`apps/api/src/common/migracao-legado`)

```ts
const ENTIDADES: EntidadeLegado[] = [
  { nome: 'pacientes', modelo: 'paciente', dependeDe: ['origens'] },
  { nome: 'origens', modelo: 'origemCliente' },
];

const relatorio = await migracao.executar(
  { entidades: ENTIDADES, dryRun: true, contagensLegado: { origens: 2, pacientes: 3 } },
  async (ctx, ordem) => {
    // `ordem` já respeita as dependências: origens antes de pacientes.
    await ctx.upsertPorLegadoId('pacientes', linha.id, {
      nome: linha.nome,
      origemClienteId: await ctx.resolverNovoIdOpcional('origens', linha.origem_id),
      createdAt: converterTimestampLegado(linha.created_at),
    });
  },
);
```

- `upsertPorLegadoId`: cria na primeira vez e atualiza o mesmo registro nas seguintes (reexecutar não duplica).
- `resolverNovoId` / `resolverNovoIdOpcional`: uuid novo a partir do id legado; erro se o pai ainda não foi carregado.
- `executar` roda tudo numa transação. Com `dryRun: true`, ou se a carga lançar erro, nada é gravado.
- Relatório: contagens (criados e atualizados) por entidade, reconciliação legado × novo e avisos
  (`conferirData` avisa quando a data está fora de 2000 até hoje + 5 anos, como os agendamentos de
  1968 e 1981 do legado; não interrompe a carga).
- `created_at`/`updated_at` originais: passe `createdAt`/`updatedAt` em `dados`; o Prisma aceita o valor
  informado mesmo com `@default(now())` e `@updatedAt`.

## Datas

As 273 colunas `timestamp without time zone` do legado estão em **hora local de São Paulo** (confirmado
pelo dev; os horários de agenda e de criação concentram-se entre 8h e 18h). `converterTimestampLegado`
as converte para UTC, igual ao `AT TIME ZONE 'America/Sao_Paulo'` do Postgres, inclusive no horário de
verão (extinto em 2019): hora repetida na volta do verão vale a segunda ocorrência (-03:00), e hora
inexistente no início do verão usa o deslocamento anterior. `converterDataLegado` mantém o dia das
colunas `date`; as 23 colunas `timestamptz` já são instantes (`new Date(valor)`).

Leia os `timestamp`/`date` do legado como texto (ou `Date` em UTC): o `Date` criado no fuso do processo
já embute um deslocamento.

## Receita de profissionais (`receber_profissionais`, issue #313)

Destino: `ContaReceber` com `profissionalId` (aparece em Receita Profissionais), uma linha por
recebimento. Campos novos usados pela carga da #178:

| Legado | Novo |
|---|---|
| `agendamento_id` | `agendamentoId` (de-para de `agendamentos`) |
| `status` `recebido` / `estornado` | `RECEBIDO` / `ESTORNADO` (`estornadoEm` e `motivoEstorno` vêm de `observacoes` e da data do estorno) |
| `usuario_pagamento_id` | `usuarioBaixaId` |
| `comprovante_url` | `comprovanteUrl` (1 linha, caminho `/uploads/comprovantes/...`; só vira link se for `http(s)` ou começar com `/`) |
| `data_emissao`, `data_vencimento`, `data_recebimento` | `dataEmissao`, `dataVencimento`, `dataRecebimento` |
| `valor`, `valor_recebido` | `valor` (são iguais nos 78) |
| `forma_pagamento` (texto) | `formaPagamentoId`: `Voucher` (script [`20261201200000_forma_pagamento_voucher.sql`](20261201200000_forma_pagamento_voucher.sql)); `PERMUTA` e `Permuta` viram a forma de sistema PERMUTA; `Transferência Bancária` vira Transferência |

O estorno do legado não gera crédito do paciente no novo sistema (decisão do dev na #313): só o
registro do estorno. Os 3 estornos têm motivos distintos na observação (exclusão do atendimento e
cancelamento do agendamento).
