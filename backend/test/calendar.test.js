import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

const schema = `teste_cal_${Date.now()}`;
const root = new pg.Client({ connectionString: process.env.DATABASE_URL });
await root.connect();
await root.query(`CREATE SCHEMA ${schema}`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
process.env.DATABASE_URL = url.href;
execFileSync(process.execPath, ['src/database/migrate.js'], { env: process.env });
const { app } = await import('../src/app.js');
const { pool } = await import('../src/config/database.js');
const { createUser } = await import('../src/modules/users/users.service.js');
const server = app.listen(0);
after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

const login = async (email) => {
  const res = await fetch(`http://localhost:${server.address().port}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'senha-forte-1' }),
  });
  return res.headers.get('set-cookie').split(';')[0];
};
const getCalendar = async (cookie) => (await fetch(
  `http://localhost:${server.address().port}/calendar?from=2020-01-01&to=2030-01-01`, { headers: { cookie } },
)).json();

test('calendário lista parcelas e contas, marca concluídos e respeita perfil', async () => {
  await createUser({ name: 'Admin', email: 'admin@c.local', password: 'senha-forte-1', role: 'ADMIN' });
  await createUser({ name: 'Op', email: 'op@c.local', password: 'senha-forte-1', role: 'OPERATOR' });
  const admin = await login('admin@c.local');
  const op = await login('op@c.local');

  const { rows: [user] } = await pool.query("SELECT id FROM users WHERE email = 'admin@c.local'");
  const { rows: [customer] } = await pool.query(
    "INSERT INTO customers (full_name, cpf) VALUES ('Maria Calendário', '52998224725') RETURNING id",
  );
  const { rows: [sale] } = await pool.query(
    "INSERT INTO sales (customer_id, user_id, subtotal, financed_amount, status, sold_at) VALUES ($1,$2,100,100,'CONFIRMED',now()) RETURNING id",
    [customer.id, user.id],
  );
  await pool.query("INSERT INTO installments (sale_id, number, amount, due_date) VALUES ($1,1,50,'2026-01-10'),($1,2,50,'2026-02-10')", [sale.id]);
  // quita a parcela 1
  const { rows: [method] } = await pool.query("SELECT id FROM payment_methods WHERE code = 'CASH'");
  const { rows: [payment] } = await pool.query(
    "INSERT INTO payments (sale_id, payment_method_id, amount, received_amount, status, paid_at, user_id) VALUES ($1,$2,50,50,'VALID',now(),$3) RETURNING id",
    [sale.id, method.id, user.id],
  );
  const { rows: [inst1] } = await pool.query("SELECT id FROM installments WHERE sale_id = $1 AND number = 1", [sale.id]);
  await pool.query('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES ($1,$2,50)', [payment.id, inst1.id]);

  // conta paga e conta em aberto
  const { rows: [category] } = await pool.query("SELECT id FROM expense_categories WHERE kind = 'ACCOUNT' LIMIT 1");
  const { rows: [paidAccount] } = await pool.query(
    "INSERT INTO accounts_payable (description, classification, category_id, amount, due_date, status, user_id) VALUES ('Conta paga','BUSINESS',$1,30,'2026-01-10','ACTIVE',$2) RETURNING id",
    [category.id, user.id],
  );
  await pool.query(
    "INSERT INTO account_payments (account_id, payment_method_id, amount, user_id) VALUES ($1,$2,30,$3)",
    [paidAccount.id, method.id, user.id],
  );
  await pool.query(
    "INSERT INTO accounts_payable (description, classification, category_id, amount, due_date, status, user_id) VALUES ('Conta futura','BUSINESS',$1,70,'2026-03-15','ACTIVE',$2)",
    [category.id, user.id],
  );
  // estoque zero não gera evento
  await pool.query("INSERT INTO products (code, name, sale_price, cost_price, stock_quantity) VALUES ('P1','Produto','10','5',0)");

  const adminCal = await getCalendar(admin);
  assert.match(adminCal.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(adminCal.rows.length, 4);
  assert.deepEqual(adminCal.rows.map((e) => `${e.kind}:${e.title}:${e.done ? 'done' : 'open'}`).sort(), [
    'PAY:Conta futura:open',
    'PAY:Conta paga:done',
    'RECEIVE:Maria Calendário:done',
    'RECEIVE:Maria Calendário:open',
  ]);
  assert.ok(adminCal.rows.every((e) => e.tab === (e.kind === 'RECEIVE' ? 'credit' : 'accounts')));
  assert.ok(adminCal.rows.some((e) => e.kind === 'RECEIVE' && e.customer_id === String(customer.id)));
  assert.ok(adminCal.rows.some((e) => e.kind === 'PAY' && e.overdue === false));

  const opCal = await getCalendar(op);
  assert.equal(opCal.rows.length, 2);
  assert.ok(opCal.rows.every((e) => e.kind === 'RECEIVE'));
});
