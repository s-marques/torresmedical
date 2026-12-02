-- AlterTable
ALTER TABLE "pesquisas_nps" ADD COLUMN     "agendamento_id" UUID,
ALTER COLUMN "atendimento_id" DROP NOT NULL,
ALTER COLUMN "paciente_id" DROP NOT NULL,
ALTER COLUMN "profissional_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "pesquisas_nps_agendamento_id_idx" ON "pesquisas_nps"("agendamento_id");
