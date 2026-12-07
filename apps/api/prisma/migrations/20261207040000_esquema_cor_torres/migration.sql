-- Identidade visual do logo: "torres" (dourado) passa a ser o esquema de cor padrão.
ALTER TABLE "preferencias_usuario" ALTER COLUMN "esquema_cor" SET DEFAULT 'torres';

-- "esmeralda" era o padrão até aqui e foi gravado junto na primeira alteração de qualquer
-- preferência; quem estava nele passa para o novo padrão.
UPDATE "preferencias_usuario" SET "esquema_cor" = 'torres' WHERE "esquema_cor" = 'esmeralda';
