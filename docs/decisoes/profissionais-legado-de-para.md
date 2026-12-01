# Profissionais do legado: regras de de-para (issue #311)

Regras para o script de migração (issue #178). O código está em
`packages/shared/src/schemas/gestao-profissionais/profissional-legado.ts`, com testes.
O legado tem 23 profissionais na tabela `profissionais`.

| Campo do legado | Regra no novo sistema | Função |
|---|---|---|
| `registro_profissional` | Mantido inteiro em `registro`. O prefixo do conselho define `profissao`: CRM → MEDICO, CRN → NUTRICIONISTA, CRBM → BIOMEDICO, CRP → PSICOLOGO, CREFITO → FISIOTERAPEUTA. Sem prefixo, vazio ou conselho não mapeado → OUTRA. | `interpretarRegistroLegado` |
| `especialidade` | Busca em `Especialidade` pelo nome; cria se não existir. | `resolverEspecialidadeLegado` |
| `especialidade = '__outro__'` | A especialidade passa a ser o texto de `outras_especialidades` (criada se não existir). | `resolverEspecialidadeLegado` |
| `outras_especialidades` | Sempre preservado em `outrasEspecialidades`. | `resolverEspecialidadeLegado` |
| `estado_civil` | "Solteiro(a)", "Casado(a)", "Divorciado(a)", "União Estável" → enum. Nulo continua nulo. | `mapearEstadoCivilLegado` |
| `cor` (hex) | Chave da paleta de 9 cores com a menor distância de cor (RGB). Hex da paleta dá a própria cor. Vazio ou inválido → `azul`. O schema e a API não mudam. | `mapearCorLegado` |

## Campos descartados

Sem dados ou constantes nas 23 linhas, sem correspondente no novo sistema
(lista em `PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS`):
`tipo_pessoa` ('PF'), `tipo_escala` ('semanal'), `classe_estrategica` ('B'), dados de pessoa
jurídica (`razao_social`, `nome_fantasia`, `inscricao_municipal`, endereço, telefone e e-mail da
empresa), `conjuge_*`, `medico_*` e `unidade_id`. `estrategico` fica `false` e a classificação é
calculada pelo sistema. `comissao_percentual` (uma linha, valor 0) migra como veio. O certificado A1
está no card #280.

## Confirmações do dev

Decisões confirmadas na issue #311: cor convertida para a paleta (sem hex livre), `__outro__` vira
a especialidade real, campos sem dados descartados, `profissao` OUTRA quando não há conselho
reconhecido e entrega só do de-para (o script é do #178).

Os valores exatos do legado (os 7 hex, os 4 registros sem prefixo) não foram conferidos no banco,
que não estava acessível na implementação. O #178 deve revisar o resultado do de-para sobre os 23 registros.
