-- AlterEnum
ALTER TYPE "tipo_forma_pagamento" ADD VALUE 'VOUCHER';

-- AlterTable
ALTER TABLE "contratos_sala" ADD COLUMN     "valor_voucher" DECIMAL(12,2),
ADD COLUMN     "vouchers_mensais" INTEGER;

-- CreateTable
CREATE TABLE "contratos_sala_voucher_usos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "contrato_sala_id" UUID NOT NULL,
    "agendamento_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "usado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" UUID,
    "estornado_em" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contratos_sala_voucher_usos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contratos_sala_voucher_usos_contrato_sala_id_idx" ON "contratos_sala_voucher_usos"("contrato_sala_id");

-- CreateIndex
CREATE INDEX "contratos_sala_voucher_usos_agendamento_id_idx" ON "contratos_sala_voucher_usos"("agendamento_id");

-- CreateIndex
CREATE INDEX "contratos_sala_voucher_usos_usado_em_idx" ON "contratos_sala_voucher_usos"("usado_em");

-- AddForeignKey
ALTER TABLE "contratos_sala_voucher_usos" ADD CONSTRAINT "contratos_sala_voucher_usos_contrato_sala_id_fkey" FOREIGN KEY ("contrato_sala_id") REFERENCES "contratos_sala"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos_sala_voucher_usos" ADD CONSTRAINT "contratos_sala_voucher_usos_agendamento_id_fkey" FOREIGN KEY ("agendamento_id") REFERENCES "agendamentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
