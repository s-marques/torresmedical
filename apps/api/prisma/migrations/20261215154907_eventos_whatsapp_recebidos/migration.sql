-- Caixa de entrada do webhook do WhatsApp (issue #376): mensagens e confirmações de leitura
-- recebidas dos provedores esperam aqui até o consumidor do comercial gravá-las na conversa.
-- CreateTable
CREATE TABLE "eventos_whatsapp_recebidos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "canal_id" UUID NOT NULL,
    "dados" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_whatsapp_recebidos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eventos_whatsapp_recebidos_canal_id_idx" ON "eventos_whatsapp_recebidos"("canal_id");

-- AddForeignKey
ALTER TABLE "eventos_whatsapp_recebidos" ADD CONSTRAINT "eventos_whatsapp_recebidos_canal_id_fkey" FOREIGN KEY ("canal_id") REFERENCES "canais_whatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
