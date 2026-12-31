-- AlterTable
ALTER TABLE "arquivos" ADD COLUMN     "vinculado_em" TIMESTAMPTZ(3);

-- O que já existe não é temporário: não pode ser vinculado a outro registro.
UPDATE "arquivos" SET "vinculado_em" = "created_at";
