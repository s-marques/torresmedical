-- Visão Geral do CRM (issue #426): permissões "comercial-atendimento.crm-visao-geral.*" para os
-- perfis padrão. Administrador: tudo. Gerência e Comercial: ver. Idempotente; só acrescenta.
INSERT INTO "perfis_permissoes" ("perfil_id", "permissao")
SELECT p."id", v."permissao"
FROM "perfis" p
JOIN (VALUES
  ('Administrador', 'comercial-atendimento.crm-visao-geral.ver'),
  ('Administrador', 'comercial-atendimento.crm-visao-geral.criar'),
  ('Administrador', 'comercial-atendimento.crm-visao-geral.editar'),
  ('Administrador', 'comercial-atendimento.crm-visao-geral.excluir'),
  ('Administrador', 'comercial-atendimento.crm-visao-geral.exportar'),
  ('Gerência', 'comercial-atendimento.crm-visao-geral.ver'),
  ('Comercial', 'comercial-atendimento.crm-visao-geral.ver')
) AS v("nome", "permissao") ON v."nome" = p."nome"
WHERE p."padrao" = true
ON CONFLICT DO NOTHING;
