-- AlterTable
ALTER TABLE "conversas_whatsapp" ADD COLUMN     "aguardando_humano_desde" TIMESTAMPTZ(3),
ADD COLUMN     "alerta_sem_resposta_em" TIMESTAMPTZ(3),
ADD COLUMN     "motivo_transferencia" "motivo_transferencia_ia";

-- CreateTable
CREATE TABLE "configuracao_atendimento_humano" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "minutos_sem_resposta" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "configuracao_atendimento_humano_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversas_whatsapp_status_aguardando_humano_desde_idx" ON "conversas_whatsapp"("status", "aguardando_humano_desde");
