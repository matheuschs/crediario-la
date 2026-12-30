// Service Worker para notificações push (Web Push / PWA)
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* payload inválido */ }
  const title = payload.title || 'Gestão financeira';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || 'Abra o sistema para conferir.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || 'financeiro-alerta',
    data: { url: payload.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        await client.navigate(url);
        return client.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
