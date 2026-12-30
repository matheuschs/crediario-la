import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// posiciona o painel na viewport, escolhendo baixo ou cima para nunca ser cortado por modais/scroll
function panelPosition(trigger) {
  if (!trigger) return null;
  const r = trigger.getBoundingClientRect();
  const gap = 6;
  const margin = 8;
  const below = window.innerHeight - r.bottom - gap - margin;
  const above = r.top - gap - margin;
  const up = below < 260 && above > below;
  return {
    position: 'fixed',
    left: Math.max(margin, Math.min(r.left, window.innerWidth - r.width - margin)),
    width: r.width,
    ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }),
    maxHeight: Math.max(120, Math.min(320, up ? above : below)),
  };
}

// Campo de escolha pesquisável; mantém um <select> nativo oculto para validação e FormData.
export default function SearchSelect({
  name, value, defaultValue = '', onChange, options = [], placeholder = 'Escolha…',
  searchPlaceholder = 'Buscar…', clearLabel = '', required, disabled,
}) {
  const [selected, setSelected] = useState(value ?? defaultValue);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => { if (value !== undefined) setSelected(value); }, [value]);
  useLayoutEffect(() => { if (open) setPos(panelPosition(triggerRef.current)); }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!ref.current?.contains(e.target) && !panelRef.current?.contains(e.target)) setOpen(false);
    };
    const reposition = () => {
      const next = panelPosition(triggerRef.current);
      if (!next || next.maxHeight < 120) setOpen(false);
      else setPos(next);
    };
    const dialog = ref.current?.closest('dialog');
    const onDialogClose = () => setOpen(false);
    dialog?.addEventListener('close', onDialogClose);
    document.addEventListener('mousedown', outside);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      dialog?.removeEventListener('close', onDialogClose);
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  const filtered = useMemo(() => options.filter((o) =>
    !query || norm(`${o.keywords ?? ''} ${typeof o.label === 'string' ? o.label : ''}`).includes(norm(query))), [options, query]);
  // dentro de um <dialog> (top layer), o portal precisa viver no próprio dialog
  // para não ficar atrás dele; position:fixed evita o corte pelo overflow
  const portalRoot = ref.current?.closest('dialog') ?? document.body;
  const current = options.find((o) => String(o.value) === String(selected));

  function pick(option) {
    setSelected(String(option.value ?? ''));
    setQuery('');
    setOpen(false);
    onChange?.({ target: { name, value: String(option.value ?? '') } });
  }
  function keys(e) {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, filtered.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter' && filtered[active]) { e.preventDefault(); pick(filtered[active]); }
  }

  return (
    <div className="search-select" ref={ref}>
      <select className="sr-select" name={name} value={selected} required={required} disabled={disabled}
        tabIndex={-1} aria-hidden="true" onChange={() => {}}>
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{typeof o.label === 'string' ? o.label : o.keywords}</option>)}
      </select>
      <button ref={triggerRef} type="button" className={`ss-trigger${open ? ' open' : ''}`} disabled={disabled}
        aria-expanded={open} onClick={() => { setOpen(!open); setQuery(''); setActive(0); }}>
        <span className={current ? undefined : 'placeholder'}>{current?.label ?? placeholder}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && pos && createPortal(
        <div className="ss-panel" ref={panelRef} style={pos}>
          <div className="ss-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" autoFocus placeholder={searchPlaceholder} value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={keys} />
          </div>
          <ul className="ss-list" role="listbox">
            {clearLabel && <li><button type="button" onClick={() => pick({ value: '' })}>{clearLabel}</button></li>}
            {filtered.map((o, i) => (
              <li key={o.value}>
                <button type="button" aria-selected={String(o.value) === String(selected)}
                  className={i === active ? 'active' : undefined}
                  onMouseEnter={() => setActive(i)} onClick={() => pick(o)}>{o.label}</button>
              </li>
            ))}
            {!filtered.length && <li className="ss-empty">Nenhum resultado para “{query}”</li>}
          </ul>
        </div>,
        portalRoot,
      )}
    </div>
  );
}
