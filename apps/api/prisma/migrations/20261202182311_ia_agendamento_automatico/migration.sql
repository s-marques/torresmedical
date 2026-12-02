-- CreateEnum
CREATE TYPE "proposta_agenda_ia_acao" AS ENUM ('AGENDAR', 'REMARCAR', 'CANCELAR');

-- CreateEnum
CREATE TYPE "proposta_agenda_ia_status" AS ENUM ('OFERECIDA', 'CONFIRMADA', 'LIBERADA');

-- CreateEnum
CREATE TYPE "agendamento_origem" AS ENUM ('RECEPCAO', 'IA_WHATSAPP');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "decisao_ia" ADD VALUE 'OFERECEU_HORARIO';
ALTER TYPE "decisao_ia" ADD VALUE 'AGENDOU';
ALTER TYPE "decisao_ia" ADD VALUE 'REAGENDOU';
ALTER TYPE "decisao_ia" ADD VALUE 'CANCELOU';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "motivo_transferencia_ia" ADD VALUE 'PACIENTE_NAO_IDENTIFICADO';
ALTER TYPE "motivo_transferencia_ia" ADD VALUE 'SEM_HORARIO_DISPONIVEL';
ALTER TYPE "motivo_transferencia_ia" ADD VALUE 'AGENDAMENTO_NAO_ENCONTRADO';

-- AlterTable
ALTER TABLE "agendamentos" ADD COLUMN     "origem" "agendamento_origem" NOT NULL DEFAULT 'RECEPCAO';

-- AlterTable
ALTER TABLE "decisoes_ia_whatsapp" ADD COLUMN     "agendamento_id" UUID;

-- AlterTable
ALTER TABLE "tipos_agendamento" ADD COLUMN     "agendavel_ia" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "propostas_agenda_ia" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversa_id" UUID NOT NULL,
    "acao" "proposta_agenda_ia_acao" NOT NULL,
    "status" "proposta_agenda_ia_status" NOT NULL DEFAULT 'OFERECIDA',
    "paciente_id" UUID NOT NULL,
    "agendamento_id" UUID,
    "profissional_id" UUID,
    "sala_id" UUID,
    "tipo_agendamento_id" UUID,
    "inicio" TIMESTAMPTZ(3),
    "fim" TIMESTAMPTZ(3),
    "periodo" TEXT,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "propostas_agenda_ia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "propostas_agenda_ia_conversa_id_created_at_idx" ON "propostas_agenda_ia"("conversa_id", "created_at");

-- CreateIndex
CREATE INDEX "propostas_agenda_ia_status_expira_em_idx" ON "propostas_agenda_ia"("status", "expira_em");

-- CreateIndex
CREATE INDEX "propostas_agenda_ia_sala_id_inicio_idx" ON "propostas_agenda_ia"("sala_id", "inicio");

-- CreateIndex
CREATE INDEX "propostas_agenda_ia_profissional_id_inicio_idx" ON "propostas_agenda_ia"("profissional_id", "inicio");

-- AddForeignKey
ALTER TABLE "propostas_agenda_ia" ADD CONSTRAINT "propostas_agenda_ia_conversa_id_fkey" FOREIGN KEY ("conversa_id") REFERENCES "conversas_whatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "propostas_agenda_ia" ADD CONSTRAINT "propostas_agenda_ia_agendamento_id_fkey" FOREIGN KEY ("agendamento_id") REFERENCES "agendamentos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
