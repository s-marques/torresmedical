-- AlterTable
ALTER TABLE "contratos_sala" ADD COLUMN     "aviso_reajuste_de" DATE,
ADD COLUMN     "data_base_reajuste" DATE,
ADD COLUMN     "periodicidade_meses" INTEGER,
ADD COLUMN     "proximo_reajuste_em" DATE;

-- CreateTable
CREATE TABLE "contratos_sala_reajustes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "contrato_sala_id" UUID NOT NULL,
    "vigencia_em" DATE NOT NULL,
    "percentual" DECIMAL(8,4) NOT NULL,
    "indice" "contrato_sala_indice_reajuste" NOT NULL,
    "valor_anterior" DECIMAL(12,2) NOT NULL,
    "valor_novo" DECIMAL(12,2) NOT NULL,
    "observacao" TEXT,
    "usuario_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contratos_sala_reajustes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contratos_sala_reajustes_contrato_sala_id_vigencia_em_idx" ON "contratos_sala_reajustes"("contrato_sala_id", "vigencia_em");

-- AddForeignKey
ALTER TABLE "contratos_sala_reajustes" ADD CONSTRAINT "contratos_sala_reajustes_contrato_sala_id_fkey" FOREIGN KEY ("contrato_sala_id") REFERENCES "contratos_sala"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
