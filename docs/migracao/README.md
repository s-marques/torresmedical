# Migração de dados do legado (DrIntelli)

Base da migração idempotente da issue #178. Origem: issue #299. O script de carga dos dados de cada
domínio é da #178; aqui ficam o de-para de ids, o helper de datas e o relatório de reconciliação.

## Como rodar (#178)

A carga lê o banco do legado (restaurado do backup) e grava no banco do sistema novo, um **domínio**
por vez, numa transação: erro no meio desfaz o domínio inteiro.

```bash
cd apps/api
export DATABASE_URL=postgresql://...          # banco do sistema novo (homologação primeiro)
export LEGADO_DATABASE_URL=postgresql://...   # banco do legado (só leitura)
pnpm migracao:legado --dominio cadastros --dry-run   # executa e desfaz: só o relatório
pnpm migracao:legado --dominio cadastros             # grava
```

| Opção | Padrão | Uso |
|---|---|---|
| `--dominio` | (obrigatório) | `cadastros` (os próximos domínios entram nas próximas entregas da #178) |
| `--dry-run` | desligado | executa tudo e desfaz no fim |
| `--saida` | `migracao-relatorios` | pasta do relatório (no `.gitignore`) |
| `--tenant` | `LEGADO_TENANT_ID` ou `8` | tenant do legado (só o 8 tem dados) |

- **Somente leitura no legado:** a sessão abre com `default_transaction_read_only=on`.
- **Ordem:** pré-requisitos no sistema novo: migrations aplicadas (inclusive os perfis do legado da
  #300) e a empresa cadastrada (Minha Empresa); sem empresa, a carga de usuários para.
- **Relatório** (em `--saida`): `<data>-<dominio>.json` (contagens, reconciliação, recusas e avisos),
  `-recusas.csv` e `-avisos.csv`. Só ids do legado e códigos: nenhum dado pessoal. A reconciliação
  traz, por entidade, `legado`, `novo` (de-para), `recusados` e `naoExplicado` (`legado − novo −
  recusados`, que deve ser 0; se não for, o comando sai com código 2).
- **Auditoria:** cada criação e alteração grava o `audit_log` com o usuário `system`.
- **Reexecutar** não duplica: o registro sem mudança é contado como `inalterados` e não é regravado
  nem auditado de novo; o que mudou no legado é atualizado (`UPDATE` no `audit_log`).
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
