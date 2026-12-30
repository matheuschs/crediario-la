import { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, CalendarClock, CheckCheck, HandCoins, Search } from 'lucide-react';
import { api } from '../../services/api.js';
import useDebounced from '../../hooks/useDebounced.js';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';
import { currentSubscription, iosNeedsInstall, pushSupported, subscribePush, unsubscribePush } from '../../services/push.js';

const TYPES = { INSTALLMENT_DUE: 'Parcela a receber', ACCOUNT_PAYABLE: 'Conta a pagar' };
const PAGE = 10;

export default function Alerts({ onNavigate, onUnread }) {
  const [data, setData] = useState({ rows: [], count: 0, unread: 0, push_enabled: false, vapid_public_key: null });
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [subscribed, setSubscribed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const term = useDebounced(search.trim().toLowerCase());

  const load = () => api('/notifications').then((res) => {
    setData({ ...res, rows: Array.isArray(res?.rows) ? res.rows : [], count: Number(res?.count ?? 0) });
    onUnread?.(res?.unread ?? 0);
    setError('');
  }).catch((e) => setError(e.message));

  useEffect(() => {
    load();
    pushSupported() && currentSubscription().then((s) => setSubscribed(Boolean(s))).catch(() => {});
  }, []);
  useEffect(() => { setPage(1); }, [term, type]);

  const rows = useMemo(() => data.rows.filter((n) =>
    (!type || n.type === type)
    && (!term || `${n.title} ${n.body}`.toLowerCase().includes(term))), [data.rows, term, type]);
  const view = rows.slice((page - 1) * PAGE, page * PAGE);

  async function togglePush() {
    setBusy(true);
    setError('');
    try {
      if (subscribed) {
        await unsubscribePush();
        await api('/notifications/subscriptions', { method: 'DELETE' });
        setSubscribed(false);
      } else {
        if (!data.push_enabled || !data.vapid_public_key) throw new Error('Notificações push não configuradas no servidor');
        const sub = await subscribePush(data.vapid_public_key);
        await api('/notifications/subscriptions', { method: 'POST', body: sub.toJSON() });
        setSubscribed(true);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function markRead(n) {
    if (n.read_at) return;
    try { await api(`/notifications/${n.id}/read`, { method: 'POST' }); await load(); }
    catch (e) { setError(e.message); }
  }
  async function markAll() {
    try { await api('/notifications/read-all', { method: 'POST' }); await load(); }
    catch (e) { setError(e.message); }
  }
  function open(n) {
    markRead(n);
    const tab = new URL(n.link ?? '/', window.location.origin).searchParams.get('tab');
    if (tab) onNavigate?.(tab);
  }

  return (
    <>
      <PageHero icon={Bell} tone="amber" title="Alertas" subtitle="Avisos de parcelas de clientes a receber e contas a pagar.">
        <button type="button" onClick={markAll} disabled={!data.unread}><CheckCheck size={16} aria-hidden="true" /> Marcar todas como lidas</button>
        {pushSupported() && (
          <button disabled={busy || (!subscribed && !data.push_enabled)} onClick={togglePush}>
            {subscribed ? <BellOff size={16} aria-hidden="true" /> : <BellRing size={16} aria-hidden="true" />}
            {subscribed ? 'Desativar notificações' : 'Ativar notificações'}
          </button>
        )}
      </PageHero>
      {error && <p role="alert">{error}</p>}
      {iosNeedsInstall() && subscribed && (
        <p className="note">No iPhone, para receber notificações com o app fechado, toque em <strong>Compartilhar → Adicionar à Tela de Início</strong> e abra pelo ícone instalado.</p>
      )}
      {!data.push_enabled && <p className="note">Notificações push ainda não configuradas no servidor; os alertas continuam disponíveis nesta aba.</p>}

      <div className="stats">
        <Stat icon={Bell} tone="amber" label="Alertas ativos" value={data.rows.length} foot="Avisos vigentes" />
        <Stat icon={BellRing} tone="blue" label="Não lidos" value={data.unread} foot="Aguardando conferência" />
        <Stat icon={CalendarClock} tone="teal" label="Notificações" value={subscribed ? 'Ativas' : 'Desativadas'} foot={pushSupported() ? 'Neste dispositivo' : 'Não suportadas neste navegador'} />
      </div>

      <div className="filters">
        <label className="search"><span className="sr">Buscar em alertas</span>
          <Search size={18} aria-hidden="true" /><input type="search" placeholder="Buscar em alertas…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>Tipo
          <SearchSelect value={type} onChange={(e) => setType(e.target.value)} placeholder="Todos" clearLabel="Todos" options={pairs(TYPES)} />
        </label>
        <button type="button" className="clear" onClick={() => { setSearch(''); setType(''); setPage(1); }}>Limpar filtros</button>
      </div>

      <section className="table-card">
        <h2><Bell size={18} aria-hidden="true" /> Seus alertas</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Tipo</th><th>Alerta</th><th>Data</th><th>Ações</th></tr></thead>
            <tbody>
              {view.map((n) => (
                <tr key={n.id} className={n.read_at ? 'reversed' : undefined}>
                  <td><span className={`cat ${n.type === 'INSTALLMENT_DUE' ? 'amber' : 'red'}`}>
                    {n.type === 'INSTALLMENT_DUE' ? <HandCoins size={14} aria-hidden="true" /> : <CalendarClock size={14} aria-hidden="true" />}
                    {' '}{TYPES[n.type] ?? n.type}</span></td>
                  <td><span className="desc"><span><strong>{n.title}</strong><small>{n.body}</small></span></span></td>
                  <td>{new Date(n.created_at).toLocaleString('pt-BR')}</td>
                  <td className="actions">
                    <button type="button" onClick={() => open(n)}>Abrir</button>
                    {!n.read_at && <button type="button" onClick={() => markRead(n)}>Marcar como lida</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!view.length && <div className="empty"><strong>Nenhum alerta</strong><span>Ajuste os filtros ou aguarde novos avisos de parcelas e contas.</span></div>}
        {rows.length > PAGE && <Pager page={page} count={rows.length} size={PAGE} shown={view.length} noun="alertas" onPage={setPage} />}
      </section>
    </>
  );
}
