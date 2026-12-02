-- AlterTable
ALTER TABLE "compras" ADD COLUMN     "chave_nf" TEXT,
ADD COLUMN     "forma_pagamento_id" UUID;

-- CreateIndex
CREATE INDEX "compras_chave_nf_idx" ON "compras"("chave_nf");

-- CreateIndex
CREATE INDEX "compras_forma_pagamento_id_idx" ON "compras"("forma_pagamento_id");

-- AddForeignKey
ALTER TABLE "compras" ADD CONSTRAINT "compras_forma_pagamento_id_fkey" FOREIGN KEY ("forma_pagamento_id") REFERENCES "formas_pagamento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
