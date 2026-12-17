-- Forma de pagamento "Voucher" (#388): forma de sistema que não movimenta conta bancária.
-- Fica numa migration à parte porque o valor 'VOUCHER' do enum só pode ser usado depois do
-- commit da migration que o criou.

-- O "Voucher" de recebimento vindo do legado (tipo Dinheiro) passa a ser o tipo Voucher.
UPDATE "formas_pagamento"
SET "tipo" = 'VOUCHER',
    "movimenta_conta_bancaria" = false,
    "sistema" = true,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "finalidade" = 'RECEBER'
  AND "tipo" = 'DINHEIRO'
  AND lower(trim("nome")) = 'voucher'
  AND "deleted_at" IS NULL;

-- Ambientes sem o Voucher do legado ganham a forma.
INSERT INTO "formas_pagamento"
  ("nome", "finalidade", "tipo", "movimenta_conta_bancaria", "sistema", "ativo", "updated_at")
SELECT 'Voucher', 'RECEBER', 'VOUCHER', false, true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "formas_pagamento" WHERE "tipo" = 'VOUCHER' AND "deleted_at" IS NULL
);
