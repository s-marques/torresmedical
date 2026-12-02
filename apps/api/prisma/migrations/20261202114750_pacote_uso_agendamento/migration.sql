-- AlterTable
ALTER TABLE "pacote_usos" ADD COLUMN     "agendamento_id" UUID,
ADD COLUMN     "data_uso" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "pacote_item_id" UUID;

-- Usos já gravados: a data do uso é a do registro.
UPDATE "pacote_usos" SET "data_uso" = "created_at";

-- CreateIndex
CREATE INDEX "pacote_usos_agendamento_id_idx" ON "pacote_usos"("agendamento_id");

-- CreateIndex
CREATE INDEX "pacote_usos_pacote_item_id_idx" ON "pacote_usos"("pacote_item_id");

-- AddForeignKey
ALTER TABLE "pacote_usos" ADD CONSTRAINT "pacote_usos_agendamento_id_fkey" FOREIGN KEY ("agendamento_id") REFERENCES "agendamentos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote_usos" ADD CONSTRAINT "pacote_usos_pacote_item_id_fkey" FOREIGN KEY ("pacote_item_id") REFERENCES "pacote_itens"("id") ON DELETE SET NULL ON UPDATE CASCADE;
