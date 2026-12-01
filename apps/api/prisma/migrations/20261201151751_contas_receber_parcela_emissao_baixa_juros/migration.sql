-- AlterTable
ALTER TABLE "contas_receber" ADD COLUMN     "data_emissao" DATE NOT NULL DEFAULT CURRENT_DATE,
ADD COLUMN     "grupo_parcela_id" UUID,
ADD COLUMN     "numero_parcela" INTEGER;

-- AlterTable
ALTER TABLE "contas_receber_baixas" ADD COLUMN     "desconto" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "juros" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "usuario_id" UUID;

-- CreateIndex
CREATE INDEX "contas_receber_grupo_parcela_id_idx" ON "contas_receber"("grupo_parcela_id");

-- CreateIndex
CREATE INDEX "contas_receber_baixas_usuario_id_idx" ON "contas_receber_baixas"("usuario_id");

-- AddForeignKey
ALTER TABLE "contas_receber_baixas" ADD CONSTRAINT "contas_receber_baixas_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
