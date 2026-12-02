-- CreateTable
CREATE TABLE "anuncios_origem_whatsapp" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversa_id" UUID NOT NULL,
    "mensagem_id" UUID,
    "id_externo_mensagem" TEXT NOT NULL,
    "origem_app" TEXT NOT NULL DEFAULT '',
    "tipo" TEXT NOT NULL DEFAULT '',
    "anuncio_id" TEXT NOT NULL DEFAULT '',
    "url" TEXT NOT NULL DEFAULT '',
    "midia_url" TEXT NOT NULL DEFAULT '',
    "titulo" TEXT NOT NULL DEFAULT '',
    "corpo" TEXT NOT NULL DEFAULT '',
    "ctwa_clid" TEXT NOT NULL DEFAULT '',
    "fonte_conversao" TEXT NOT NULL DEFAULT '',
    "clique_em" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncios_origem_whatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "anuncios_origem_whatsapp_id_externo_mensagem_key" ON "anuncios_origem_whatsapp"("id_externo_mensagem");

-- CreateIndex
CREATE INDEX "anuncios_origem_whatsapp_conversa_id_clique_em_idx" ON "anuncios_origem_whatsapp"("conversa_id", "clique_em");

-- CreateIndex
CREATE INDEX "anuncios_origem_whatsapp_anuncio_id_clique_em_idx" ON "anuncios_origem_whatsapp"("anuncio_id", "clique_em");

-- AddForeignKey
ALTER TABLE "anuncios_origem_whatsapp" ADD CONSTRAINT "anuncios_origem_whatsapp_conversa_id_fkey" FOREIGN KEY ("conversa_id") REFERENCES "conversas_whatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
