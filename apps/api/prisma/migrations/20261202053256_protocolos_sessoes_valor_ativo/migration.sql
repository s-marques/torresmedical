-- AlterTable
ALTER TABLE "protocolo_itens" ADD COLUMN     "posicao" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "valor_unitario" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "protocolos" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sessoes" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "valor_sessao" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Protocolos existentes: "sessoes" passa a ser campo salvo; começa com o valor que a tela já
-- mostrava (soma das quantidades dos itens, no mínimo 1).
UPDATE "protocolos" p
SET "sessoes" = GREATEST(1, COALESCE((SELECT SUM(i."quantidade") FROM "protocolo_itens" i WHERE i."protocolo_id" = p."id"), 0));

-- Itens existentes: "posicao" segue a ordem em que já eram exibidos (por id).
UPDATE "protocolo_itens" i
SET "posicao" = o."posicao"
FROM (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "protocolo_id" ORDER BY "id") - 1)::int AS "posicao"
  FROM "protocolo_itens"
) o
WHERE o."id" = i."id";
