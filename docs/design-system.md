# Design system – Torres Medical

Direção: **clínica sóbria**. Mantém a identidade do logo (grafite, dourado e neutros quentes) já
implementada em `apps/web/src/index.css`. Sem biblioteca nova e sem troca de paleta.

Este documento vale para telas novas e alteradas. Cada regra é marcada como:

- **Vigente:** o código já faz assim.
- **Meta:** ainda não faz; entra pelos itens do plano de melhoria, um PR por vez.

Os valores de cor moram em `index.css`. Se este documento e o CSS divergirem, o CSS é a referência
do valor e este documento, da regra de uso.

## Princípios

1. Dado antes de decoração.
2. Uma ação primária por tela.
3. O mesmo padrão em todos os módulos.
4. Nada fica escondido sem outro caminho para chegar.

## Cor

| Uso | Token | Situação |
|---|---|---|
| Marca (logo) | `--marca-ouro`, `--marca-grafite` | Vigente |
| Ação primária, item de menu ativo e foco | `--primary`, `--sidebar-primary`, `--ring` | Vigente |
| Fundo, texto, superfície | `--background`, `--foreground`, `--card`, `--popover` | Vigente |
| Texto de apoio | `--muted-foreground` | Vigente |
| Destrutivo | `--destructive` | Vigente |
| Sucesso, alerta, informação | `--success`, `--warning`, `--info` | **Meta**: hoje o `StatusBadge` usa cores do Tailwind |

Regras:

- **Meta:** não usar cor crua do Tailwind (`emerald-700`, `red-50`) em tela; usar token.
- **Vigente:** status sempre tem texto, nunca só cor. Use `StatusBadge` com o `tom`.
- **Meta:** texto comum com contraste mínimo de 4,5:1 nos dois temas.

### Contraste medido

Calculado a partir dos valores do `index.css` (conversão de OKLCH para sRGB).

| Par | Claro | Escuro |
|---|---|---|
| Texto sobre o fundo | 14,86 | 16,44 |
| Texto de apoio sobre o fundo | 5,71 | 7,45 |
| Texto do botão primário (cor Torres) | 4,75 | 8,04 |
| Primária como texto sobre `--accent` | **4,22** | 6,26 |

Nos esquemas de cores escolhidos em Configurações, o texto do botão primário fica abaixo de 4,5:1
em três casos: **rosa** no claro (4,42), **laranja** no claro (3,49) e **violeta** no escuro (4,11).
Ajustar esses tons é **meta**.

## Tipografia

Fonte do sistema. Números em valores e horas com `tabular-nums` e alinhados à direita: **vigente** nos relatórios, **meta** nas demais telas.

| Nível | Tamanho / peso | Classes | Situação |
|---|---|---|---|
| Título da tela | 24 px / 600 | `text-2xl font-semibold tracking-tight` (`PageHeader`) | Vigente |
| Seção | 16 px / 600 | `text-base font-semibold` | Meta |
| Corpo | 14 px / 400 | `text-sm` | Vigente |
| Apoio | 12 px (mínimo) | `text-xs` | Meta: há textos menores em algumas telas |

## Espaçamento, densidade e superfícies

- Escala: 4, 8, 12, 16, 24 e 32 px. Entre blocos, 24; dentro do bloco, 16. **Meta.**
- Densidade: compacto (87,5%), confortável (100%, padrão) e espaçoso (112,5%), pela fonte base. **Vigente.**
  Como as medidas usam `rem`, não fixe tamanhos em px nos componentes.
- Raio base de 10 px (`--radius`). **Vigente.**
- Borda separa conteúdo; sombra só em camada flutuante. Sem card dentro de card. **Meta.**

## Ícones

Lucide, 16 px (o `Button` já aplica). Botão só com ícone sempre tem `aria-label`. Ícone decorativo
leva `aria-hidden`.

## Componentes

Use os de `components/shared` (CLAUDE.md, seção 3). Não recrie grid, formulário ou modal numa tela.

| Necessidade | Componente |
|---|---|
| Cabeçalho da tela, breadcrumb e ações | `PageHeader` |
| Listagem | `DataGrid` |
| Formulário | `FormLayout` + `FormField` |
| Criar, editar, detalhar | `Modal` (`sm`, `md`, `lg`, `xl`) |
| Ação destrutiva | `ConfirmDialog` |
| Status | `StatusBadge`, `StatusAtivo` |
| Lista ou painel sem dados | `EmptyState` |
| Relatórios | `ReportPage` |

Toast é só para informar resultado; decisão do usuário vai em diálogo.

## Estados

Toda tela e todo componente interativo tratam: hover, foco visível (anel de 3 px), carregando,
desabilitado, vazio (com ação, quando houver), erro (com tentar de novo) e sem permissão.

## Tabelas

- Busca, chips de status, filtros, "Colunas", ordenação, paginação no servidor e "Exportar". **Vigente.**
- Coluna de ações sempre visível, fixa à direita. **Meta.**
- Texto longo com largura limitada e conteúdo completo acessível. **Meta.**

## Formulários

- Rótulo, marcação de obrigatório, erro por campo e erro geral do servidor. **Vigente.**
- Campos agrupados por contexto, com subtítulo; 2 colunas no desktop. **Meta.**
- Rodapé com as ações sempre visível. No `Modal`, use a propriedade `rodape`. **Vigente.**

## Navegação

- Menu lateral e breadcrumb por tela. **Vigente.**
- Aba sublinhada para navegar; controle segmentado só para filtrar. **Meta.**
- Título da aba do navegador com o nome da tela. **Meta.**

## Responsividade

- Abaixo de 768 px, o `DataGrid` vira cartões e os botões têm alvo de 40 px. **Vigente.**
- Conferir cada tela em 390, 1024 e 1440 px, nos temas claro e escuro.

## Movimento

- 150 a 200 ms, `ease-out`, apenas `transform` e `opacity`. **Meta.**
- Nada de animação em ação feita pelo teclado. **Meta.**
- Respeitar `prefers-reduced-motion`, sem parar os indicadores de carregamento. **Meta.**
- Nomear as propriedades da transição; o `Button` ainda usa `transition-all`. **Meta.**

## Idiomas

Nenhum texto fixo em tela: tudo passa por `t()` em pt-BR, inglês e espanhol (CLAUDE.md, seção 3).
Isso inclui títulos de coluna e `aria-label`. **Meta** para os cabeçalhos que ainda estão fixos.
