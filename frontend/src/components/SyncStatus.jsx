import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Trash2, Wifi } from 'lucide-react';
import Modal from './Modal.jsx';
import { clearAll, listOutbox, pendingCount, removeOutbox } from '../offline/db.js';
import { retryOutboxItem, setUnauthorizedHandler, startSyncListener, syncOutbox } from '../offline/sync.js';

const LABEL = {
  GET: 'Consultar', POST: 'Registrar', PATCH: 'Alterar', PUT: 'Alterar', DELETE: 'Excluir',
};
const describe = (path) => path.replace(/^\/?api\//, '').split('?')[0];

export default function SyncStatus({ onUnauthorized }) {
  const [online, setOnline] = useState(navigator.onLine !== false);
  const [pending, setPending] = useState(0);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = () => Promise.all([listOutbox().then(setItems), pendingCount().then(setPending)]);

  useEffect(() => {
    startSyncListener();
    setUnauthorizedHandler(onUnauthorized);
    reload();
    const evs = ['online', 'offline', 'offline-queued', 'offline-sync'];
    const update = () => { setOnline(navigator.onLine !== false); reload(); };
    evs.forEach((e) => window.addEventListener(e, update));
    const timer = setInterval(update, 10000);
    return () => { evs.forEach((e) => window.removeEventListener(e, update)); clearInterval(timer); };
  }, [onUnauthorized]);

  async function sync() {
    setBusy(true); setError('');
    try { await syncOutbox(); await reload(); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function retry(id) {
    setBusy(true); setError('');
    try { await retryOutboxItem(id); await reload(); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function discard(id) {
    await removeOutbox(id); await reload();
  }
  async function clearLocal() {
    if (!window.confirm('Apagar todos os dados salvos neste aparelho e a fila de lançamentos?')) return;
    await clearAll(); await reload(); setOpen(false);
  }

  return (
    <>
      {!online && (
        <div className="offline-banner" role="status">
          <CloudOff size={16} aria-hidden="true" />
          Sem conexão — exibindo dados salvos no aparelho. Os lançamentos ficam na fila e são enviados ao reconectar.
        </div>
      )}
      {(pending > 0 || items.length > 0) && (
        <button type="button" className="sync-chip" onClick={() => { setOpen(true); reload(); }}>
          <Wifi size={14} aria-hidden="true" />
          {pending > 0 ? `${pending} pendente${pending === 1 ? '' : 's'}` : `${items.length} com erro`}
        </button>
      )}
      {open && (
        <Modal title="Sincronização offline" onClose={() => setOpen(false)}>
          {error && <p role="alert">{error}</p>}
          <p className="note">Lançamentos feitos sem internet ficam salvos neste aparelho com chave de idempotência, para não duplicar quando forem enviados ao servidor.</p>
          <div className="form-actions">
            <button type="button" disabled={busy || !online} onClick={sync}><RefreshCw size={16} aria-hidden="true" /> Sincronizar agora</button>
            <button type="button" onClick={clearLocal}><Trash2 size={16} aria-hidden="true" /> Apagar dados locais</button>
          </div>
          <section className="table-card">
            <h2>Fila de envio</h2>
            <div className="scroll flush">
              <table>
                <thead><tr><th>Data</th><th>Lançamento</th><th>Situação</th><th>Ações</th></tr></thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td>{new Date(i.created_at).toLocaleString('pt-BR')}</td>
                      <td><strong>{LABEL[i.method] ?? i.method}</strong> {describe(i.path)}</td>
                      <td><span className={`badge ${i.status === 'failed' ? 'cancelled' : 'draft'}`}>
                        {i.status === 'failed' ? `Erro: ${i.error}` : 'Aguardando envio'}
                      </span></td>
                      <td className="actions">
                        <button type="button" disabled={busy || !online} onClick={() => retry(i.id)}>Tentar novamente</button>
                        <button type="button" onClick={() => discard(i.id)}>Descartar</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!items.length && <div className="empty"><strong>Nada pendente</strong><span>Todos os lançamentos foram enviados.</span></div>}
          </section>
        </Modal>
      )}
    </>
  );
}
