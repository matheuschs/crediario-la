import SearchSelect from './SearchSelect.jsx';
import { opt } from './options.js';

export const brl = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const Method = ({ methods, name = 'payment_method_id', value, onChange, required }) => (
  <label>Forma de pagamento
    <SearchSelect name={name} value={value} onChange={onChange} required={required} searchPlaceholder="Buscar forma de pagamento…"
      options={opt((methods ?? []).filter((m) => m.code !== 'CREDIT_CARD'))} />
  </label>
);
