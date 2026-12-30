import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool } from '../src/config/database.js';
import { createUser } from '../src/modules/users/users.service.js';

const server = app.listen(0);
const stamp = Date.now();
const users = [];
const customerIds = [];
let productId;
after(async () => {
  // o histórico é imutável: o gatilho só é desligado para limpar o banco de desenvolvimento
  await pool.query('ALTER TABLE stock_movements DISABLE TRIGGER stock_movements_immutable');
  await pool.query('DELETE FROM stock_movements WHERE product_id = $1', [productId ?? 0]);
  await pool.query('ALTER TABLE stock_movements ENABLE TRIGGER stock_movements_immutable');
  await pool.query('DELETE FROM products WHERE id = $1', [productId ?? 0]);
  await pool.query('DELETE FROM customers WHERE id = ANY($1)', [customerIds]);
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]);
  await pool.end();
  server.close();
});

async function session(role, tag = '') {
  const email = `${role}${tag}${stamp}@cadastros.local`;
  users.push((await createUser({ name: role, email, password: 'senha-forte-1', role })).id);
  const res = await call('/auth/login', null, { email, password: 'senha-forte-1' });
  return res.headers.get('set-cookie').split(';')[0];
}
function call(path, cookie, body, method = body ? 'POST' : 'GET') {
  return fetch(`http://localhost:${server.address().port}${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }) }, body: body && JSON.stringify(body),
  });
}

test('cadastros, permissões e estoque', async () => {
  const admin = await session('ADMIN');
  const operator = await session('OPERATOR');
  assert.equal((await call('/customers', operator, { full_name: 'X', cpf: '111.111.111-11' })).status, 400);

  const product = { name: `Produto ${stamp}`, cost_price: '10,50', sale_price: '20', initial_quantity: '3' };
  assert.equal((await call('/products', operator, product)).status, 403);
  const created = await (await call('/products', admin, product)).json();
  productId = created.id;
  assert.equal(created.stock_quantity, 3);
  const [seen] = (await (await call(`/products?q=${stamp}`, operator)).json()).rows;
  assert.equal(seen.cost_price, undefined);

  // tela de produtos: lista com filtros e resumo; o custo só aparece para o empresário
  const asAdmin = await (await call(`/products/list?q=${stamp}&stock=low`, admin)).json();
  assert.deepEqual([asAdmin.count, asAdmin.rows[0].cost_price], [1, '10.50']);
  const asOperator = await (await call(`/products/list?q=${stamp}`, operator)).json();
  assert.equal(asOperator.rows[0].cost_price, undefined);
  assert.equal((await (await call(`/products/list?q=${stamp}&stock=out`, admin)).json()).count, 0);
  assert.equal(typeof (await (await call('/products/summary', admin)).json()).cost_value, 'string');
  assert.equal((await (await call('/products/summary', operator)).json()).cost_value, undefined);

  // duas baixas simultâneas de 2 sobre 3 peças: só uma pode passar
  const body = { product_id: productId, quantity_delta: -2, reason: 'teste' };
  const results = await Promise.all([call('/stock/adjustments', admin, body), call('/stock/adjustments', admin, body)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 422]);
  await assert.rejects(pool.query('DELETE FROM stock_movements WHERE product_id = $1', [productId]));
});

test('CPF é opcional, mas continua validado e único quando informado', async () => {
  const admin = await session('ADMIN', 'cpf');
  const first = await call('/customers', admin, { full_name: `Sem CPF 1 ${stamp}` });
  const second = await call('/customers', admin, { full_name: `Sem CPF 2 ${stamp}`, cpf: '' });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const [c1, c2] = await Promise.all([first.json(), second.json()]);
  customerIds.push(c1.id, c2.id);
  assert.equal(c1.cpf, null);
  assert.equal(c2.cpf, null);

  assert.equal((await call('/customers', admin, { full_name: 'Inválido', cpf: '111.111.111-11' })).status, 400);
  const withCpf = await call('/customers', admin, { full_name: `Com CPF ${stamp}`, cpf: '529.982.247-25' });
  assert.equal(withCpf.status, 201);
  customerIds.push((await withCpf.json()).id);
  assert.equal((await call('/customers', admin, { full_name: 'Duplicado', cpf: '529.982.247-25' })).status, 409);

  // limpar CPF de um cliente existente também é permitido
  const cleared = await call(`/customers/${c1.id}`, admin, { full_name: c1.full_name, cpf: '' }, 'PATCH');
  assert.equal(cleared.status, 200);
});
