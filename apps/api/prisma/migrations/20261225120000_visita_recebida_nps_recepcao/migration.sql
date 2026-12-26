-- AlterEnum
ALTER TYPE "atividade_negocio_tipo" ADD VALUE 'VISITA_RECEBIDA';

-- AlterTable
ALTER TABLE "pesquisas_nps" ADD COLUMN     "mensagem_recepcao_id" UUID,
ADD COLUMN     "nota_recepcao" INTEGER,
ADD COLUMN     "recepcao_enviada_em" TIMESTAMPTZ(3),
ADD COLUMN     "recepcao_respondida_em" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "pesquisas_nps_mensagem_recepcao_id_key" ON "pesquisas_nps"("mensagem_recepcao_id");
