// Transporte HTTP puro (sem cache/fila offline); usado por api.js e pela sincronização
const API_BASE = ((import.meta.env ?? {}).VITE_API_URL || '/api').replace(/\/$/, '');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const uuid = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
export { API_BASE };

export async function http(path, { method = 'GET', body, key, retry = false } = {}) {
  const attempts = retry ? 3 : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: 'include',
        headers: { ...(body && { 'Content-Type': 'application/json' }), ...(key && { 'Idempotency-Key': key }) },
        body: body && JSON.stringify(body),
      });
    } catch {
      const err = new Error('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.');
      err.offline = true;
      throw err;
    }
    const text = await res.text().catch(() => '');
    const data = (() => { try { return text ? JSON.parse(text) : null; } catch { return null; } })();
    if (res.ok) return data;
    // 502/503/504 costumam vir do proxy ou do aquecimento do servidor: tenta de novo
    if (retry && attempt < attempts - 1 && [502, 503, 504].includes(res.status)) {
      await wait(1500 * (attempt + 1));
      continue;
    }
    const message = data?.error
      ?? (res.status === 504 ? 'O servidor demorou a responder. Tente novamente em alguns segundos.'
        : res.status >= 500 ? `Servidor temporariamente indisponível (${res.status}). Tente novamente em alguns segundos.`
          : `Não foi possível falar com o servidor (${res.status})`);
    throw Object.assign(new Error(message), { status: res.status });
  }
}
