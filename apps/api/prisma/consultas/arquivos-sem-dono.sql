-- Arquivos vinculados que nenhum registro ativo usa. O acesso a eles é negado (403).
-- Somente leitura; lista ids e usos, sem nomes de arquivo nem dados pessoais.
-- Arquivos com uso sem tela de download (XML de NF-e, extratos, anexos do WhatsApp enviados,
-- base de conhecimento, exportações em lote) não têm coluna conferida aqui.
SELECT a.id, a.uso, a.created_at
FROM arquivos a
WHERE a.deleted_at IS NULL
  AND a.vinculado_em IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM usuarios x WHERE x.avatar_arquivo_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM empresas x WHERE x.logo_arquivo_id = a.id)
  AND NOT EXISTS (
    SELECT 1 FROM profissionais x
    WHERE (x.foto_arquivo_id = a.id OR x.logo_receita_arquivo_id = a.id) AND x.deleted_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM profissionais_documentos x WHERE x.arquivo_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM contratos_sala x WHERE x.pdf_arquivo_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM atendimento_anexos x WHERE x.arquivo_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM contas_pagar_anexos x WHERE x.arquivo_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM contas_pagar_baixas x
    WHERE x.comprovante_arquivo_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM compras x WHERE x.arquivo_nf_id = a.id AND x.deleted_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM mensagens_whatsapp x WHERE x.arquivo_id = a.id)
ORDER BY a.uso, a.created_at;
