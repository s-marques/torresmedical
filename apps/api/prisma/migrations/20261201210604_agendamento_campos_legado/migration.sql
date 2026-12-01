-- CreateEnum
CREATE TYPE "agendamento_confirmacao" AS ENUM ('PENDENTE', 'CONFIRMADO', 'REAGENDAR', 'CANCELADO');

-- AlterTable
ALTER TABLE "agendamentos" ADD COLUMN     "confirmacao" "agendamento_confirmacao" NOT NULL DEFAULT 'PENDENTE',
ADD COLUMN     "confirmado_em" TIMESTAMPTZ(3),
ADD COLUMN     "convenio_forma_pagamento_id" UUID,
ADD COLUMN     "pacote_id" UUID,
ADD COLUMN     "produto_id" UUID,
ADD COLUMN     "recorrencia_id" UUID;

-- CreateIndex
CREATE INDEX "agendamentos_recorrencia_id_idx" ON "agendamentos"("recorrencia_id");

-- CreateIndex
CREATE INDEX "agendamentos_produto_id_idx" ON "agendamentos"("produto_id");

-- CreateIndex
CREATE INDEX "agendamentos_pacote_id_idx" ON "agendamentos"("pacote_id");

-- CreateIndex
CREATE INDEX "agendamentos_convenio_forma_pagamento_id_idx" ON "agendamentos"("convenio_forma_pagamento_id");

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_convenio_forma_pagamento_id_fkey" FOREIGN KEY ("convenio_forma_pagamento_id") REFERENCES "formas_pagamento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_produto_id_fkey" FOREIGN KEY ("produto_id") REFERENCES "produtos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_pacote_id_fkey" FOREIGN KEY ("pacote_id") REFERENCES "pacotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: agendamentos já confirmados pelo status passam a ter a confirmação registrada.
UPDATE "agendamentos" SET "confirmacao" = 'CONFIRMADO' WHERE "status" = 'CONFIRMADO';
