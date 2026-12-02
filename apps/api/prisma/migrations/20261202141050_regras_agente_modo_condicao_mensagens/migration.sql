-- CreateEnum
CREATE TYPE "agente_regra_modo" AS ENUM ('ATIVO', 'OBSERVACAO');

-- AlterTable
ALTER TABLE "agente_regras" ADD COLUMN     "condicao" JSONB NOT NULL DEFAULT '{"regras": [], "operador": "AND"}',
ADD COLUMN     "mensagem_cliente" TEXT,
ADD COLUMN     "mensagem_log" TEXT,
ADD COLUMN     "modo" "agente_regra_modo" NOT NULL DEFAULT 'OBSERVACAO',
ADD COLUMN     "ordem" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "agente_regras_ordem_idx" ON "agente_regras"("ordem");

-- Regras existentes seguem a ordem em que já eram listadas (criação). Ficam em observação e sem
-- condição (padrão acima): só passam a valer depois de editadas.
UPDATE "agente_regras" r
SET "ordem" = o."posicao"
FROM (
  SELECT "id", (ROW_NUMBER() OVER (ORDER BY "created_at", "id") - 1)::int AS "posicao"
  FROM "agente_regras"
) o
WHERE r."id" = o."id";
