import { ACAO_VER, TELAS, permissaoDaPagina, type TelaId } from '@torres/shared';

/** Ações além de "ver" que o perfil concede por página (issue #370). */
export const ACOES_DA_PAGINA = ['criar', 'editar', 'excluir', 'exportar'] as const;
export type AcaoDaPagina = (typeof ACOES_DA_PAGINA)[number];

export const permissaoDaAcao = (tela: string, acao: AcaoDaPagina | typeof ACAO_VER): string =>
  `${tela}.${acao}`;

const TODAS_AS_ACOES_DA_TELA = (tela: string): string[] => [
  permissaoDaPagina(tela as TelaId),
  ...ACOES_DA_PAGINA.map((acao) => permissaoDaAcao(tela, acao)),
];

const unicas = (permissoes: readonly string[]): string[] => [...new Set(permissoes)];

/** Retira de `permissoes` as ações (e o ver) das telas indicadas. */
function semAsTelas(permissoes: readonly string[], telas: readonly string[]): string[] {
  const alvo = new Set(telas.flatMap(TODAS_AS_ACOES_DA_TELA));
  return permissoes.filter((permissao) => !alvo.has(permissao));
}

/** Marcar "Ver" libera a página; desmarcar retira também as ações dela. */
export function alternarVer(
  permissoes: readonly string[],
  tela: string,
  marcado: boolean,
): string[] {
  return marcado
    ? unicas([...permissoes, permissaoDaPagina(tela as TelaId)])
    : semAsTelas(permissoes, [tela]);
}

/** Marcar uma ação libera também o "Ver" da página, que é pré-requisito. */
export function alternarAcao(
  permissoes: readonly string[],
  tela: string,
  acao: AcaoDaPagina,
  marcado: boolean,
): string[] {
  const permissao = permissaoDaAcao(tela, acao);
  return marcado
    ? unicas([...permissoes, permissaoDaPagina(tela as TelaId), permissao])
    : permissoes.filter((atual) => atual !== permissao);
}

export type NivelDaPagina = 'nenhum' | 'ver' | 'tudo';

/** Define o acesso de várias páginas de uma vez: nenhum, só ver, ou ver e todas as ações. */
export function definirNivel(
  permissoes: readonly string[],
  telas: readonly string[],
  nivel: NivelDaPagina,
): string[] {
  const base = semAsTelas(permissoes, telas);
  if (nivel === 'nenhum') return base;
  const concedidas = telas.flatMap((tela) =>
    nivel === 'tudo' ? TODAS_AS_ACOES_DA_TELA(tela) : [permissaoDaPagina(tela as TelaId)],
  );
  return unicas([...base, ...concedidas]);
}

export const TODAS_AS_PAGINAS: readonly string[] = TELAS.map((tela) => tela.id);

/** Quantidade de páginas liberadas (com "Ver"). */
export function contarPaginas(permissoes: readonly string[]): number {
  const marcadas = new Set(permissoes);
  return TELAS.filter((tela) => marcadas.has(permissaoDaPagina(tela.id))).length;
}
