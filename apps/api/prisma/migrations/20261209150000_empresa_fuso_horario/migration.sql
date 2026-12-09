-- Fuso horário da clínica (issue #364): agenda, relatórios e exportações o usam em vez de um fuso fixo.
ALTER TABLE "empresas" ADD COLUMN "fuso_horario" VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo';
