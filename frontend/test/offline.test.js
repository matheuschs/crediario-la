import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

globalThis.navigator = { onLine: true };
globalThis.window = { dispatchEvent() {}, addEventListener() {}, location: { pathname: '/', search: '', origin: 'http://localhost' } };
globalThis.crypto ??= (await import('node:crypto')).webcrypto;

const db = await import('../src/offline/db.js');
const { api } = await import('../src/services/api.js');

beforeEach(async () => {
  await db.bindUser('1');
  await db.clearAll();
  globalThis.navigator.onLine = true;
});

test('cache de GET: guarda quando online e devolve quando offline', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ rows: [{ id: 1 }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  assert.deepEqual(await api('/credit/customers'), { rows: [{ id: 1 }] });
  globalThis.navigator.onLine = false;
  assert.deepEqual(await api('/credit/customers'), { rows: [{ id: 1 }] });
  assert.equal(calls, 1);
});

test('escrita offline entra na fila com Idempotency-Key e preserva o cache de leitura', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ rows: [] }), { status: 200 });
  await api('/dashboard');
  globalThis.fetch = async () => { throw new Error('offline'); };
  globalThis.navigator.onLine = false;
  const first = await api('/cash/manual', { method: 'POST', body: { amount: '10' }, key: 'chave-1' });
  const second = await api('/cash/manual', { method: 'POST', body: { amount: '10' }, key: 'chave-1' });
  assert.equal(first.queued, true);
  assert.equal(first.key, 'chave-1');
  const items = await db.listOutbox();
  assert.equal(items.length, 2);
  assert.ok(items.every((i) => i.key === 'chave-1' && i.status === 'pending'));
  assert.equal(await db.pendingCount(), 2);
  assert.deepEqual(await db.cacheGet('GET /dashboard'), { rows: [] });
});

test('isolamento por usuário: trocar de conta apaga cache e fila anteriores', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 });
  await api('/dashboard');
  globalThis.navigator.onLine = false;
  await api('/cash/manual', { method: 'POST', body: { amount: '10' } });
  assert.equal(await db.pendingCount(), 1);
  await db.bindUser('2');
  assert.equal(await db.pendingCount(), 0);
  assert.equal(await db.cacheGet('GET /dashboard'), undefined);
});
