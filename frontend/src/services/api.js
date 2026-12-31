import { http, uuid } from './http.js';
import { cacheClear, cacheGet, cacheSet, enqueue } from '../offline/db.js';

// API offline-first:
// - GET tenta a rede e guarda o último resultado no IndexedDB; sem rede devolve o cache
// - POST/PATCH/DELETE sem rede entram na fila com Idempotency-Key e são enviados ao reconectar
export async function api(path, { method = 'GET', body, key, retry = false, offline = true } = {}) {
  const cacheKey = `GET ${path}`;
  if (method === 'GET') {
    if (navigator.onLine === false) {
      const cached = await cacheGet(cacheKey);
      if (cached !== undefined) return cached;
      throw new Error('Sem conexão e sem dados salvos para esta tela.');
    }
    try {
      const data = await http(path, { method, retry });
      await cacheSet(cacheKey, data);
      return data;
    } catch (e) {
      if (e.offline) {
        const cached = await cacheGet(cacheKey);
        if (cached !== undefined) return cached;
      }
      throw e;
    }
  }

  if (navigator.onLine !== false) {
    try {
      const data = await http(path, { method, body, key, retry });
      await cacheClear();
      return data;
    } catch (e) {
      if (!e.offline || !offline) throw e;
    }
  }

  const idempotencyKey = key ?? uuid();
  await enqueue({ method, path, body, key: idempotencyKey });
  window.dispatchEvent(new CustomEvent('offline-queued'));
  return { queued: true, key: idempotencyKey };
}
