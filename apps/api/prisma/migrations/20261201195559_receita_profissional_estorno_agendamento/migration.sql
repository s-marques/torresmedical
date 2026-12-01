-- AlterEnum
ALTER TYPE "conta_receber_status" ADD VALUE 'ESTORNADO';

-- AlterTable
ALTER TABLE "contas_receber" ADD COLUMN     "agendamento_id" UUID,
ADD COLUMN     "comprovante_url" TEXT,
ADD COLUMN     "estornado_em" TIMESTAMPTZ(3),
ADD COLUMN     "motivo_estorno" TEXT,
ADD COLUMN     "usuario_baixa_id" UUID;

-- CreateIndex
CREATE INDEX "contas_receber_agendamento_id_idx" ON "contas_receber"("agendamento_id");

-- CreateIndex
CREATE INDEX "contas_receber_usuario_baixa_id_idx" ON "contas_receber"("usuario_baixa_id");

-- AddForeignKey
ALTER TABLE "contas_receber" ADD CONSTRAINT "contas_receber_agendamento_id_fkey" FOREIGN KEY ("agendamento_id") REFERENCES "agendamentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contas_receber" ADD CONSTRAINT "contas_receber_usuario_baixa_id_fkey" FOREIGN KEY ("usuario_baixa_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
