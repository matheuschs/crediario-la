import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// schema temporário: não mexe nos dados de desenvolvimento
const schema = `teste_notif_${Date.now()}`;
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

let cookie;
const call = (path, body, method = body ? 'POST' : 'GET') => fetch(`http://localhost:${server.address().port}${path}`, {
  method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }) },
  body: body && JSON.stringify(body),
});

test('alertas de conta a pagar e parcela vencida (sem estoque), dedupe, leitura e inscrição', async () => {
  await createUser({ name: 'Admin', email: 'admin@n.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'admin@n.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];

  // estoque baixo não gera alerta
  const { categories, methods } = await (await call('/accounts/options')).json();
  const cat = categories.find((c) => c.classification === 'BUSINESS');
  await pool.query("INSERT INTO products (code, name, sale_price, cost_price, stock_quantity) VALUES ('P1', 'Produto', '10', '5', 0)");

  // conta vencida
  await call('/accounts', {
    description: 'Conta vencida', classification: 'BUSINESS', category_id: cat.id, amount: '80', due_date: '2020-01-10',
  });

  let res = await (await call('/notifications')).json();
  assert.equal(res.count, 1);
  assert.equal(res.rows[0].type, 'ACCOUNT_PAYABLE');
  assert.equal(res.unread, 1);
  assert.ok(res.rows.every((n) => n.type !== 'STOCK_LOW'));

  // chamadas repetidas não duplicam
  res = await (await call('/notifications')).json();
  assert.equal(res.count, 1);

  // parcela de crediário vencida gera o outro tipo de alerta
  const { rows: [admin] } = await pool.query("SELECT id FROM users WHERE email = 'admin@n.local'");
  const { rows: [customer] } = await pool.query(
    "INSERT INTO customers (full_name, cpf) VALUES ('Cliente Teste', '52998224725') RETURNING id",
  );
  const { rows: [sale] } = await pool.query(
    "INSERT INTO sales (customer_id, user_id, subtotal, financed_amount, status, sold_at) VALUES ($1,$2,50,50,'CONFIRMED',now()) RETURNING id",
    [customer.id, admin.id],
  );
  await pool.query("INSERT INTO installments (sale_id, number, amount, due_date) VALUES ($1,1,50,'2020-01-10')", [sale.id]);
  res = await (await call('/notifications')).json();
  assert.equal(res.count, 2);
  assert.deepEqual(res.rows.map((n) => n.type).sort(), ['ACCOUNT_PAYABLE', 'INSTALLMENT_DUE']);

  // marcar como lida (uma e depois todas)
  assert.equal((await call(`/notifications/${res.rows[0].id}/read`, undefined, 'POST')).status, 204);
  res = await (await call('/notifications')).json();
  assert.equal(res.unread, 1);
  assert.equal((await call('/notifications/read-all', undefined, 'POST')).status, 204);
  res = await (await call('/notifications')).json();
  assert.equal(res.unread, 0);

  // inscrição push e remoção no logout
  const sub = { endpoint: 'https://push.example/sub-1', keys: { p256dh: 'a'.repeat(40), auth: 'b'.repeat(24) } };
  assert.equal((await call('/notifications/subscriptions', sub)).status, 201);
  assert.equal(await pool.query('SELECT count(*)::int AS n FROM notification_subscriptions').then((r) => r.rows[0].n), 1);
  assert.equal((await call('/auth/logout', undefined, 'POST')).status, 204);
  assert.equal(await pool.query('SELECT count(*)::int AS n FROM notification_subscriptions').then((r) => r.rows[0].n), 0);

  // funcionário não recebe alertas financeiros
  await createUser({ name: 'Op', email: 'op@n.local', password: 'senha-forte-1', role: 'OPERATOR' });
  cookie = (await call('/auth/login', { email: 'op@n.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  res = await (await call('/notifications')).json();
  assert.equal(res.count, 0);
});
