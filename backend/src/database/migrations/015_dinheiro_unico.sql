-- Dinheiro da loja e do banco passam a ser um único saldo.
-- Consolida a abertura (se havia uma em cada local, soma na da loja) e
-- migra todos os lançamentos para o local único, preservando o histórico.
-- O gatilho de imutabilidade é desligado só dentro desta transação de migração.
ALTER TABLE cash_transactions DISABLE TRIGGER cash_immutable;

DO $$
DECLARE
  bank_opening cash_transactions%ROWTYPE;
  drawer_opening cash_transactions%ROWTYPE;
BEGIN
  SELECT * INTO bank_opening FROM cash_transactions
    WHERE source_type = 'OPENING' AND money_location = 'BANK' AND reversal_of_id IS NULL LIMIT 1;
  SELECT * INTO drawer_opening FROM cash_transactions
    WHERE source_type = 'OPENING' AND money_location = 'DRAWER' AND reversal_of_id IS NULL LIMIT 1;

  IF bank_opening.id IS NOT NULL AND drawer_opening.id IS NOT NULL THEN
    UPDATE cash_transactions SET amount = amount + bank_opening.amount WHERE id = drawer_opening.id;
    DELETE FROM cash_transactions WHERE id = bank_opening.id;
  ELSIF bank_opening.id IS NOT NULL THEN
    UPDATE cash_transactions SET money_location = 'DRAWER' WHERE id = bank_opening.id;
  END IF;
END $$;

UPDATE cash_transactions SET money_location = 'DRAWER' WHERE money_location = 'BANK';

ALTER TABLE cash_transactions ENABLE TRIGGER cash_immutable;

ALTER TABLE cash_transactions DROP CONSTRAINT cash_transactions_money_location_check;
ALTER TABLE cash_transactions ADD CONSTRAINT cash_transactions_money_location_check CHECK (money_location = 'DRAWER');
