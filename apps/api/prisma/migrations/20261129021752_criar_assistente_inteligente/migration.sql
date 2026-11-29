-- CreateEnum
CREATE TYPE "PapelMensagemAssistente" AS ENUM ('USUARIO', 'ASSISTENTE');

-- CreateTable
CREATE TABLE "conversas_assistente" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "titulo" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "conversas_assistente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mensagens_assistente" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversa_id" UUID NOT NULL,
    "papel" "PapelMensagemAssistente" NOT NULL,
    "conteudo" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mensagens_assistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversas_assistente_usuario_id_updated_at_idx" ON "conversas_assistente"("usuario_id", "updated_at");

-- CreateIndex
CREATE INDEX "mensagens_assistente_conversa_id_created_at_idx" ON "mensagens_assistente"("conversa_id", "created_at");

-- AddForeignKey
ALTER TABLE "conversas_assistente" ADD CONSTRAINT "conversas_assistente_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mensagens_assistente" ADD CONSTRAINT "mensagens_assistente_conversa_id_fkey" FOREIGN KEY ("conversa_id") REFERENCES "conversas_assistente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
