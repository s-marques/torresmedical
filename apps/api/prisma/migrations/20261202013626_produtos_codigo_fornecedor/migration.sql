-- AlterTable
ALTER TABLE "produtos" ADD COLUMN     "codigo_fornecedor" TEXT;

-- CreateIndex
CREATE INDEX "produtos_codigo_fornecedor_idx" ON "produtos"("codigo_fornecedor");
