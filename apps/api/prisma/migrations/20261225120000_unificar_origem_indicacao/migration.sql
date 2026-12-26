-- Issue #406: a migration `adicionar_ficha_lead_negocio` cria a origem "Indicação" e o seed criava
-- outra com o mesmo código. Unifica as bases que ficaram com duas: os registros passam a apontar
-- para uma só, as demais são excluídas logicamente e tudo é gravado no audit_log. O updated_at dos
-- registros reapontados não muda, porque a troca é técnica. Sem duplicata, não altera nada.
DO $$
DECLARE
  mantida uuid;
  repetidas uuid[];
BEGIN
  SELECT "id" INTO mantida FROM "origens_cliente"
   WHERE "codigo" = 'indicacao' AND "deleted_at" IS NULL
   ORDER BY "ativa" DESC, "created_at", "ordem", "id"
   LIMIT 1;

  IF mantida IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(array_agg("id"), '{}') INTO repetidas FROM "origens_cliente"
   WHERE "codigo" = 'indicacao' AND "id" <> mantida;

  INSERT INTO "audit_log" ("user_id", "action", "entity", "entity_id", "before", "after")
  SELECT 'system', 'UPDATE', r."entidade", r."id"::text,
         jsonb_build_object('origemClienteId', r."origem"),
         jsonb_build_object('origemClienteId', mantida)
    FROM (
      SELECT 'Paciente' AS "entidade", "id", "origem_cliente_id" AS "origem" FROM "pacientes"
      UNION ALL
      SELECT 'Negocio', "id", "origem_cliente_id" FROM "negocios"
      UNION ALL
      SELECT 'Campanha', "id", "origem_cliente_id" FROM "campanhas"
      UNION ALL
      SELECT 'MensagemAutomatica', "id", "origem_cliente_id" FROM "mensagens_automaticas"
    ) r
   WHERE r."origem" = ANY (repetidas);

  UPDATE "pacientes" SET "origem_cliente_id" = mantida WHERE "origem_cliente_id" = ANY (repetidas);
  UPDATE "negocios" SET "origem_cliente_id" = mantida WHERE "origem_cliente_id" = ANY (repetidas);
  UPDATE "campanhas" SET "origem_cliente_id" = mantida WHERE "origem_cliente_id" = ANY (repetidas);
  UPDATE "mensagens_automaticas" SET "origem_cliente_id" = mantida
   WHERE "origem_cliente_id" = ANY (repetidas);

  INSERT INTO "audit_log" ("user_id", "action", "entity", "entity_id", "before")
  SELECT 'system', 'DELETE', 'OrigemCliente', "id"::text,
         jsonb_build_object('nome', "nome", 'codigo', "codigo", 'ordem', "ordem", 'ativa', "ativa")
    FROM "origens_cliente"
   WHERE "id" = ANY (repetidas) AND "deleted_at" IS NULL;

  UPDATE "origens_cliente"
     SET "deleted_at" = CURRENT_TIMESTAMP, "updated_at" = CURRENT_TIMESTAMP
   WHERE "id" = ANY (repetidas) AND "deleted_at" IS NULL;
END $$;
