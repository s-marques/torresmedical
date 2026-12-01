-- AlterTable
ALTER TABLE "contas_pagar" ADD COLUMN     "compra_id" UUID,
ADD COLUMN     "data_emissao" DATE NOT NULL DEFAULT CURRENT_DATE,
ADD COLUMN     "grupo_parcela_id" UUID,
ADD COLUMN     "numero_parcela" INTEGER;

-- CreateIndex
CREATE INDEX "contas_pagar_grupo_parcela_id_idx" ON "contas_pagar"("grupo_parcela_id");

-- CreateIndex
CREATE INDEX "contas_pagar_compra_id_idx" ON "contas_pagar"("compra_id");
