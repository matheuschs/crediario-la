import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClockAlert, HandCoins, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import useDebounced from '../../hooks/useDebounced.js';
import PageHero from '../../components/PageHero.jsx';
import Stat from '../../components/Stat.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';
import { brl } from '../../components/MoneyFields.jsx';
import { addMonths, monthBounds, monthGrid, monthTitle } from '../../utils/calendar.js';

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const FILTERS = { all: 'Todos', RECEIVE: 'Cobrar cliente', PAY: 'Pagar conta', pending: 'Em aberto', done: 'Concluídos' };

export default function Calendar({ onNavigate }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [filter, setFilter] = useState('all');
  const [events, setEvents] = useState([]);
  const [today, setToday] = useState('');
  const [error, setError] = useState('');
  const term = useDebounced(filter);

  const grid = useMemo(() => monthGrid(year, month), [year, month]);
  const bounds = useMemo(() => monthBounds(year, month), [year, month]);
  const gridBounds = useMemo(() => ({ from: grid[0].date, to: grid.at(-1).date }), [grid]);

  useEffect(() => {
    api(`/calendar?from=${gridBounds.from}&to=${gridBounds.to}`)
      .then((res) => { setEvents(Array.isArray(res?.rows) ? res.rows : []); setToday(res?.today ?? ''); setError(''); })
      .catch((e) => setError(e.message));
  }, [gridBounds.from, gridBounds.to]);

  const visible = useMemo(() => events.filter((e) =>
    term === 'all'
    || (term === 'pending' && !e.done)
    || (term === 'done' && e.done)
    || e.kind === term), [events, term]);
  const byDate = useMemo(() => {
    const map = new Map();
    for (const e of visible) {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date).push(e);
    }
    return map;
  }, [visible]);

  const inMonth = useMemo(() => events.filter((e) => e.date >= bounds.from && e.date <= bounds.to), [events, bounds]);
  const toReceive = inMonth.filter((e) => e.kind === 'RECEIVE' && !e.done).reduce((s, e) => s + Number(e.balance ?? 0), 0);
  const toPay = inMonth.filter((e) => e.kind === 'PAY' && !e.done).reduce((s, e) => s + Number(e.balance ?? 0), 0);
  const overdue = inMonth.filter((e) => e.overdue).length;
  const done = inMonth.filter((e) => e.done).length;

  const shift = (delta) => { const next = addMonths(year, month, delta); setYear(next.year); setMonth(next.month); };
  const goToday = () => {
    const [y, m] = (today || new Date().toISOString().slice(0, 10)).split('-').map(Number);
    setYear(y); setMonth(m - 1);
  };

  return (
    <>
      <PageHero icon={CalendarDays} tone="teal" title="Calendário" subtitle={`Compromissos de ${monthTitle(year, month)}. Clique em um dia para ver a lista do que fazer.`}>
        <button type="button" onClick={goToday}>Hoje</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={HandCoins} tone="green" label="A receber no mês" value={brl(toReceive)} foot="Parcelas de clientes em aberto" />
        <Stat icon={Wallet} tone="red" label="A pagar no mês" value={brl(toPay)} foot="Contas em aberto" />
        <Stat icon={ClockAlert} tone="amber" label="Vencidos" value={overdue} foot="Ainda não concluídos" />
        <Stat icon={CheckCircle2} tone="teal" label="Concluídos" value={done} foot="Já recebidos ou pagos" />
      </div>

      <div className="cal-toolbar">
        <div className="cal-month">
          <button type="button" aria-label="Mês anterior" onClick={() => shift(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
          <strong>{monthTitle(year, month)}</strong>
          <button type="button" aria-label="Mês seguinte" onClick={() => shift(1)}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
        <label>Mostrar
          <SearchSelect value={filter} onChange={(e) => setFilter(e.target.value)} options={pairs(FILTERS)} />
        </label>
        <button type="button" className="clear" onClick={() => { setFilter('all'); goToday(); }}>Limpar filtros</button>
      </div>

      <section className="table-card cal-card">
        <h2><CalendarDays size={18} aria-hidden="true" /> Grade do mês</h2>
        <div className="cal-grid" role="grid" aria-label={`Calendário de ${monthTitle(year, month)}`}>
          {WEEK.map((d) => <div className="cal-weekday" key={d}>{d}</div>)}
          {grid.map((cell) => {
            const list = byDate.get(cell.date) ?? [];
            const todayCell = cell.date === today;
            return (
              <button type="button" key={cell.date}
                className={`cal-cell${cell.inMonth ? '' : ' outside'}${todayCell ? ' today' : ''}`}
                onClick={() => onNavigate('calendar-day', { day: cell.date })}
                aria-label={`Ver compromissos de ${cell.date}: ${list.length} item(ns)`}>
                <span className="cal-daynum">{cell.day}</span>
                <span className="cal-dots">
                  {list.some((e) => !e.done && e.kind === 'RECEIVE') && <i className="dot green" />}
                  {list.some((e) => !e.done && e.kind === 'PAY') && <i className="dot red" />}
                  {list.some((e) => e.done) && <i className="dot teal" />}
                </span>
                <span className="cal-items">
                  {list.slice(0, 2).map((e) => (
                    <span key={e.id} className={`cal-chip ${e.done ? 'done' : e.overdue ? 'overdue' : e.kind === 'RECEIVE' ? 'receive' : 'pay'}`}>
                      {e.done && <CheckCircle2 size={12} aria-hidden="true" />}
                      {e.kind === 'RECEIVE' ? '↑' : '↓'} {e.title}
                    </span>
                  ))}
                  {list.length > 2 && <span className="cal-more">+{list.length - 2} outros</span>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="note cal-legend">
          <span><i className="dot green" /> Cobrar cliente</span>
          <span><i className="dot red" /> Pagar conta</span>
          <span><i className="dot teal" /> Concluído</span>
        </p>
      </section>
    </>
  );
}
