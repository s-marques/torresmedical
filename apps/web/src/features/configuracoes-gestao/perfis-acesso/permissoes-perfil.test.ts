import { describe, expect, it } from 'vitest';
import {
  alternarAcao,
  alternarVer,
  contarPaginas,
  definirNivel,
  TODAS_AS_PAGINAS,
} from './permissoes-perfil';

const AGENDA = 'comercial-atendimento.agenda';

describe('permissoes-perfil', () => {
  it('alternarVer: marcar libera a página; desmarcar retira também as ações dela', () => {
    expect(alternarVer([], AGENDA, true)).toEqual([`${AGENDA}.ver`]);
    expect(
      alternarVer([`${AGENDA}.ver`, `${AGENDA}.editar`, 'painel.painel.ver'], AGENDA, false),
    ).toEqual(['painel.painel.ver']);
  });

  it('alternarAcao: marcar uma ação marca o Ver da página; desmarcar mantém o Ver', () => {
    const marcado = alternarAcao([], AGENDA, 'editar', true);
    expect(marcado).toEqual([`${AGENDA}.ver`, `${AGENDA}.editar`]);
    expect(alternarAcao(marcado, AGENDA, 'editar', false)).toEqual([`${AGENDA}.ver`]);
  });

  it('definirNivel: nenhum, somente ver e acesso total, sem mexer nas outras páginas', () => {
    const base = ['painel.painel.ver', 'consultorio-assistencial.prontuarios.assinar'];
    expect(definirNivel(base, [AGENDA], 'tudo').sort()).toEqual(
      [
        ...base,
        `${AGENDA}.ver`,
        `${AGENDA}.criar`,
        `${AGENDA}.editar`,
        `${AGENDA}.excluir`,
        `${AGENDA}.exportar`,
      ].sort(),
    );
    expect(definirNivel([...base, `${AGENDA}.editar`], [AGENDA], 'ver')).toEqual([
      ...base,
      `${AGENDA}.ver`,
    ]);
    expect(definirNivel([...base, `${AGENDA}.ver`], [AGENDA], 'nenhum')).toEqual(base);
  });

  it('contarPaginas: conta só as páginas com Ver, não as extras nem as ações soltas', () => {
    expect(
      contarPaginas([
        'painel.painel.ver',
        `${AGENDA}.editar`,
        'consultorio-assistencial.prontuarios-acessos.ver',
      ]),
    ).toBe(1);
    expect(TODAS_AS_PAGINAS).toContain(AGENDA);
  });
});
