import { http } from '../services/http.js';
import { cacheClear, listOutbox, pendingCount, removeOutbox, updateOutbox } from './db.js';

let running = false;
let onUnauthorized = null;
let started = false;

export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

// envia a fila na ordem, reaproveitando a Idempotency-Key de cada item
export async function syncOutbox() {
  if (running || navigator.onLine === false) return { sent: 0, failed: 0 };
  running = true;
  let sent = 0;
  let failed = 0;
  try {
    for (const item of await listOutbox()) {
      if (item.status === 'failed') continue; // falha de validação só é reenviada manualmente
      try {
        await http(item.path, { method: item.method, body: item.body, key: item.key });
        await removeOutbox(item.id);
        sent += 1;
      } catch (e) {
        if (e.offline) break; // conexão caiu de novo: mantém como pendente
        if (e.status === 401) {
          onUnauthorized?.();
          break; // sessão expirou: mantém a fila até o novo login
        }
        await updateOutbox(item.id, { status: 'failed', error: e.message });
        failed += 1;
      }
    }
    if (sent) await cacheClear();
    window.dispatchEvent(new CustomEvent('offline-sync', { detail: { sent, failed } }));
    return { sent, failed };
  } finally {
    running = false;
  }
}

export async function retryOutboxItem(id) {
  await updateOutbox(id, { status: 'pending', error: null });
  return syncOutbox();
}

export function startSyncListener() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => { syncOutbox(); });
  setInterval(() => {
    if (navigator.onLine !== false && pendingCount()) syncOutbox();
  }, 30000);
}
