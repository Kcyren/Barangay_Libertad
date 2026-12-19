import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field, peso } from '../../components/services';

type Item = { id: string; name: string; category: string; quantity: number; payment_item_id: string | null; notes: string | null; is_active: boolean; out: number; available: number };
type Loan = { id: string; equipment_id: string; item: string; quantity: number; borrower_name: string; borrower_phone: string | null; purpose: string | null; borrowed_at: string; due_at: string; returned_at: string | null; return_condition: string | null; return_note: string | null; overdue?: boolean };
type Charge = { id: string; name: string; amount: number; unit: string | null; requires_payment: boolean };

const CATS = [
  ['equipment', 'Equipment', 'Kagamitan', '🎪'],
  ['vehicle', 'Vehicle', 'Sasakyan', '🚑'],
  ['furniture', 'Chairs and tables', 'Upuan at mesa', '🪑'],
  ['tool', 'Tools', 'Gamit', '🧰'],
  ['other', 'Other', 'Iba pa', '📦'],
] as const;

const emptyItem = { id: '', name: '', category: 'equipment', quantity: '1', payment_item_id: '', notes: '', is_active: true };

export function EquipmentPage() {
  const { t } = useLang();
  const [data, setData] = useState<{ items: Item[]; open: Loan[]; returned: Loan[]; charges: Charge[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [tab, setTab] = useState<'out' | 'items' | 'history'>('out');
  const [lending, setLending] = useState<Item | null>(null);
  const [editing, setEditing] = useState<typeof emptyItem | null>(null);
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setHours(17, 0, 0, 0);
  const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [loan, setLoan] = useState({ quantity: '1', borrower_name: '', borrower_phone: '', purpose: '', due_at: local(tomorrow) });

  const load = useCallback(() => {
    api<typeof data>('/manage/equipment').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function lend(e: FormEvent) {
    e.preventDefault();
    if (!lending) return;
    setError('');
    try {
      await api(`/manage/equipment/${lending.id}/lend`, { method: 'POST', json: { ...loan, quantity: Number(loan.quantity), due_at: new Date(loan.due_at).toISOString() } });
      setMsg(t(`${lending.name} lent to ${loan.borrower_name}.`, `Naipahiram ang ${lending.name} kay ${loan.borrower_name}.`));
      setLending(null);
      setLoan({ quantity: '1', borrower_name: '', borrower_phone: '', purpose: '', due_at: local(tomorrow) });
      setTab('out');
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  async function giveBack(l: Loan) {
    const ok = window.confirm(t(`Did ${l.borrower_name} return ${l.quantity} × ${l.item} in good condition? Tap Cancel if it is damaged or lost.`, `Naibalik ba ni ${l.borrower_name} ang ${l.quantity} × ${l.item} nang maayos? Pindutin ang Cancel kung sira o nawala.`));
    let condition: 'good' | 'damaged' | 'lost' = 'good';
    let note: string | undefined;
    if (!ok) {
      const lost = window.confirm(t('Is it LOST? (OK = lost, Cancel = damaged)', 'NAWALA ba? (OK = nawala, Cancel = sira)'));
      condition = lost ? 'lost' : 'damaged';
      note = window.prompt(t('What happened to it?', 'Ano ang nangyari dito?')) ?? '';
      if (!note) return;
    }
    try {
      await api(`/manage/equipment/loans/${l.id}/return`, { method: 'POST', json: { condition, note } });
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  async function saveItem(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const json = { name: editing.name, category: editing.category, quantity: Number(editing.quantity), payment_item_id: editing.payment_item_id || null, notes: editing.notes, is_active: editing.is_active };
    try {
      if (editing.id) await api(`/manage/equipment/${editing.id}`, { method: 'PUT', json });
      else await api('/manage/equipment', { method: 'POST', json });
      setEditing(null);
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }

  const overdue = data?.open.filter((l) => l.overdue).length ?? 0;
  const catOf = (k: string) => CATS.find((c) => c[0] === k);
  return (
    <div className="space-y-5">
      <PageHeader title={t('Equipment and vehicles', 'Kagamitan at sasakyan')} subtitle={t('Who borrowed the tent, chairs or vehicle, and when it comes back.', 'Sino ang humiram ng tolda, upuan o sasakyan, at kailan ibabalik.')} actions={<button className="btn-primary" onClick={() => setEditing({ ...emptyItem })}>{t('Add equipment', 'Magdagdag ng kagamitan')}</button>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}
      {overdue > 0 && <Alert tone="warn" title={t(`${overdue} not returned on time`, `${overdue} hindi naibalik sa oras`)}>{t('Call the borrower to remind them.', 'Tawagan ang humiram para paalalahanan.')}</Alert>}

      {editing && (
        <form onSubmit={saveItem} className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="eq-name" label={t('Name', 'Pangalan')}><input id="eq-name" required minLength={2} maxLength={120} className="field-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder={t('e.g. Tent 4x6 m', 'hal. Tolda 4x6 m')} /></Field>
          <Field id="eq-cat" label={t('Kind', 'Uri')}><select id="eq-cat" className="field-input" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}>{CATS.map((c) => <option key={c[0]} value={c[0]}>{c[3]} {t(c[1], c[2])}</option>)}</select></Field>
          <Field id="eq-qty" label={t('How many the barangay owns', 'Ilan ang pag-aari ng barangay')}><input id="eq-qty" type="number" min={1} max={10000} required className="field-input" value={editing.quantity} onChange={(e) => setEditing({ ...editing, quantity: e.target.value })} /></Field>
          <Field id="eq-charge" label={t('Rental charge (optional)', 'Bayad sa renta (hindi kailangan)')} hint={t('From Payment settings > Other charges.', 'Mula sa Settings ng bayarin > Iba pang bayarin.')}>
            <select id="eq-charge" className="field-input" value={editing.payment_item_id} onChange={(e) => setEditing({ ...editing, payment_item_id: e.target.value })}>
              <option value="">{t('None', 'Wala')}</option>
              {data?.charges.map((c) => <option key={c.id} value={c.id}>{c.name}{c.requires_payment ? ` (${c.amount > 0 ? peso(c.amount) : t('paid', 'may bayad')}${c.unit ? ` ${c.unit}` : ''})` : ` (${t('free', 'libre')})`}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-2 lg:col-span-3"><Field id="eq-notes" label={t('Notes (optional)', 'Tala (hindi kailangan)')}><input id="eq-notes" maxLength={500} className="field-input" value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={editing.is_active} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} /> {t('Can be lent out', 'Puwedeng ipahiram')}</label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
            <button className="btn-primary">{t('Save', 'I-save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t('Cancel', 'Kanselahin')}</button>
          </div>
        </form>
      )}

      {lending && (
        <form onSubmit={lend} className="card space-y-3 border-l-4 border-l-brand">
          <h2 className="text-lg font-semibold">{t('Lend', 'Ipahiram')}: {lending.name} <span className="text-sm font-normal text-muted">({t(`${lending.available} available`, `${lending.available} available`)})</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field id="ln-qty" label={t('How many', 'Ilan')}><input id="ln-qty" type="number" min={1} max={lending.available} required className="field-input" value={loan.quantity} onChange={(e) => setLoan({ ...loan, quantity: e.target.value })} /></Field>
            <Field id="ln-name" label={t('Borrower', 'Humiram')}><input id="ln-name" required minLength={2} maxLength={120} className="field-input" value={loan.borrower_name} onChange={(e) => setLoan({ ...loan, borrower_name: e.target.value })} /></Field>
            <Field id="ln-phone" label={t('Phone (optional)', 'Telepono (hindi kailangan)')}><input id="ln-phone" maxLength={30} className="field-input" value={loan.borrower_phone} onChange={(e) => setLoan({ ...loan, borrower_phone: e.target.value })} /></Field>
            <Field id="ln-purpose" label={t('What for (optional)', 'Para saan (hindi kailangan)')}><input id="ln-purpose" maxLength={300} className="field-input" value={loan.purpose} onChange={(e) => setLoan({ ...loan, purpose: e.target.value })} placeholder={t('e.g. wake, birthday, purok meeting', 'hal. lamay, kaarawan, pulong ng purok')} /></Field>
            <Field id="ln-due" label={t('Return by', 'Ibalik bago')}><input id="ln-due" type="datetime-local" required className="field-input" value={loan.due_at} onChange={(e) => setLoan({ ...loan, due_at: e.target.value })} /></Field>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary">{t('Lend it', 'Ipahiram')}</button>
            <button type="button" className="btn-secondary" onClick={() => setLending(null)}>{t('Cancel', 'Kanselahin')}</button>
          </div>
        </form>
      )}

      <div role="tablist" className="flex flex-wrap gap-2">
        {([['out', t(`Borrowed now (${data?.open.length ?? 0})`, `Hiniram ngayon (${data?.open.length ?? 0})`)], ['items', t('All equipment', 'Lahat ng kagamitan')], ['history', t('Returned', 'Naibalik na')]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {!data ? <Spinner /> : tab === 'items' ? (
        data.items.length === 0 ? <p className="card text-muted">{t('No equipment yet. Tap Add equipment.', 'Wala pang kagamitan. Pindutin ang Magdagdag ng kagamitan.')}</p> : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.items.map((it) => {
              const c = catOf(it.category);
              return (
                <li key={it.id} className={`card flex flex-col gap-2 ${it.is_active ? '' : 'opacity-60'}`}>
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-xl">{c?.[3]}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{it.name}</p>
                      <p className="text-xs text-muted">{c ? t(c[1], c[2]) : ''}{it.notes ? ` · ${it.notes}` : ''}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${it.available > 0 ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}>{it.available}/{it.quantity}</span>
                  </div>
                  <div className="mt-auto flex gap-2">
                    <button className="btn-primary text-sm" disabled={!it.is_active || it.available <= 0} onClick={() => { setLending(it); setLoan((l) => ({ ...l, quantity: '1' })); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('Lend', 'Ipahiram')}</button>
                    <button className="btn-secondary text-sm" onClick={() => setEditing({ id: it.id, name: it.name, category: it.category, quantity: String(it.quantity), payment_item_id: it.payment_item_id ?? '', notes: it.notes ?? '', is_active: it.is_active })}>{t('Edit', 'I-edit')}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : tab === 'out' ? (
        data.open.length === 0 ? <p className="card text-muted">{t('Nothing is borrowed right now.', 'Walang hiniram ngayon.')}</p> : (
          <ul className="space-y-2">
            {data.open.map((l) => (
              <li key={l.id} className={`card flex flex-wrap items-center justify-between gap-3 ${l.overdue ? 'border-l-4 border-l-danger' : ''}`}>
                <div>
                  <p className="font-semibold">{l.quantity} × {l.item} <span className="font-normal text-muted">· {l.borrower_name}{l.borrower_phone ? ` · ${l.borrower_phone}` : ''}</span></p>
                  <p className={`text-sm ${l.overdue ? 'font-semibold text-danger' : 'text-muted'}`}>{l.overdue ? t('Late! Was due', 'Huli na! Dapat noong') : t('Due', 'Ibabalik')} {formatDateTime(l.due_at)}{l.purpose ? ` · ${l.purpose}` : ''}</p>
                  <p className="text-xs text-muted">{t('Borrowed', 'Hiniram')} {formatDateTime(l.borrowed_at)}</p>
                </div>
                <button className="btn-primary" onClick={() => giveBack(l)}>{t('Returned', 'Naibalik na')}</button>
              </li>
            ))}
          </ul>
        )
      ) : data.returned.length === 0 ? <p className="card text-muted">{t('Nothing returned yet.', 'Wala pang naibalik.')}</p> : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {data.returned.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><b>{l.quantity} × {l.item}</b> · {l.borrower_name} · {t('returned', 'naibalik')} {formatDateTime(l.returned_at)}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${l.return_condition === 'good' ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}>
                {l.return_condition === 'good' ? t('Good', 'Maayos') : l.return_condition === 'lost' ? t('Lost', 'Nawala') : t('Damaged', 'Sira')}{l.return_note ? `: ${l.return_note}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
