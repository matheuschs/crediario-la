import * as webpush from 'web-push';
import { env } from '../../config/env.js';

export const pushEnabled = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
export const vapidPublicKey = env.VAPID_PUBLIC_KEY ?? null;
if (pushEnabled) {
  const subject = /^(mailto:|https?:\/\/)/i.test(env.VAPID_SUBJECT)
    ? env.VAPID_SUBJECT
    : `mailto:${env.VAPID_SUBJECT}`;
  webpush.setVapidDetails(subject, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
}

const brl = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function sendPushToUser(db, userId, alert) {
  if (!pushEnabled) return;
  const { rows } = await db.query('SELECT endpoint, p256dh, auth FROM notification_subscriptions WHERE user_id = $1', [userId]);
  // sem CPF, nomes nem valores na tela de bloqueio do celular
  const body = alert.type === 'INSTALLMENT_DUE'
    ? 'Abra o sistema para conferir as parcelas vencidas.'
    : 'Abra o sistema para conferir as contas a pagar.';
  const payload = JSON.stringify({ title: alert.title, body, url: alert.link ?? '/', tag: alert.dedupe_key });
  await Promise.all(rows.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload, { TTL: 3600 },
      );
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) {
        await db.query('DELETE FROM notification_subscriptions WHERE endpoint = $1', [sub.endpoint]);
      }
    }
  }));
}

export async function listNotifications(db, userId) {
  const { rows } = await db.query(
    'SELECT id, type, title, body, link, dedupe_key, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC',
    [userId],
  );
  return rows;
}

// gera/manutenção dos alertas vigentes de hoje (parcelas a receber e contas a pagar)
export async function syncNotifications(db, user) {
  if (user.role !== 'ADMIN') return [];
  const { rows: [clock] } = await db.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS day", [env.STORE_TIMEZONE]);
  const day = clock.day;
  const desired = new Map();

  const { rows: [due] } = await db.query(
    `SELECT count(*)::int AS qty, coalesce(sum(balance), 0)::numeric(14,2) AS total
     FROM v_installment_balances WHERE status = 'ACTIVE' AND due_date < $1::date AND balance > 0`, [day],
  );
  if (due.qty > 0) {
    const key = `installment_due:${day}`;
    desired.set(key, {
      type: 'INSTALLMENT_DUE', dedupe_key: key, link: '/?tab=credit',
      title: due.qty === 1 ? '1 parcela de cliente vencida' : `${due.qty} parcelas de clientes vencidas`,
      body: `Total a receber: ${brl(due.total)}. Abra o Crediário para conferir.`,
    });
  }

  const { rows: [accounts] } = await db.query(
    `SELECT count(*)::int AS qty, coalesce(sum(balance), 0)::numeric(14,2) AS total
     FROM v_account_balances WHERE status = 'ACTIVE' AND balance > 0 AND due_date <= ($1::date + 7)`, [day],
  );
  if (accounts.qty > 0) {
    const key = `account_payable:${day}`;
    desired.set(key, {
      type: 'ACCOUNT_PAYABLE', dedupe_key: key, link: '/?tab=accounts',
      title: accounts.qty === 1 ? '1 conta a pagar' : `${accounts.qty} contas a pagar`,
      body: `Vencidas ou a vencer em até 7 dias: ${brl(accounts.total)}. Abra Contas para conferir.`,
    });
  }

  // alertas resolvidos ou de dias anteriores saem da lista
  await db.query('DELETE FROM notifications WHERE user_id = $1 AND NOT (dedupe_key = ANY($2))', [user.id, [...desired.keys()]]);

  for (const alert of desired.values()) {
    const { rows } = await db.query(
      `INSERT INTO notifications (user_id, type, title, body, link, dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING *`,
      [user.id, alert.type, alert.title, alert.body, alert.link, alert.dedupe_key],
    );
    if (rows[0]) await sendPushToUser(db, user.id, rows[0]);
  }
  return listNotifications(db, user.id);
}
