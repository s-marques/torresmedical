-- Provedor do canal WhatsApp e conexão com os gateways da VPS (issue #374): o tipo ganha
-- EVOLUTION_GO, e integracoes_whatsapp guarda URL e token cifrado de cada provedor.

-- AlterEnum
ALTER TYPE "canal_whatsapp_tipo" ADD VALUE 'EVOLUTION_GO';

-- CreateTable
CREATE TABLE "integracoes_whatsapp" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "provedor" "canal_whatsapp_tipo" NOT NULL,
    "base_url" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integracoes_whatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "integracoes_whatsapp_provedor_key" ON "integracoes_whatsapp"("provedor");

-- Permissão especial "integracoes-whatsapp.gerir" para o perfil padrão Administrador.
-- Idempotente; só acrescenta, nunca remove.
INSERT INTO "perfis_permissoes" ("perfil_id", "permissao")
SELECT p."id", 'configuracoes-gestao.integracoes-whatsapp.gerir'
FROM "perfis" p
WHERE p."padrao" = true AND p."nome" = 'Administrador'
ON CONFLICT DO NOTHING;
