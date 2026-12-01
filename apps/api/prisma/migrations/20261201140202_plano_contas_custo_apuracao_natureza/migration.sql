-- CreateEnum
CREATE TYPE "PlanoContaNatureza" AS ENUM ('DEVEDORA', 'CREDORA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PlanoContaTipo" ADD VALUE 'CUSTO';
ALTER TYPE "PlanoContaTipo" ADD VALUE 'APURACAO';

-- AlterTable
ALTER TABLE "planos_contas" ADD COLUMN     "natureza" "PlanoContaNatureza";
