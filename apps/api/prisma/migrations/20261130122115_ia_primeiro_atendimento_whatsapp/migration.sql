-- CreateEnum
CREATE TYPE "intencao_ia" AS ENUM ('AGENDAR', 'REMARCAR', 'CANCELAR', 'DUVIDA_ADMINISTRATIVA', 'VALORES', 'LOCALIZACAO', 'LEAD_PROFISSIONAL', 'RISCO_CLINICO', 'OUTRO');

-- CreateEnum
CREATE TYPE "decisao_ia" AS ENUM ('RESPONDEU', 'TRANSFERIU', 'RISCO');

-- CreateEnum
CREATE TYPE "motivo_transferencia_ia" AS ENUM ('SEM_RESPOSTA_NA_BASE', 'PEDIDO_DE_AGENDA', 'MIDIA_NAO_SUPORTADA', 'IA_INDISPONIVEL', 'RESPOSTA_INVALIDA', 'NUMERO_EM_BYPASS', 'RISCO_CLINICO');

-- AlterTable
ALTER TABLE "negocios" ADD COLUMN     "conversa_whatsapp_id" UUID;

-- CreateTable
CREATE TABLE "decisoes_ia_whatsapp" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversa_id" UUID NOT NULL,
    "mensagem_id" UUID NOT NULL,
    "intencao" "intencao_ia" NOT NULL,
    "decisao" "decisao_ia" NOT NULL,
    "motivo_transferencia" "motivo_transferencia_ia",
    "profissional_desejado" TEXT,
    "servico" TEXT,
    "negocio_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisoes_ia_whatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "decisoes_ia_whatsapp_mensagem_id_key" ON "decisoes_ia_whatsapp"("mensagem_id");

-- CreateIndex
CREATE INDEX "decisoes_ia_whatsapp_conversa_id_created_at_idx" ON "decisoes_ia_whatsapp"("conversa_id", "created_at");

-- CreateIndex
CREATE INDEX "decisoes_ia_whatsapp_decisao_created_at_idx" ON "decisoes_ia_whatsapp"("decisao", "created_at");

-- CreateIndex
CREATE INDEX "negocios_conversa_whatsapp_id_idx" ON "negocios"("conversa_whatsapp_id");

-- AddForeignKey
ALTER TABLE "decisoes_ia_whatsapp" ADD CONSTRAINT "decisoes_ia_whatsapp_conversa_id_fkey" FOREIGN KEY ("conversa_id") REFERENCES "conversas_whatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisoes_ia_whatsapp" ADD CONSTRAINT "decisoes_ia_whatsapp_mensagem_id_fkey" FOREIGN KEY ("mensagem_id") REFERENCES "mensagens_whatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "negocios" ADD CONSTRAINT "negocios_conversa_whatsapp_id_fkey" FOREIGN KEY ("conversa_whatsapp_id") REFERENCES "conversas_whatsapp"("id") ON DELETE SET NULL ON UPDATE CASCADE;
