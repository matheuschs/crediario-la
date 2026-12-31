import Dexie from 'dexie';

// Cache de leitura + fila de escritas (outbox), isolados por usuário do aparelho
export const db = new Dexie('financeiro-offline');
db.version(1).stores({
  cache: 'key, updated_at',
  outbox: '++id, key, status, created_at, userId',
  meta: 'key',
});

let currentUserId = '';

// Trocar de usuário no mesmo navegador apaga o cache/fila do anterior (LGPD / segurança)
export async function bindUser(userId) {
  const id = String(userId ?? '');
  if (currentUserId === id) return;
  const saved = (await db.meta.get('user_id'))?.value ?? '';
  if (saved && saved !== id) await clearAll();
  currentUserId = id;
  await db.meta.put({ key: 'user_id', value: id });
}

export async function clearAll() {
  await Promise.all([db.cache.clear(), db.outbox.clear()]);
}

const userKey = (key) => `${currentUserId}:${key}`;

export async function cacheGet(key) {
  return (await db.cache.get(userKey(key)))?.data;
}

export async function cacheSet(key, data) {
  await db.cache.put({ key: userKey(key), data, updated_at: Date.now() });
}

export async function cacheClear() {
  await db.cache.where('key').startsWith(`${currentUserId}:`).delete();
}

export async function enqueue({ method, path, body, key }) {
  return db.outbox.add({
    key, method, path, body, userId: currentUserId,
    created_at: Date.now(), status: 'pending', error: null,
  });
}

export async function listOutbox() {
  return db.outbox.where('userId').equals(currentUserId).sortBy('id');
}

export async function pendingCount() {
  return db.outbox.where('userId').equals(currentUserId).filter((x) => x.status !== 'failed').count();
}

export async function updateOutbox(id, patch) {
  return db.outbox.update(id, patch);
}

export async function removeOutbox(id) {
  return db.outbox.delete(id);
}
