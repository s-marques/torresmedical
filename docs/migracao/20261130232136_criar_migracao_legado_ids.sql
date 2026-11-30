-- CreateTable
CREATE TABLE "migracao_legado_ids" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entidade" TEXT NOT NULL,
    "legado_id" BIGINT NOT NULL,
    "novo_modelo" TEXT NOT NULL,
    "novo_id" UUID NOT NULL,
    "migrado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migracao_legado_ids_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "migracao_legado_ids_entidade_novo_id_idx" ON "migracao_legado_ids"("entidade", "novo_id");

-- CreateIndex
CREATE UNIQUE INDEX "migracao_legado_ids_entidade_legado_id_key" ON "migracao_legado_ids"("entidade", "legado_id");
