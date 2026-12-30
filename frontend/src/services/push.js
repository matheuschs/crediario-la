// Registro do Service Worker e inscrição em Web Push (mobile e desktop)
const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupported = () =>
  typeof window !== 'undefined'
  && 'serviceWorker' in navigator
  && 'PushManager' in window
  && 'Notification' in window;

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await registerServiceWorker();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function subscribePush(publicKey) {
  if (!pushSupported() || !publicKey) throw new Error('Notificações push não estão disponíveis neste navegador');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Permissão de notificação não concedida pelo navegador');
  const reg = await registerServiceWorker();
  if (!reg) throw new Error('Não foi possível registrar o service worker');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  }
  return sub;
}

export async function unsubscribePush() {
  const sub = await currentSubscription();
  if (sub) await sub.unsubscribe();
}

export const iosNeedsInstall = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream && !navigator.standalone;
