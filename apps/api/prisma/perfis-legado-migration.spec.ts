import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PERFIS_LEGADO_PERSONALIZADOS,
  PERFIS_PADRAO,
  permissoesDoPerfilPadrao,
} from '@torres/shared';

/**
 * Garante que a migration `perfis_legado` (issue #300) segue a definição de `packages/shared`
 * e que cria só perfis personalizados (nunca padrão, nunca nomes dos perfis padrão).
 */
const sql = readFileSync(
  join(__dirname, 'migrations', '20261201000000_perfis_legado', 'migration.sql'),
  'utf8',
);
const PARES = /^\s*\('([^']+)', '([^']+)'\),?$/gm;

function permissoesNoSql(): Map<string, string[]> {
  const porPerfil = new Map<string, string[]>();
  const bloco = sql.slice(sql.indexOf('INSERT INTO "perfis_permissoes"'));
  for (const [, perfil = '', permissao = ''] of bloco.matchAll(PARES)) {
    porPerfil.set(perfil, [...(porPerfil.get(perfil) ?? []), permissao]);
  }
  return porPerfil;
}

describe('migration perfis_legado', () => {
  const noSql = permissoesNoSql();

  it('cria os 3 perfis personalizados', () => {
    expect([...noSql.keys()].sort()).toEqual(
      PERFIS_LEGADO_PERSONALIZADOS.map((p) => p.nome).sort(),
    );
  });

  it.each(PERFIS_LEGADO_PERSONALIZADOS)(
    '$nome: as permissões do SQL são as da definição',
    (perfil) => {
      expect((noSql.get(perfil.nome) ?? []).sort()).toEqual(
        permissoesDoPerfilPadrao(perfil).sort(),
      );
    },
  );

  it('não é padrão, não sobrescreve perfil existente e só dá permissão ao perfil criado', () => {
    expect(sql).toContain('false, now()');
    expect(sql).toContain('ON CONFLICT ("nome") DO NOTHING');
    expect(sql).toContain('FROM novos n');
  });

  it('não repete o nome de um perfil padrão', () => {
    const padrao = PERFIS_PADRAO.map((p) => p.nome);
    for (const nome of noSql.keys()) expect(padrao).not.toContain(nome);
  });
});
