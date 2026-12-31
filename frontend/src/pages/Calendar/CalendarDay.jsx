import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, CheckCircle2, ClockAlert, HandCoins, ListChecks, Receipt, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import PageHero from '../../components/PageHero.jsx';
import Stat from '../../components/Stat.jsx';
import { brl } from '../../components/MoneyFields.jsx';
import { dayTitle } from '../../utils/calendar.js';

const STATUS = { done: 'Concluído', overdue: 'Vencido', open: 'Em aberto' };

export default function CalendarDay({ day, onNavigate, onBack }) {
  const [events, setEvents] = useState([]);
  const [today, setToday] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/calendar?from=${day}&to=${day}`)
      .then((res) => { setEvents(Array.isArray(res?.rows) ? res.rows : []); setToday(res?.today ?? ''); setError(''); })
      .catch((e) => setError(e.message));
  }, [day]);

  const receive = events.filter((e) => e.kind === 'RECEIVE' && !e.done).reduce((s, e) => s + Number(e.balance ?? 0), 0);
  const pay = events.filter((e) => e.kind === 'PAY' && !e.done).reduce((s, e) => s + Number(e.balance ?? 0), 0);
  const done = useMemo(() => events.filter((e) => e.done).length, [events]);
  const overdue = events.filter((e) => e.overdue).length;

  function open(e) {
    onNavigate(e.tab, e.kind === 'RECEIVE' ? { customer: e.customer_id } : { account: e.account_id });
  }

  return (
    <>
      <PageHero icon={CalendarDays} tone="teal" title={dayTitle(day)} subtitle="O que precisa ser feito neste dia. Clique em um compromisso para abrir o registro.">
        <button type="button" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Voltar ao calendário</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={HandCoins} tone="green" label="A cobrar" value={brl(receive)} foot="Parcelas de clientes" />
        <Stat icon={Wallet} tone="red" label="A pagar" value={brl(pay)} foot="Contas do dia" />
        <Stat icon={CheckCircle2} tone="teal" label="Concluídos" value={done} foot="Já recebidos ou pagos" />
        <Stat icon={ClockAlert} tone="amber" label="Vencidos" value={overdue} foot="Ainda em aberto" />
      </div>

      <section className="table-card">
        <h2><ListChecks size={18} aria-hidden="true" /> Compromissos de {today === day ? 'hoje' : day.split('-').reverse().join('/')}</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Tipo</th><th>Compromisso</th><th>Valor</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className={e.done ? 'cal-done-row' : undefined}>
                  <td><span className={`cat ${e.kind === 'RECEIVE' ? 'green' : 'red'}`}>
                    {e.kind === 'RECEIVE' ? <HandCoins size={14} aria-hidden="true" /> : <Receipt size={14} aria-hidden="true" />}
                    {' '}{e.kind === 'RECEIVE' ? 'Cobrar cliente' : 'Pagar conta'}</span></td>
                  <td><span className="desc"><span><strong className={e.done ? 'cal-done-title' : undefined}>{e.title}</strong><small>{e.subtitle}</small></span></span></td>
                  <td className="num">{brl(e.done ? 0 : (e.balance ?? e.amount))}</td>
                  <td>
                    <span className={`badge ${e.done ? 'confirmed' : e.overdue ? 'cancelled' : ''}`}>
                      {e.done && <CheckCircle2 size={13} aria-hidden="true" />} {STATUS[e.done ? 'done' : e.overdue ? 'overdue' : 'open']}
                    </span>
                  </td>
                  <td className="actions"><button type="button" onClick={() => open(e)}>
                    {e.kind === 'RECEIVE' ? 'Abrir ficha' : 'Abrir conta'}
                  </button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!events.length && <div className="empty"><strong>Nenhum compromisso neste dia</strong><span>Não há parcelas de clientes nem contas com vencimento nesta data.</span></div>}
      </section>
    </>
  );
}
