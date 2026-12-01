-- AlterTable
ALTER TABLE "formas_pagamento" ADD COLUMN     "sistema" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "taxa_percentual" DECIMAL(5,2) NOT NULL DEFAULT 0;
