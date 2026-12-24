-- CreateEnum
CREATE TYPE "negocio_interesse" AS ENUM ('BAIXO', 'MEDIO', 'ALTO');

-- AlterTable
ALTER TABLE "negocios" ADD COLUMN     "cidade" TEXT,
ADD COLUMN     "dias" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "especialidade_id" UUID,
ADD COLUMN     "follow_up_visita_id" UUID,
ADD COLUMN     "frequencia" TEXT,
ADD COLUMN     "instagram" TEXT,
ADD COLUMN     "interesse" "negocio_interesse",
ADD COLUMN     "lead_nome" TEXT,
ADD COLUMN     "necessidade" TEXT,
ADD COLUMN     "objecao" TEXT,
ADD COLUMN     "onde_atende" TEXT,
ADD COLUMN     "periodos" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "telefone" TEXT;

-- Origens com regra própria na ficha do lead (códigos fixos), criadas só se ainda não existirem.
INSERT INTO "origens_cliente" ("nome", "codigo", "ordem", "updated_at")
SELECT novas.nome, novas.codigo,
       COALESCE((SELECT MAX("ordem") FROM "origens_cliente"), 0) + novas.posicao,
       CURRENT_TIMESTAMP
FROM (VALUES ('Indicação', 'indicacao', 1), ('Prospecção ativa', 'prospeccao_ativa', 2))
     AS novas(nome, codigo, posicao)
WHERE NOT EXISTS (SELECT 1 FROM "origens_cliente" o WHERE o."codigo" = novas.codigo);
