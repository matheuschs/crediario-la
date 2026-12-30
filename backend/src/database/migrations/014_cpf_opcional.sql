-- CPF deixa de ser obrigatório; a UNIQUE continua impedindo CPF duplicado
-- (no PostgreSQL, múltiplos NULL não violam uma constraint UNIQUE).
UPDATE customers SET cpf = NULL WHERE btrim(cpf) = '';
ALTER TABLE customers ALTER COLUMN cpf DROP NOT NULL;
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_cpf_check;
ALTER TABLE customers ADD CONSTRAINT customers_cpf_check CHECK (cpf IS NULL OR cpf ~ '^[0-9]{11}$');
