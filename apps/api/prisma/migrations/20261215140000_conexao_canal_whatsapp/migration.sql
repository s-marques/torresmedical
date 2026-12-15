-- Conexão do canal de WhatsApp com o provedor (issue #375): instância por número, token da
-- instância e segredo da URL do webhook (os dois cifrados pela aplicação).
ALTER TABLE "canais_whatsapp" ADD COLUMN "instancia_id" TEXT,
ADD COLUMN "instancia_token" TEXT,
ADD COLUMN "webhook_token" TEXT;
