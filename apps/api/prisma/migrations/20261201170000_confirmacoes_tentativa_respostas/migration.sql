
-- CreateEnum
CREATE TYPE "confirmacao_resposta_tipo" AS ENUM ('CONFIRMOU', 'REAGENDAR', 'CANCELOU');

-- CreateEnum
CREATE TYPE "confirmacao_resposta_canal" AS ENUM ('WHATSAPP', 'MANUAL');

-- AlterEnum
ALTER TYPE "confirmacao_etapa" ADD VALUE 'LEMBRETE_NAO_CONFIRMOU';

-- DropIndex
DROP INDEX "envios_confirmacao_agendamento_id_etapa_key";

-- AlterTable
ALTER TABLE "envios_confirmacao" ADD COLUMN     "tentativa" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "respostas_confirmacao" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "agendamento_id" UUID NOT NULL,
    "tipo" "confirmacao_resposta_tipo" NOT NULL,
    "canal" "confirmacao_resposta_canal" NOT NULL,
    "respondido_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "respostas_confirmacao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "respostas_confirmacao_agendamento_id_idx" ON "respostas_confirmacao"("agendamento_id");

-- CreateIndex
CREATE INDEX "respostas_confirmacao_respondido_em_idx" ON "respostas_confirmacao"("respondido_em");

-- CreateIndex
CREATE UNIQUE INDEX "envios_confirmacao_agendamento_id_etapa_tentativa_key" ON "envios_confirmacao"("agendamento_id", "etapa", "tentativa");

-- AddForeignKey
ALTER TABLE "respostas_confirmacao" ADD CONSTRAINT "respostas_confirmacao_agendamento_id_fkey" FOREIGN KEY ("agendamento_id") REFERENCES "agendamentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

