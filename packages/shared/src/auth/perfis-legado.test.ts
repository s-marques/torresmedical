import { describe, expect, it } from 'vitest';
import { TELAS } from '../menu/menu';
import { isPermissao } from './permissoes';
import {
  EQUIVALENCIA_PERFIL_LEGADO,
  PAGINAS_PERFIL_LEGADO,
  PERFIS_LEGADO_PERSONALIZADOS,
  rotasDoLegado,
  telaDaRotaLegado,
  type PerfilLegado,
} from './perfis-legado';
import { PERFIL_ADMINISTRADOR, PERFIS_PADRAO, permissoesDoPerfilPadrao } from './perfis-padrao';

const TODOS_OS_PERFIS = [...PERFIS_PADRAO, ...PERFIS_LEGADO_PERSONALIZADOS];
const LEGADOS = Object.keys(PAGINAS_PERFIL_LEGADO) as PerfilLegado[];

/** Rotas do legado cuja tela o perfil novo equivalente não deixa ver. */
function rotasSemAcesso(legado: PerfilLegado): string[] {
  const perfil = TODOS_OS_PERFIS.find(
    (p) => p.nome === EQUIVALENCIA_PERFIL_LEGADO[legado].perfilNovo,
  )!;
  const permissoes = new Set<string>(permissoesDoPerfilPadrao(perfil));
  return PAGINAS_PERFIL_LEGADO[legado].filter(
    (rota) => !permissoes.has(`${telaDaRotaLegado(rota)}.ver`),
  );
}

describe('perfis do legado (issue #300)', () => {
  it('as 60 rotas distintas do legado têm tela no novo', () => {
    const rotas = rotasDoLegado();
    expect(rotas).toHaveLength(60);
    expect(rotas.filter((rota) => telaDaRotaLegado(rota) === undefined)).toEqual([]);
    expect(telaDaRotaLegado('/ ')).toBe('painel.painel');
  });

  it('cada perfil do legado tem um equivalente existente no novo', () => {
    const nomes = TODOS_OS_PERFIS.map((perfil) => perfil.nome);
    expect(Object.keys(EQUIVALENCIA_PERFIL_LEGADO).sort()).toEqual([...LEGADOS].sort());
    for (const legado of LEGADOS) {
      expect(nomes).toContain(EQUIVALENCIA_PERFIL_LEGADO[legado].perfilNovo);
    }
  });

  it('só os 3 perfis com usuários viram perfil personalizado', () => {
    expect(PERFIS_LEGADO_PERSONALIZADOS.map((p) => p.nome)).toEqual([
      'Assistente Administrativo',
      'CEO Locatário',
      'Marketing',
    ]);
    const nomesPadrao = PERFIS_PADRAO.map((p) => p.nome);
    for (const perfil of PERFIS_LEGADO_PERSONALIZADOS)
      expect(nomesPadrao).not.toContain(perfil.nome);
  });

  it('os perfis personalizados só concedem permissões do catálogo, sem repetição', () => {
    for (const perfil of PERFIS_LEGADO_PERSONALIZADOS) {
      const permissoes = permissoesDoPerfilPadrao(perfil);
      expect(permissoes.every((permissao) => isPermissao(permissao))).toBe(true);
      expect(new Set(permissoes).size).toBe(permissoes.length);
    }
  });

  it('os perfis personalizados não concedem exclusão nem permissões extras', () => {
    for (const perfil of PERFIS_LEGADO_PERSONALIZADOS) {
      expect(permissoesDoPerfilPadrao(perfil).filter((p) => p.endsWith('.excluir'))).toEqual([]);
      expect(perfil.extras).toEqual([]);
    }
  });

  it.each(['Polinny (Assistente ADM)', 'CEO Locatário', 'Marketing'] as const)(
    '%s vê exatamente as telas do legado',
    (legado) => {
      const perfil = PERFIS_LEGADO_PERSONALIZADOS.find(
        (p) => p.nome === EQUIVALENCIA_PERFIL_LEGADO[legado].perfilNovo,
      )!;
      const esperadas = new Set(PAGINAS_PERFIL_LEGADO[legado].map((r) => telaDaRotaLegado(r)));
      expect(new Set(Object.keys(perfil.telas))).toEqual(esperadas);
      expect(rotasSemAcesso(legado)).toEqual([]);
    },
  );

  it.each(['Administrador', 'Médico / Profissional'] as const)(
    '%s: o equivalente vê todas as telas do legado',
    (legado) => {
      expect(rotasSemAcesso(legado)).toEqual([]);
    },
  );

  it('o Administrador do novo é o Administrador do legado', () => {
    expect(EQUIVALENCIA_PERFIL_LEGADO.Administrador.perfilNovo).toBe(PERFIL_ADMINISTRADOR);
  });

  it('as rotas do legado sem acesso no equivalente aproximado ficam registradas', () => {
    const lacunas = Object.fromEntries(
      LEGADOS.filter((legado) => EQUIVALENCIA_PERFIL_LEGADO[legado].aproximado).map((legado) => [
        legado,
        rotasSemAcesso(legado),
      ]),
    );
    // Sem usuários: as diferenças ficam documentadas, não migram ninguém.
    expect(lacunas).toEqual({
      'Comercial / Recepção': ['/confirmacoes'],
      'Compras / Estoque': ['/baixa-insumos', '/lotes'],
      'Regulatório / RT': [],
      Atendente: ['/compras', '/fornecedores', '/crm'],
    });
  });

  it('o catálogo de telas cobre o mapeamento', () => {
    const ids = new Set(TELAS.map((tela) => tela.id));
    for (const rota of rotasDoLegado()) expect(ids.has(telaDaRotaLegado(rota)!)).toBe(true);
  });
});
