import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CreditCard, Plus, Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import useDebounced from '../../hooks/useDebounced.js';
import FiltersBar, { range } from '../../components/FiltersBar.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import { Method, brl } from '../../components/MoneyFields.jsx';
import { dateTimeBR } from '../../utils/dates.js';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';

const SOURCE = { MANUAL: 'Manual', PAYMENT: 'Recebimento', OPENING: 'Abertura', EXPENSE: 'Gasto', ACCOUNT_PAYMENT: 'Conta paga' };

export default function Cash() {
  const [data, setData] = useState({ balance: '0.00', opened: false, totals: { incoming: '0.00', outgoing: '0.00' }, history: [], count: 0, page_size: 10 });
  const [dashboard, setDashboard] = useState(null);
  const [methods, setMethods] = useState([]);
  const [reversing, setReversing] = useState(null);
  const [manual, setManual] = useState(false);
  const [opening, setOpening] = useState(false);
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState('');
  const [source, setSource] = useState('');
  const [preset, setPreset] = useState('3m');
  const [[from, to], setDates] = useState(() => range('3m'));
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim().toLowerCase());

  const load = () => {
    const params = new URLSearchParams({ page });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (term) params.set('q', term);
    if (direction) params.set('direction', direction);
    if (source) params.set('source', source);
    return api(`/cash?${params}`).then((res) => {
      setData({ ...res, history: Array.isArray(res?.history) ? res.history : [], totals: res?.totals ?? {} });
      setError('');
    });
  };
  const { submit, send, error, setError, busy } = useSend(load);
  useEffect(() => {
    load().catch((e) => setError(e.message));
    api('/accounts/options').then((o) => setMethods(o.methods)).catch((e) => setError(e.message));
  }, [from, to, term, direction, source, page]);
  useEffect(() => {
    if (!from || !to) return;
    api(`/dashboard?from=${from}&to=${to}`).then(setDashboard).catch(() => setDashboard(null));
  }, [from, to]);
  useEffect(() => { setPage(1); }, [term, direction, source, from, to]);

  const total = Number(data.balance ?? 0);
  const incoming = Number(data.totals?.incoming ?? 0);
  const outgoing = Number(data.totals?.outgoing ?? 0);

  async function reverse(event) {
    event.preventDefault();
    if (await send(`/cash/${reversing}/reverse`, { reason: new FormData(event.target).get('reason') })) setReversing(null);
  }
  const pick = (value) => { setPreset(value); setPage(1); if (value !== 'custom') setDates(range(value)); };
  const clear = () => { setPreset('3m'); setDates(range('3m')); setSearch(''); setDirection(''); setSource(''); setPage(1); };

  return (
    <>
      <PageHero icon={Wallet} tone="blue" title="Caixa" subtitle={`Saldo total ${brl(total)}. Todo o dinheiro da loja em um único saldo.`}>
        {!data.opened && <button onClick={() => setOpening(true)}>Saldo inicial</button>}
        <button onClick={() => setManual(true)}><Plus size={16} aria-hidden="true" /> Lançamento manual</button>
      </PageHero>
      {total < 0 && <p role="alert">O saldo está negativo. Confira os lançamentos.</p>}
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={Wallet} tone="blue" label="Saldo total" value={brl(total)} foot="Dinheiro da loja + banco" />
        <Stat icon={TrendingUp} tone="green" label="Entradas" value={brl(incoming)} foot="No período filtrado" />
        <Stat icon={TrendingDown} tone="red" label="Saídas" value={brl(outgoing)} foot="No período filtrado" />
        <Stat icon={CreditCard} tone="amber" label="Cartão a receber" value={brl(dashboard?.card_pending ?? 0)} foot="Pagamentos pendentes" />
      </div>

      <FiltersBar search={search} onSearch={setSearch} placeholder="Buscar lançamento…" srLabel="Buscar em caixa"
        preset={preset} onPreset={pick} dates={[from, to]} onDates={setDates} onClear={clear}>
        <label>Direção
          <SearchSelect value={direction} onChange={(e) => setDirection(e.target.value)}
            placeholder="Todas" clearLabel="Todas" options={pairs({ IN: 'Entradas', OUT: 'Saídas' })} />
        </label>
        <label>Origem
          <SearchSelect value={source} onChange={(e) => setSource(e.target.value)}
            placeholder="Todas" clearLabel="Todas" options={pairs(SOURCE)} />
        </label>
      </FiltersBar>

      <section className="table-card">
        <h2><Receipt size={18} aria-hidden="true" /> Lançamentos</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Data</th><th>Descrição</th><th>Origem</th><th>Valor</th><th>Ações</th></tr></thead>
            <tbody>
              {data.history.map((t) => (
                <tr key={t.id} className={t.reversed ? 'reversed' : undefined}>
                  <td>{dateTimeBR(t.occurred_at)}</td>
                  <td><span className="desc"><span className={`dash-icon sm ${t.direction === 'IN' ? 'green' : 'red'}`}>
                    {t.direction === 'IN' ? <ArrowUpRight size={16} aria-hidden="true" /> : <ArrowDownRight size={16} aria-hidden="true" />}
                  </span><strong>{t.description}</strong></span></td>
                  <td><span className="badge">{SOURCE[t.source_type] ?? t.source_type}</span></td>
                  <td className={`num ${t.direction === 'IN' ? '' : 'late-value'}`}>{t.direction === 'IN' ? '+' : '−'} {brl(t.amount)}</td>
                  <td className="actions">
                    {t.source_type === 'MANUAL' && !t.reversal_of_id && !t.reversed && <button onClick={() => setReversing(t.id)}>Estornar</button>}
                    {t.reversed && <span className="badge cancelled">Estornado</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.history.length && <div className="empty"><strong>Nenhum lançamento encontrado</strong><span>Ajuste os filtros ou registre um lançamento manual.</span></div>}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.history.length} noun="lançamentos" onPage={setPage} />}
      </section>

      {opening && (
        <Modal title="Saldo inicial" onClose={() => setOpening(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Quanto havia de dinheiro quando você começou a usar o sistema. Só pode ser informado uma vez.</p>
          <form onSubmit={submit('/cash/opening', undefined, () => setOpening(false))}>
            <label>Valor<input name="amount" inputMode="decimal" required /></label>
            <div className="form-actions"><button disabled={busy}>Salvar saldo inicial</button><button type="button" onClick={() => setOpening(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {manual && (
        <Modal title="Lançamento manual" onClose={() => setManual(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Para entradas e retiradas avulsas. Contas são pagas na tela Contas.</p>
          <form onSubmit={submit('/cash/manual', undefined, () => setManual(false))}>
            <label>Tipo<SearchSelect name="direction" defaultValue="IN" options={pairs({ IN: 'Entrada', OUT: 'Saída' })} /></label>
            <label>Valor<input name="amount" inputMode="decimal" required /></label>
            <label>Descrição<input name="description" required maxLength="200" /></label>
            <Method methods={methods} required />
            <div className="form-actions"><button disabled={busy}>Lançar</button><button type="button" onClick={() => setManual(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {reversing && (
        <Modal title="Estornar lançamento" onClose={() => setReversing(null)}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={reverse}>
            <label>Motivo do estorno<input name="reason" required maxLength="150" /></label>
            <div className="form-actions"><button disabled={busy}>Confirmar estorno</button><button type="button" onClick={() => setReversing(null)}>Voltar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
