-- CreateEnum
CREATE TYPE "sku_coworking_categoria" AS ENUM ('LOCACAO_MENSAL', 'LOCACAO_PERIODO', 'LOCACAO_HORA', 'MIDIA_INDOOR', 'EVENTOS', 'OUTRAS');

-- CreateEnum
CREATE TYPE "sku_coworking_unidade" AS ENUM ('MES', 'PERIODO', 'HORA', 'EVENTO', 'INSERCAO');

-- AlterEnum
ALTER TYPE "venda_item_origem" ADD VALUE 'SKU';

-- AlterTable
ALTER TABLE "contratos_sala" ADD COLUMN     "sku_id" UUID;

-- CreateTable
CREATE TABLE "skus_coworking" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "categoria" "sku_coworking_categoria" NOT NULL,
    "unidade" "sku_coworking_unidade" NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "skus_coworking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skus_coworking_precos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sku_id" UUID NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "vigencia_inicio" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skus_coworking_precos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "skus_coworking_codigo_key" ON "skus_coworking"("codigo");

-- CreateIndex
CREATE INDEX "skus_coworking_categoria_idx" ON "skus_coworking"("categoria");

-- CreateIndex
CREATE INDEX "skus_coworking_ativo_idx" ON "skus_coworking"("ativo");

-- CreateIndex
CREATE UNIQUE INDEX "skus_coworking_precos_sku_id_vigencia_inicio_key" ON "skus_coworking_precos"("sku_id", "vigencia_inicio");

-- CreateIndex
CREATE INDEX "contratos_sala_sku_id_idx" ON "contratos_sala"("sku_id");

-- AddForeignKey
ALTER TABLE "contratos_sala" ADD CONSTRAINT "contratos_sala_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "skus_coworking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skus_coworking_precos" ADD CONSTRAINT "skus_coworking_precos_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "skus_coworking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
