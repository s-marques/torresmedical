-- Responsável legal do paciente menor de idade (issue #292).
ALTER TABLE "pacientes"
  ADD COLUMN "responsavel_nome" TEXT,
  ADD COLUMN "responsavel_parentesco" TEXT,
  ADD COLUMN "responsavel_celular" TEXT;
