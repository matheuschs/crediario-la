import { useEffect, useState } from 'react';
import { Bell, Boxes, CalendarDays, FileText, HandCoins, KeyRound, LayoutDashboard, LogOut, Package, Receipt, ShieldCheck, ShoppingCart, Truck, UserRound, Wallet } from 'lucide-react';
import ThemeToggle from './components/ThemeToggle.jsx';
import { setStoreTimezone } from './utils/dates.js';
import { api } from './services/api.js';
import Login from './pages/Login/Login.jsx';
import Dashboard from './pages/Dashboard/Dashboard.jsx';
import Sales from './pages/Sales/Sales.jsx';
import Credit from './pages/Credit/Credit.jsx';
import Records from './pages/Records/Records.jsx';
import Products from './pages/Products/Products.jsx';
import Purchases from './pages/Purchases/Purchases.jsx';
import Cash from './pages/Cash/Cash.jsx';
import Accounts from './pages/Accounts/Accounts.jsx';
import Expenses from './pages/Expenses/Expenses.jsx';
import Users from './pages/Users/Users.jsx';
import Account from './pages/Account/Account.jsx';
import Alerts from './pages/Alerts/Alerts.jsx';
import { registerServiceWorker } from './services/push.js';
import Calendar from './pages/Calendar/Calendar.jsx';
import CalendarDay from './pages/Calendar/CalendarDay.jsx';
import SyncStatus from './components/SyncStatus.jsx';
import { bindUser, clearAll } from './offline/db.js';
import { syncOutbox } from './offline/sync.js';

// [chave, rótulo, ícone, só empresário]
const MENU = [
  ['Operação', [['dashboard', 'Painel', LayoutDashboard, true], ['alerts', 'Alertas', Bell, true], ['calendar', 'Calendário', CalendarDays], ['sales', 'Vendas', ShoppingCart], ['credit', 'Crediário', HandCoins], ['customers', 'Clientes', UserRound]]],
  ['Estoque', [['products', 'Produtos', Package], ['suppliers', 'Fornecedores', Truck], ['purchases', 'Mercadorias', Boxes, true]]],
  ['Financeiro', [['cash', 'Caixa', Wallet, true], ['accounts', 'Contas', FileText, true], ['expenses', 'Gastos', Receipt, true]]],
  ['Sistema', [['users', 'Usuários', ShieldCheck, true], ['account', 'Minha senha', KeyRound]]],
];

export default function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  const initial = () => Object.fromEntries(new URLSearchParams(window.location.search));
  const [tab, setTab] = useState(() => initial().tab);
  const [params, setParams] = useState(initial);
  const [unread, setUnread] = useState(0);

  function navigate(next, nextParams = {}) {
    setError('');
    setTab(next);
    setParams(nextParams);
    const q = new URLSearchParams({ tab: next, ...nextParams });
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }

  useEffect(() => {
    api('/auth/me').then(async (u) => {
      setError(''); setStoreTimezone(u.store_timezone); setUser(u);
      await bindUser(u.id);
      syncOutbox();
      registerServiceWorker();
    }).catch((e) => {
      setUser(null);
      if (e.status !== 401) setError(e.message);
    });
  }, []);

  const expireSession = () => { setUser(null); setTab(null); setParams({}); };

  async function logout() {
    try {
      await syncOutbox();
      await api('/auth/logout', { method: 'POST', offline: false });
    } catch (e) {
      if (e.status !== 401) setError(e.message);
    }
    await clearAll();
    expireSession();
  }
  const leave = async () => { await clearAll(); expireSession(); };

  if (user === undefined) return <p className="loading">Carregando…</p>;
  if (!user) return <Login onLogin={async (u) => {
    setError(''); setStoreTimezone(u.store_timezone); setUser(u);
    await bindUser(u.id);
    registerServiceWorker();
    syncOutbox();
  }} initialError={error} />;

  const admin = user.role === 'ADMIN';
  const current = tab ?? (admin ? 'dashboard' : 'sales');
  const pages = {
    dashboard: <Dashboard onNavigate={navigate} />, alerts: <Alerts onNavigate={navigate} onUnread={setUnread} />,
    calendar: <Calendar onNavigate={navigate} />,
    'calendar-day': <CalendarDay day={params.day} onNavigate={navigate} onBack={() => navigate('calendar')} />,
    sales: <Sales me={user} />, credit: <Credit me={user} focusCustomer={params.customer} />,
    purchases: <Purchases onNavigate={navigate} />,
    customers: <Records kind="customers" me={user} />, products: <Products me={user} />, suppliers: <Records kind="suppliers" me={user} />,
    cash: <Cash />, accounts: <Accounts focusAccount={params.account} />, expenses: <Expenses />,
    users: <Users me={user} />, account: <Account onChanged={leave} />,
  };

  return (
    <div className="app">
      <aside>
        <div className="brand">Gestão financeira</div>
        <nav aria-label="Menu principal">
          {MENU.map(([group, items]) => {
            const visible = items.filter(([, , , adminOnly]) => admin || !adminOnly);
            return (
              <div key={group} className="group">
                <span>{group}</span>
                {visible.map(([key, label, Icon]) => (
                  <button key={key} aria-current={current === key ? 'page' : undefined} onClick={() => navigate(key)}>
                    <Icon size={18} aria-hidden="true" />{label}
                    {key === 'alerts' && unread > 0 && <span className="nav-badge">{unread}</span>}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="content">
        <SyncStatus onUnauthorized={expireSession} />
        <header>
          <ThemeToggle />
          <span>{user.name} <small>{admin ? 'Empresário' : 'Funcionário'}</small></span>
          <button className="ghost" onClick={logout}><LogOut size={16} aria-hidden="true" /> Sair</button>
        </header>
        <main key={current} className={current === 'dashboard' ? 'wide' : undefined}>
          {error && <p role="alert">{error}</p>}
          {pages[current]}
        </main>
      </div>
    </div>
  );
}
