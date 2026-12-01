-- Forma de pagamento "Voucher" (issue #313). No legado é forma de receber ativa (formas_pgto id 18,
-- tipo dinheiro, movimenta banco) e responde por 48 dos 78 recebimentos de receber_profissionais.
-- Idempotente: não faz nada se já existe uma forma de receber com esse nome. Permuta já existe como
-- forma de sistema (PERMUTA); "Permuta" e "PERMUTA" do legado entram nela (de-para da #178).
INSERT INTO "formas_pagamento" ("nome", "finalidade", "tipo", "movimenta_conta_bancaria", "updated_at")
SELECT 'Voucher', 'RECEBER', 'DINHEIRO', true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "formas_pagamento"
  WHERE lower("nome") = 'voucher' AND "finalidade" = 'RECEBER' AND "deleted_at" IS NULL
);
