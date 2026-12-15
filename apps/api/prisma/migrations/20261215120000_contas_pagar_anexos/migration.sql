-- Anexos da conta a pagar (issue #379): vários arquivos por conta, no lugar do documento único.
CREATE TABLE "contas_pagar_anexos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conta_pagar_id" UUID NOT NULL,
    "arquivo_id" UUID NOT NULL,
    "criado_por_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "contas_pagar_anexos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contas_pagar_anexos_conta_pagar_id_idx" ON "contas_pagar_anexos"("conta_pagar_id");

ALTER TABLE "contas_pagar_anexos" ADD CONSTRAINT "contas_pagar_anexos_conta_pagar_id_fkey" FOREIGN KEY ("conta_pagar_id") REFERENCES "contas_pagar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- O documento único das contas existentes passa a ser o primeiro anexo da lista.
INSERT INTO "contas_pagar_anexos" ("conta_pagar_id", "arquivo_id", "criado_por_id", "created_at")
SELECT "id", "documento_arquivo_id", "lancado_por_id", "created_at"
FROM "contas_pagar"
WHERE "documento_arquivo_id" IS NOT NULL;

ALTER TABLE "contas_pagar" DROP COLUMN "documento_arquivo_id";
