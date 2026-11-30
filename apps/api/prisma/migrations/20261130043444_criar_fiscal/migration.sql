-- CreateEnum
CREATE TYPE "nota_fiscal_tipo" AS ENUM ('NFSE', 'NFE', 'NFCE');

-- CreateEnum
CREATE TYPE "nota_fiscal_status" AS ENUM ('AUTORIZADA', 'PENDENTE', 'CANCELADA');

-- CreateEnum
CREATE TYPE "ambiente_fiscal" AS ENUM ('HOMOLOGACAO', 'PRODUCAO');

-- CreateEnum
CREATE TYPE "regime_tributario" AS ENUM ('SIMPLES_NACIONAL', 'SIMPLES_EXCESSO', 'REGIME_NORMAL');

-- CreateTable
CREATE TABLE "notas_fiscais" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tipo" "nota_fiscal_tipo" NOT NULL,
    "numero" INTEGER,
    "serie" TEXT,
    "cliente_nome" TEXT,
    "valor_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "nota_fiscal_status" NOT NULL DEFAULT 'PENDENTE',
    "data_emissao" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "notas_fiscais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configuracoes_fiscais" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "empresa_id" UUID NOT NULL,
    "ambiente" "ambiente_fiscal" NOT NULL DEFAULT 'HOMOLOGACAO',
    "regime_tributario" "regime_tributario" NOT NULL DEFAULT 'SIMPLES_NACIONAL',
    "inscricao_estadual" TEXT,
    "inscricao_municipal" TEXT,
    "codigo_municipio_ibge" TEXT,
    "cnae_principal" TEXT,
    "serie_nfe" INTEGER NOT NULL DEFAULT 1,
    "proximo_numero_nfe" INTEGER NOT NULL DEFAULT 1,
    "serie_nfse" INTEGER NOT NULL DEFAULT 1,
    "proximo_numero_nfse" INTEGER NOT NULL DEFAULT 1,
    "csc_id" TEXT,
    "csc_token" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "configuracoes_fiscais_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notas_fiscais_data_emissao_idx" ON "notas_fiscais"("data_emissao");

-- CreateIndex
CREATE INDEX "notas_fiscais_tipo_status_idx" ON "notas_fiscais"("tipo", "status");

-- CreateIndex
CREATE UNIQUE INDEX "configuracoes_fiscais_empresa_id_key" ON "configuracoes_fiscais"("empresa_id");
