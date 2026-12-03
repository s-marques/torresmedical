-- AlterEnum
ALTER TYPE "decisao_ia" ADD VALUE 'OPT_OUT';

-- AlterEnum
ALTER TYPE "motivo_transferencia_ia" ADD VALUE 'CONTATO_OPT_OUT';

-- AlterTable
ALTER TABLE "contatos_whatsapp" ADD COLUMN     "aviso_ia_em" TIMESTAMPTZ(3),
ADD COLUMN     "aviso_ia_versao" TEXT,
ADD COLUMN     "opt_out_em" TIMESTAMPTZ(3);
