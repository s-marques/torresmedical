-- Tela Busca Inteligente (issue #59): os perfis que já viam a tela passam ao nível "T" (todas as
-- ações), para poder perguntar (criar) e excluir as próprias conversas. Idempotente; só acrescenta.
INSERT INTO "perfis_permissoes" ("perfil_id", "permissao")
SELECT p."id", v."permissao"
FROM "perfis" p
JOIN (VALUES
  ('Gerência', 'painel.busca-inteligente.criar'),
  ('Gerência', 'painel.busca-inteligente.editar'),
  ('Gerência', 'painel.busca-inteligente.excluir'),
  ('Gerência', 'painel.busca-inteligente.exportar'),
  ('Recepção', 'painel.busca-inteligente.criar'),
  ('Recepção', 'painel.busca-inteligente.editar'),
  ('Recepção', 'painel.busca-inteligente.excluir'),
  ('Recepção', 'painel.busca-inteligente.exportar'),
  ('Médico', 'painel.busca-inteligente.criar'),
  ('Médico', 'painel.busca-inteligente.editar'),
  ('Médico', 'painel.busca-inteligente.excluir'),
  ('Médico', 'painel.busca-inteligente.exportar'),
  ('Comercial', 'painel.busca-inteligente.criar'),
  ('Comercial', 'painel.busca-inteligente.editar'),
  ('Comercial', 'painel.busca-inteligente.excluir'),
  ('Comercial', 'painel.busca-inteligente.exportar')
) AS v("nome", "permissao") ON v."nome" = p."nome"
WHERE p."padrao" = true
ON CONFLICT DO NOTHING;
