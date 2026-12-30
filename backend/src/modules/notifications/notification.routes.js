import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { id } from '../../utils/fields.js';
import { listNotifications, pushEnabled, syncNotifications, vapidPublicKey } from './notification.service.js';

const subscription = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(20).max(255), auth: z.string().min(10).max(255) }),
});

export const notificationRoutes = Router().use(authenticate)
  .get('/', async (req, res, next) => {
    try {
      const rows = await syncNotifications(pool, req.user);
      res.json({
        rows, count: rows.length, unread: rows.filter((r) => !r.read_at).length,
        vapid_public_key: vapidPublicKey, push_enabled: pushEnabled,
      });
    } catch (e) { next(e); }
  })
  .post('/:id/read', async (req, res, next) => {
    try {
      await pool.query('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2', [id.parse(req.params.id), req.user.id]);
      res.status(204).end();
    } catch (e) { next(e); }
  })
  .post('/read-all', async (req, res, next) => {
    try {
      await pool.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
      res.status(204).end();
    } catch (e) { next(e); }
  })
  .post('/subscriptions', async (req, res, next) => {
    try {
      const data = subscription.parse(req.body);
      await pool.query(
        `INSERT INTO notification_subscriptions (user_id, endpoint, p256dh, auth, last_used_at)
         VALUES ($1,$2,$3,$4,now())
         ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth, last_used_at = now()`,
        [req.user.id, data.endpoint, data.keys.p256dh, data.keys.auth],
      );
      res.status(201).json({ ok: true });
    } catch (e) { next(e); }
  })
  .delete('/subscriptions', async (req, res, next) => {
    try {
      await pool.query('DELETE FROM notification_subscriptions WHERE user_id = $1', [req.user.id]);
      res.status(204).end();
    } catch (e) { next(e); }
  });
