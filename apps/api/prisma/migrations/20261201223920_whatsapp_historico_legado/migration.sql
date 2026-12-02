-- AlterEnum
ALTER TYPE "mensagem_whatsapp_autor" ADD VALUE 'SISTEMA';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'INTERATIVA';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'RESPOSTA_BOTAO';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'RESPOSTA_LISTA';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'CONTATO';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'FIGURINHA';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'LOCALIZACAO';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'REACAO';
ALTER TYPE "mensagem_whatsapp_tipo" ADD VALUE 'REVOGADA';

-- AlterTable
ALTER TABLE "contatos_whatsapp" ADD COLUMN     "foto_url" TEXT;

-- AlterTable
ALTER TABLE "conversas_tags" ADD COLUMN     "aplicada_por_id" UUID;

-- AlterTable
ALTER TABLE "conversas_whatsapp" ADD COLUMN     "observacao_bot" TEXT,
ADD COLUMN     "transferida_de_id" UUID,
ADD COLUMN     "transferida_em" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "mensagens_whatsapp" ADD COLUMN     "apagada_em" TIMESTAMPTZ(3),
ADD COLUMN     "arquivo_id" UUID,
ADD COLUMN     "conteudo_original" TEXT,
ADD COLUMN     "edicoes" JSONB,
ADD COLUMN     "editada_em" TIMESTAMPTZ(3),
ADD COLUMN     "id_externo" TEXT,
ADD COLUMN     "midia_indisponivel" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "conversas_tags_aplicada_por_id_idx" ON "conversas_tags"("aplicada_por_id");

-- CreateIndex
CREATE INDEX "conversas_whatsapp_transferida_de_id_idx" ON "conversas_whatsapp"("transferida_de_id");

-- CreateIndex
CREATE INDEX "mensagens_whatsapp_id_externo_idx" ON "mensagens_whatsapp"("id_externo");

-- AddForeignKey
ALTER TABLE "conversas_whatsapp" ADD CONSTRAINT "conversas_whatsapp_transferida_de_id_fkey" FOREIGN KEY ("transferida_de_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversas_tags" ADD CONSTRAINT "conversas_tags_aplicada_por_id_fkey" FOREIGN KEY ("aplicada_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
