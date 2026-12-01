# Profissionais do legado: regras de de-para (issue #311)

Regras para o script de migração (issue #178). O código está em
`packages/shared/src/schemas/gestao-profissionais/profissional-legado.ts`, com testes.
O legado tem 23 profissionais na tabela `profissionais`. As regras foram conferidas contra esses
23 registros (leitura direta do banco do legado).

| Campo do legado | Regra no novo sistema | Função |
|---|---|---|
| `registro_profissional` | Mantido inteiro em `registro`. A sigla do conselho, em qualquer posição do texto ("CRM-MT 2187", "15995 CRN MT"), define `profissao`: CRM → MEDICO, CRN → NUTRICIONISTA, CRBM → BIOMEDICO, CRP → PSICOLOGO, CREFITO → FISIOTERAPEUTA. Sem conselho conhecido ou vazio → OUTRA. | `interpretarRegistroLegado` |
| `especialidade` | Busca em `Especialidade` pelo nome, sem diferenciar maiúsculas (o legado tem "Médico de Família" duplicado); cria se não existir. | `resolverEspecialidadeLegado` |
| `especialidade = '__outro__'` | Sem especialidade (`especialidadeId` nulo). No legado o texto de `outras_especialidades` é uma lista de termos ("locação, aluguel, contrato"), não um nome. | `resolverEspecialidadeLegado` |
| `outras_especialidades` | Sempre preservado em `outrasEspecialidades`. | `resolverEspecialidadeLegado` |
| `estado_civil` | "Solteiro(a)", "Casado(a)", "Divorciado(a)", "União Estável" → enum. Nulo continua nulo. | `mapearEstadoCivilLegado` |
| `cor` (hex) | Chave da paleta de 9 cores com a menor distância de cor (RGB). Hex da paleta dá a própria cor. Vazio ou inválido → `azul`. O schema e a API não mudam. | `mapearCorLegado` |

No legado, seis dos sete hex já estão na paleta. Só `#06b6d4` vira `turquesa`.

## Para o script do #178

- `registro_profissional` pode trazer o RQE junto ("CRM - MT 5682 / RQE 3132"). O novo sistema
  guarda o RQE na tabela `ProfissionalRqe`, por especialidade; o script precisa separar esse número.
- O `registro` é mantido inteiro, então nada se perde se o RQE não for separado.

## Campos descartados

Sem dados ou constantes nas 23 linhas, sem correspondente no novo sistema
(lista em `PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS`):
`tipo_pessoa` ('PF'), `tipo_escala` ('semanal'), `classe_estrategica` ('B'), dados de pessoa
jurídica (`razao_social`, `nome_fantasia`, `inscricao_municipal`, endereço, telefone e e-mail da
empresa), `conjuge_*`, `medico_*` e `unidade_id`. `estrategico` fica `false` e a classificação é
calculada pelo sistema. `comissao_percentual` (uma linha, valor 0) migra como veio. O certificado A1
está no card #280.

## Confirmações do dev

Decisões confirmadas na issue #311: cor convertida para a paleta (sem hex livre), campos sem dados
descartados, `profissao` OUTRA quando não há conselho reconhecido e entrega só do de-para (o script
é do #178). Depois de conferir o legado, o dev confirmou que `__outro__` fica sem especialidade, com
o texto em `outrasEspecialidades`.
