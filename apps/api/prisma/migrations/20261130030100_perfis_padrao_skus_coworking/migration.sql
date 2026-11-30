-- Tela Catálogo do Coworking (issue #169): permissões "compras-estoque.skus-coworking.*" para os
-- perfis padrão. Administrador: tudo. Gerência: ver e exportar. Financeiro e Comercial: ver.
-- Idempotente; só acrescenta.
INSERT INTO "perfis_permissoes" ("perfil_id", "permissao")
SELECT p."id", v."permissao"
FROM "perfis" p
JOIN (VALUES
  ('Administrador', 'compras-estoque.skus-coworking.ver'),
  ('Administrador', 'compras-estoque.skus-coworking.criar'),
  ('Administrador', 'compras-estoque.skus-coworking.editar'),
  ('Administrador', 'compras-estoque.skus-coworking.excluir'),
  ('Administrador', 'compras-estoque.skus-coworking.exportar'),
  ('Gerência', 'compras-estoque.skus-coworking.ver'),
  ('Gerência', 'compras-estoque.skus-coworking.exportar'),
  ('Financeiro', 'compras-estoque.skus-coworking.ver'),
  ('Comercial', 'compras-estoque.skus-coworking.ver')
) AS v("nome", "permissao") ON v."nome" = p."nome"
WHERE p."padrao" = true
ON CONFLICT DO NOTHING;
