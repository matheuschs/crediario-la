import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate } from '../../middlewares/auth.middleware.js';

const query = z.object({ from: z.string().date(), to: z.string().date() });
const CLASS = { PERSONAL: 'Pessoal', BUSINESS: 'Empresa' };
// o driver pg devolve DATE como Date (UTC) ou string, dependendo da configuração
const dayStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

// agenda automática: parcelas de clientes (cobrar) e contas a pagar,
// incluindo as já concluídas para o dia mostrar o que foi feito
export const calendarRoutes = Router().use(authenticate).get('/', async (req, res, next) => {
  try {
    const { from, to } = query.parse(req.query);
    const { rows: [clock] } = await pool.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today", [env.STORE_TIMEZONE]);
    const today = clock.today;
    const rows = [];

    const { rows: installments } = await pool.query(
      `SELECT v.id, v.sale_id, v.number, v.amount, v.due_date, v.balance, v.customer_id, c.full_name
       FROM v_installment_balances v
       JOIN customers c ON c.id = v.customer_id
       WHERE v.status = 'ACTIVE' AND v.due_date BETWEEN $1::date AND $2::date
       ORDER BY v.due_date, c.full_name, v.number`,
      [from, to],
    );
    for (const i of installments) {
      const date = dayStr(i.due_date);
      const done = Number(i.balance) <= 0;
      rows.push({
        id: `installment:${i.id}`, kind: 'RECEIVE', date,
        title: i.full_name, subtitle: `Parcela ${i.number} · Crediário`,
        amount: i.amount, balance: i.balance, done, overdue: !done && date < today,
        tab: 'credit', customer_id: String(i.customer_id), sale_id: String(i.sale_id),
      });
    }

    // contas a pagar são visão do empresário (OPERATOR não acessa Contas)
    if (req.user.role === 'ADMIN') {
      const { rows: accounts } = await pool.query(
        `SELECT id, description, amount, due_date, balance, classification, installment_number, installment_total
         FROM v_account_balances
         WHERE status = 'ACTIVE' AND due_date BETWEEN $1::date AND $2::date
         ORDER BY due_date, description`,
        [from, to],
      );
      for (const a of accounts) {
        const date = dayStr(a.due_date);
        const done = Number(a.balance) <= 0;
        rows.push({
          id: `account:${a.id}`, kind: 'PAY', date,
          title: a.description,
          subtitle: `${a.installment_total > 1 ? `Parcela ${a.installment_number}/${a.installment_total} · ` : ''}Conta · ${CLASS[a.classification] ?? a.classification}`,
          amount: a.amount, balance: a.balance, done, overdue: !done && date < today,
          tab: 'accounts', account_id: String(a.id),
        });
      }
    }

    rows.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
    res.json({ rows, today, from, to });
  } catch (e) { next(e); }
});
