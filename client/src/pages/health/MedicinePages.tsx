import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { downloadFile } from '../../components/services';
import { useAuth } from '../../context/AuthContext';
import { MessageButton, MessagesFromOffice } from '../../components/OfficeMessages';

// ---------------------------------------------------------------- labels

const FORMS: Record<string, [string, string]> = {
  tablet: ['Tablet', 'Tableta'], capsule: ['Capsule', 'Kapsula'], syrup: ['Syrup', 'Syrup'], suspension: ['Suspension', 'Suspension'],
  drops: ['Drops', 'Patak'], sachet: ['Sachet', 'Sachet'], injection: ['Injection', 'Iniksyon'], ointment: ['Ointment', 'Pamahid'],
  inhaler: ['Inhaler', 'Inhaler'], other: ['Other', 'Iba pa'],
};
const AGES: Record<string, [string, string]> = {
  all: ['Everyone', 'Lahat'], infants: ['Babies (under 1 year)', 'Sanggol (wala pang 1 taon)'], children: ['Children (1–8 years)', 'Bata (1–8 taon)'],
  teens: ['Older children and teens (9–17)', 'Mas malaking bata at teen (9–17)'], adults: ['Adults (18–59)', 'Matanda (18–59)'],
  seniors: ['Senior citizens (60+)', 'Senior citizen (60+)'], pregnant: ['Pregnant women', 'Buntis'],
};
const SOURCES: Record<string, string> = { rhu: 'Rural Health Unit (RHU)', doh: 'DOH program', lgu: 'Municipal / barangay funds', donation: 'Donation', other: 'Other' };
const REASONS: Record<string, string> = { expired: 'Expired', damaged: 'Damaged', lost: 'Lost or missing', returned: 'Returned to the RHU', correction: 'Count correction', other: 'Other' };

function StatusBadge({ status }: { status: 'in_stock' | 'ok' | 'low' | 'out' }) {
  const { t } = useLang();
  const [cls, en, fil] =
    status === 'out' ? ['bg-danger-soft text-danger', 'Out of stock', 'Ubos na'] : status === 'low' ? ['bg-warn-soft text-warn', 'Low stock', 'Paubos na'] : ['bg-ok-soft text-ok', 'In stock', 'Mayroon'];
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{t(en, fil)}</span>;
}

// ================================================================ public

type PublicMedicine = { id: string; name: string; form: string; strength: string | null; age_group: string; notes: string | null; uses: string | null; how_to_use: string | null; status: 'in_stock' | 'low' | 'out'; updated_at: string };

/** Everyone, signed in or not: which medicines the health center has. */
export function MedicinesPage() {
  const { t } = useLang();
  const { me } = useAuth();
  const verified = me?.profile?.status === 'verified';
  const [asking, setAsking] = useState<PublicMedicine | 'other' | null>(null);
  const [mineTick, setMineTick] = useState(0);
  const [list, setList] = useState<PublicMedicine[] | null>(null);
  const [error, setError] = useState('');
  const [age, setAge] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api<PublicMedicine[]>('/medicines').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  const shown = (list ?? []).filter((m) => (!age || m.age_group === age || m.age_group === 'all') && (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())));

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Medicines at the health center', 'Mga gamot sa health center')}
        subtitle={t('What the barangay health center has right now. Medicines are free and given by the midwife or health worker.', 'Ano ang mayroon ngayon sa barangay health center. Libre ang gamot at ibinibigay ng midwife o health worker.')}
      />
      <Alert tone="warn">
        {t('Do not take medicine without advice. Ask the midwife or health worker first, especially for children, pregnant women and people with allergies.', 'Huwag uminom ng gamot nang walang payo. Magtanong muna sa midwife o health worker, lalo na para sa bata, buntis at may allergy.')}
      </Alert>
      <div className="flex flex-wrap gap-2">
        {[['', t('All ages', 'Lahat ng edad')] as const, ...Object.entries(AGES).filter(([k]) => k !== 'all').map(([k, v]) => [k, t(...v)] as const)].map(([k, label]) => (
          <button key={k} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${age === k ? 'border-brand bg-brand text-white' : 'border-line hover:border-brand'}`} onClick={() => setAge(k)}>{label}</button>
        ))}
      </div>
      <input type="search" aria-label={t('Search medicines', 'Maghanap ng gamot')} className="field-input sm:max-w-sm" placeholder={t('Search, e.g. paracetamol', 'Maghanap, hal. paracetamol')} value={q} onChange={(e) => setQ(e.target.value)} />
      {verified ? (
        <MyMedicineRequests key={mineTick} />
      ) : (
        <p className="text-sm text-muted">{me?.profile ? t('Once your account is verified, you can request medicine here.', 'Kapag na-verify ang iyong account, puwede kang humiling ng gamot dito.') : <><Link to="/login" className="font-semibold text-brand underline">{t('Sign in', 'Mag-sign in')}</Link> {t('to request a medicine and get a pickup schedule.', 'para humiling ng gamot at makakuha ng iskedyul ng pagkuha.')}</>}</p>
      )}
      {asking && <RequestMedicineForm medicine={asking === 'other' ? null : asking} onClose={(sent) => { setAsking(null); if (sent) setMineTick((n) => n + 1); }} />}
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list && shown.length === 0 && <p className="text-muted">{t('No medicines listed for this group yet.', 'Wala pang nakalistang gamot para rito.')}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {shown.map((m) => (
          <li key={m.id} className="card space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">{m.name}{m.strength ? ` ${m.strength}` : ''}</p>
                <p className="text-sm text-muted">{t(...(FORMS[m.form] ?? [m.form, m.form]))} · {t(...(AGES[m.age_group] ?? [m.age_group, m.age_group]))}</p>
              </div>
              <StatusBadge status={m.status} />
            </div>
            {m.uses && <p className="text-sm"><span className="font-semibold">{t('What it is for:', 'Para saan:')}</span> {m.uses}</p>}
            {m.how_to_use && (open === m.id ? (
              <p className="whitespace-pre-wrap rounded-lg bg-canvas p-3 text-sm"><span className="font-semibold">{t('How it is used:', 'Paano gamitin:')}</span> {m.how_to_use}</p>
            ) : (
              <button className="text-sm font-semibold text-brand underline" onClick={() => setOpen(m.id)}>{t('How it is used', 'Paano gamitin')}</button>
            ))}
            {m.notes && <p className="text-sm text-muted">{m.notes}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">{t('Updated', 'Na-update')} {formatDate(m.updated_at)}</p>
              {verified && <button className="btn-secondary" onClick={() => setAsking(m)}>{t('Request this medicine', 'Hilingin ang gamot na ito')}</button>}
            </div>
          </li>
        ))}
      </ul>
      {verified && (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <p>{t('Need a medicine that is not on this list?', 'Kailangan ng gamot na wala sa listahan?')}</p>
          <button className="btn-secondary" onClick={() => setAsking('other')}>{t('Ask the health center to get it', 'Hilingin sa health center na magkaroon nito')}</button>
        </div>
      )}
    </div>
  );
}

/** A resident asks for a medicine, or for one to be stocked. Name of the patient and the reason are required. */
function RequestMedicineForm({ medicine, onClose }: { medicine: PublicMedicine | null; onClose: (sent: boolean) => void }) {
  const { t } = useLang();
  const { me } = useAuth();
  const [f, setF] = useState({ medicine_name: '', quantity: '', patient_name: me?.profile?.full_name ?? '', patient_age: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/medicine-requests', { method: 'POST', json: { medicine_id: medicine?.id, medicine_name: medicine ? undefined : f.medicine_name, quantity: f.quantity, patient_name: f.patient_name, patient_age: f.patient_age, reason: f.reason } });
      onClose(true);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send} className="card space-y-3 border-2 border-brand">
      <h2 className="text-lg font-semibold">{medicine ? `${t('Request', 'Hilingin')}: ${medicine.name}${medicine.strength ? ` ${medicine.strength}` : ''}` : t('Ask the health center to get a medicine', 'Hilingin sa health center ang isang gamot')}</h2>
      <p className="text-sm text-muted">{t('The health center checks your request. If approved, you get a date and time to come and claim it. Bring a valid ID.', 'Susuriin ng health center ang iyong hiling. Kapag naaprubahan, bibigyan ka ng petsa at oras para kunin ito. Magdala ng valid ID.')}</p>
      {medicine?.status === 'out' && <Alert tone="warn">{t('This medicine is out of stock right now. You can still request it; the health center will tell you when it is available.', 'Ubos ito ngayon. Puwede ka pa ring humiling; sasabihan ka kapag mayroon na.')}</Alert>}
      {!medicine && (
        <div><label htmlFor="mr-name" className="field-label">{t('Name of the medicine', 'Pangalan ng gamot')}</label><input id="mr-name" required maxLength={120} className="field-input" placeholder={t('e.g. Amlodipine 5 mg', 'hal. Amlodipine 5 mg')} value={f.medicine_name} onChange={set('medicine_name')} /></div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label htmlFor="mr-pn" className="field-label">{t('Full name of the patient', 'Buong pangalan ng pasyente')}</label><input id="mr-pn" required minLength={3} maxLength={120} className="field-input" value={f.patient_name} onChange={set('patient_name')} /><p className="mt-1 text-xs text-muted">{t('Your name, or your family member\'s if it is for them.', 'Ang iyong pangalan, o ng kapamilya kung para sa kanila.')}</p></div>
        <div><label htmlFor="mr-age" className="field-label">{t('Age of the patient', 'Edad ng pasyente')}</label><input id="mr-age" type="number" min={0} max={130} className="field-input" value={f.patient_age} onChange={set('patient_age')} /></div>
      </div>
      <div><label htmlFor="mr-why" className="field-label">{t('Reason or purpose', 'Dahilan o layunin')}</label><textarea id="mr-why" required minLength={3} maxLength={500} rows={3} className="field-input" placeholder={t('e.g. Fever for 2 days; maintenance for high blood pressure', 'hal. Lagnat ng 2 araw; maintenance sa high blood')} value={f.reason} onChange={set('reason')} /></div>
      <div className="sm:w-1/3"><label htmlFor="mr-q" className="field-label">{t('How many (optional)', 'Ilan (opsyonal)')}</label><input id="mr-q" type="number" min={1} max={1000} className="field-input" value={f.quantity} onChange={set('quantity')} /></div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? t('Sending…', 'Ipinapadala…') : t('Send request', 'Ipadala')}</button>
        <button type="button" className="btn-secondary" onClick={() => onClose(false)}>{t('Cancel', 'Kanselahin')}</button>
      </div>
    </form>
  );
}

type MedRequest = { id: string; medicine_id: string | null; medicine_name: string | null; quantity: number | null; patient_name: string; patient_age: number | null; reason: string; status: 'pending' | 'approved' | 'declined' | 'given' | 'cancelled'; pickup_at: string | null; staff_note: string | null; created_at: string; medicines: { name: string; strength: string | null; unit: string } | null };
const reqName = (r: MedRequest) => (r.medicines ? `${r.medicines.name}${r.medicines.strength ? ` ${r.medicines.strength}` : ''}` : (r.medicine_name ?? ''));

function RequestStatus({ status }: { status: MedRequest['status'] }) {
  const { t } = useLang();
  const map: Record<MedRequest['status'], [string, string, string]> = {
    pending: ['bg-warn-soft text-warn', 'Waiting for approval', 'Naghihintay ng apruba'],
    approved: ['bg-ok-soft text-ok', 'Approved: come on the date given', 'Aprubado: pumunta sa petsang ibinigay'],
    declined: ['bg-danger-soft text-danger', 'Not approved', 'Hindi naaprubahan'],
    given: ['bg-canvas text-muted', 'Received', 'Natanggap na'],
    cancelled: ['bg-canvas text-muted', 'Cancelled', 'Kinansela'],
  };
  const [cls, en, fil] = map[status];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{t(en, fil)}</span>;
}

function MyMedicineRequests() {
  const { t } = useLang();
  const [rows, setRows] = useState<MedRequest[] | null>(null);
  const load = useCallback(() => { api<MedRequest[]>('/medicine-requests/mine').then(setRows).catch(() => setRows([])); }, []);
  useEffect(load, [load]);
  if (!rows?.length) return null;
  async function cancel(id: string) {
    if (!window.confirm(t('Cancel this request?', 'Kanselahin ang hiling na ito?'))) return;
    await api(`/medicine-requests/${id}/cancel`, { method: 'POST' }).catch(() => undefined);
    load();
  }
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">{t('My medicine requests', 'Aking mga hiling na gamot')}</h2>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{reqName(r)}{r.quantity ? ` · ${r.quantity}` : ''} <span className="font-normal text-muted">{t('for', 'para kay')} {r.patient_name}</span></p>
              <RequestStatus status={r.status} />
            </div>
            {r.status === 'approved' && r.pickup_at && <Alert tone="ok">{t('Come to the health center on', 'Pumunta sa health center sa')} <strong>{formatDateTime(r.pickup_at)}</strong>. {t('Bring a valid ID.', 'Magdala ng valid ID.')}{r.staff_note ? ` ${r.staff_note}` : ''}</Alert>}
            {r.status === 'declined' && r.staff_note && <Alert tone="danger">{r.staff_note}</Alert>}
            <p className="text-sm text-muted">{t('Reason', 'Dahilan')}: {r.reason} · {t('sent', 'ipinadala')} {formatDate(r.created_at)}</p>
            <MessagesFromOffice type="medicine" id={r.id} />
            {['pending', 'approved'].includes(r.status) && <button className="text-sm font-semibold text-danger underline" onClick={() => cancel(r.id)}>{t('Cancel request', 'Kanselahin')}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ================================================================ staff

type Batch = { id: string; quantity_received: number; quantity_left: number; expiry_date: string | null; source: string; reference_no: string | null; received_on: string; slip_name: string | null; slip_url: string | null; expired: boolean };
type Medicine = {
  id: string; name: string; form: string; strength: string | null; age_group: string; unit: string; low_stock_level: number; notes: string | null;
  uses: string | null; how_to_use: string | null; is_active: boolean; status: 'ok' | 'low' | 'out'; available: number; expired: number; expiring_soon: number; batches: Batch[];
};
type Mode = 'in' | 'give' | 'remove' | 'history' | 'edit';

/** Health center staff: the stock card for every medicine, with warnings. */
export function MedicineStockPage() {
  const [tab, setTab] = useState<'stock' | 'requests' | 'report'>('stock');
  const [pending, setPending] = useState(0);
  useEffect(() => {
    api<{ pending: number }>('/manage/medicine-requests?status=pending').then((r) => setPending(r.pending)).catch(() => undefined);
  }, [tab]);
  return (
    <div className="space-y-5">
      <PageHeader title="Medicine stock" subtitle="Record medicines that arrive, are given to residents, or are removed. Staff are warned when stock is low, runs out, or is about to expire." actions={<Link to="/health/medicines" className="btn-secondary">See the public page</Link>} />
      <div role="tablist" className="flex gap-1 border-b border-line">
        {([['stock', 'Stock'], ['requests', `Requests${pending ? ` (${pending})` : ''}`], ['report', 'Monthly report']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === k ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'stock' ? <StockTab /> : tab === 'requests' ? <RequestsTab /> : <ReportTab />}
    </div>
  );
}

function StockTab() {
  const [data, setData] = useState<{ medicines: Medicine[]; expiry_warn_days: number } | null>(null);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState<'' | 'out' | 'low' | 'expiring' | 'expired'>('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<{ id: string; mode: Mode } | null>(null);
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    api<{ medicines: Medicine[]; expiry_warn_days: number }>(`/manage/medicines${showAll ? '?all=1' : ''}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [showAll]);
  useEffect(load, [load]);
  const done = (text: string) => { setOpen(null); setAdding(false); setNotice(text); load(); };

  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const active = data.medicines.filter((m) => m.is_active);
  const counts = {
    out: active.filter((m) => m.status === 'out').length,
    low: active.filter((m) => m.status === 'low').length,
    expiring: active.filter((m) => m.expiring_soon > 0).length,
    expired: data.medicines.filter((m) => m.expired > 0).length,
  };
  const list = data.medicines.filter((m) =>
    (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())) &&
    (!filter || (filter === 'out' && m.status === 'out') || (filter === 'low' && m.status === 'low') || (filter === 'expiring' && m.expiring_soon > 0) || (filter === 'expired' && m.expired > 0)));

  return (
    <div className="space-y-4">
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ['out', 'Out of stock', counts.out, 'border-danger text-danger'],
          ['low', 'Low stock', counts.low, 'border-warn text-warn'],
          ['expiring', `Expiring in ${data.expiry_warn_days} days`, counts.expiring, 'border-warn text-warn'],
          ['expired', 'Expired, still on the shelf', counts.expired, 'border-danger text-danger'],
        ] as const).map(([k, l, n, cls]) => (
          <button key={k} className={`card text-left ${filter === k ? 'ring-2 ring-brand' : ''} ${n ? cls : ''}`} onClick={() => setFilter(filter === k ? '' : k)}>
            <p className="text-2xl font-bold">{n}</p>
            <p className="text-sm">{l}</p>
          </button>
        ))}
      </div>
      {counts.expired > 0 && <Alert tone="danger">Some medicines are past their expiry date. Do not give them out: use Remove → Expired to take them off the count.</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={() => { setAdding(!adding); setOpen(null); }}>{adding ? 'Close' : '+ Add a medicine'}</button>
        <input type="search" aria-label="Search" className="field-input max-w-xs" placeholder="Search medicine" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show medicines no longer kept</label>
      </div>
      {adding && <MedicineForm onDone={() => done('Medicine added. Now use "Stock in" to record how many you have.')} onCancel={() => setAdding(false)} />}

      {list.length === 0 && <p className="text-muted">{data.medicines.length ? 'Nothing matches.' : 'No medicines yet. Add the first one above.'}</p>}
      <ul className="space-y-3">
        {list.map((m) => {
          const mode = open?.id === m.id ? open.mode : null;
          const toggle = (x: Mode) => setOpen(mode === x ? null : { id: m.id, mode: x });
          return (
            <li key={m.id} className={`card space-y-3 ${m.is_active ? '' : 'opacity-60'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{m.name}{m.strength ? ` ${m.strength}` : ''} {!m.is_active && <span className="text-sm text-muted">(no longer kept)</span>}</p>
                  <p className="text-sm text-muted">{FORMS[m.form]?.[0] ?? m.form} · {AGES[m.age_group]?.[0] ?? m.age_group} · warn at {m.low_stock_level} {m.unit}</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold leading-none">{m.available} <span className="text-sm font-normal text-muted">{m.unit}</span></p>
                  <div className="mt-1"><StatusBadge status={m.status} /></div>
                </div>
              </div>
              {(m.expiring_soon > 0 || m.expired > 0) && (
                <p className="text-sm">
                  {m.expiring_soon > 0 && <span className="mr-3 font-semibold text-warn">{m.expiring_soon} expiring soon: give these first</span>}
                  {m.expired > 0 && <span className="font-semibold text-danger">{m.expired} expired: remove them</span>}
                </p>
              )}
              {m.batches.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold">Deliveries in stock ({m.batches.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {m.batches.map((b) => (
                      <li key={b.id} className={`rounded-lg px-3 py-1.5 ${b.expired ? 'bg-danger-soft' : 'bg-canvas'}`}>
                        {b.quantity_left} of {b.quantity_received} left · {b.expiry_date ? `expires ${formatDate(b.expiry_date)}` : 'no expiry date'}{b.expired ? ' (EXPIRED)' : ''} · {SOURCES[b.source] ?? b.source}, received {formatDate(b.received_on)}{b.reference_no ? ` · ref. ${b.reference_no}` : ''}
                        {b.slip_url && <> · <a href={b.slip_url} target="_blank" rel="noreferrer" className="underline">delivery slip</a></>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={mode === 'in' ? 'btn-primary' : 'btn-secondary'} onClick={() => toggle('in')}>+ Stock in</button>
                <button className={mode === 'give' ? 'btn-primary' : 'btn-secondary'} disabled={m.available <= 0} onClick={() => toggle('give')}>Give to resident</button>
                <button className={mode === 'remove' ? 'btn-primary' : 'btn-secondary'} disabled={!m.batches.length} onClick={() => toggle('remove')}>Remove</button>
                <button className={mode === 'history' ? 'btn-primary' : 'btn-secondary'} onClick={() => toggle('history')}>Stock card</button>
                <button className={mode === 'edit' ? 'btn-primary' : 'btn-secondary'} onClick={() => toggle('edit')}>Edit</button>
              </div>
              {mode === 'in' && <StockInForm m={m} onDone={done} />}
              {mode === 'give' && <GiveForm m={m} onDone={done} />}
              {mode === 'remove' && <RemoveForm m={m} onDone={done} />}
              {mode === 'history' && <History m={m} />}
              {mode === 'edit' && <MedicineForm m={m} onDone={() => done('Saved.')} onCancel={() => setOpen(null)} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useSubmit(onDone: (text: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (e: FormEvent, fn: () => Promise<string>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await fn());
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function MedicineForm({ m, onDone, onCancel }: { m?: Medicine; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({
    name: m?.name ?? '', form: m?.form ?? 'tablet', strength: m?.strength ?? '', age_group: m?.age_group ?? 'all', unit: m?.unit ?? 'tablets',
    low_stock_level: String(m?.low_stock_level ?? 20), notes: m?.notes ?? '', uses: m?.uses ?? '', how_to_use: m?.how_to_use ?? '', is_active: m?.is_active ?? true,
  });
  const { busy, error, run } = useSubmit(onDone);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-3"
      onSubmit={(e) => run(e, async () => {
        const body = { ...f, low_stock_level: Number(f.low_stock_level) };
        if (m) await api(`/manage/medicines/${m.id}`, { method: 'PUT', json: body });
        else await api('/manage/medicines', { method: 'POST', json: body });
        return 'Saved.';
      })}
    >
      <h3 className="font-semibold sm:col-span-3">{m ? 'Edit medicine' : 'Add a medicine'}</h3>
      <div><label htmlFor="md-n" className="field-label">Name</label><input id="md-n" required minLength={2} maxLength={120} className="field-input" placeholder="e.g. Paracetamol" value={f.name} onChange={set('name')} /></div>
      <div><label htmlFor="md-s" className="field-label">Strength (optional)</label><input id="md-s" maxLength={60} className="field-input" placeholder="e.g. 500 mg or 120 mg/5 mL" value={f.strength} onChange={set('strength')} /></div>
      <div><label htmlFor="md-f" className="field-label">Form</label><select id="md-f" className="field-input" value={f.form} onChange={set('form')}>{Object.entries(FORMS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label htmlFor="md-a" className="field-label">Who it is for</label><select id="md-a" className="field-input" value={f.age_group} onChange={set('age_group')}>{Object.entries(AGES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label htmlFor="md-u" className="field-label">Counted in</label><input id="md-u" required maxLength={30} className="field-input" placeholder="tablets, bottles, sachets" value={f.unit} onChange={set('unit')} /></div>
      <div><label htmlFor="md-l" className="field-label">Warn me when only this many are left</label><input id="md-l" type="number" min={0} required className="field-input" value={f.low_stock_level} onChange={set('low_stock_level')} /></div>
      <div className="sm:col-span-3"><label htmlFor="md-use" className="field-label">What it is for <span className="font-normal text-muted">(optional, residents see this)</span></label><textarea id="md-use" rows={2} maxLength={1000} className="field-input" placeholder="e.g. For fever and mild pain such as headache or toothache." value={f.uses} onChange={set('uses')} /></div>
      <div className="sm:col-span-3"><label htmlFor="md-how" className="field-label">How it is used <span className="font-normal text-muted">(optional, residents see this)</span></label><textarea id="md-how" rows={3} maxLength={1000} className="field-input" placeholder="e.g. Take after meals with water. Follow the dose the health worker gives. Do not take more than 4 times a day." value={f.how_to_use} onChange={set('how_to_use')} /></div>
      <div className="sm:col-span-3"><label htmlFor="md-note" className="field-label">Short note <span className="font-normal text-muted">(optional, residents see this)</span></label><input id="md-note" maxLength={300} className="field-input" placeholder="e.g. Bring the child's health record." value={f.notes} onChange={set('notes')} /></div>
      {m && <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={f.is_active} onChange={(e) => setF((x) => ({ ...x, is_active: e.target.checked }))} /> Still kept at the health center (untick to hide it from the public page)</label>}
      {error && <div className="sm:col-span-3"><Alert tone="danger">{error}</Alert></div>}
      <div className="flex gap-2 sm:col-span-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function StockInForm({ m, onDone }: { m: Medicine; onDone: (text: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ quantity: '', expiry_date: '', source: 'rhu', reference_no: '', received_on: today });
  const [slip, setSlip] = useState<File | null>(null);
  const { busy, error, run } = useSubmit(onDone);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="grid gap-3 rounded-xl border border-line bg-canvas p-4 sm:grid-cols-3"
      onSubmit={(e) => run(e, async () => {
        const form = new FormData();
        for (const [k, v] of Object.entries(f)) form.set(k, v);
        if (slip) form.set('slip', slip);
        await api(`/manage/medicines/${m.id}/stock-in`, { method: 'POST', form });
        return `Added ${f.quantity} ${m.unit} of ${m.name}.`;
      })}
    >
      <h3 className="font-semibold sm:col-span-3">Stock arrived</h3>
      <div><label htmlFor={`in-q-${m.id}`} className="field-label">How many ({m.unit})</label><input id={`in-q-${m.id}`} type="number" min={1} required className="field-input" value={f.quantity} onChange={set('quantity')} /></div>
      <div><label htmlFor={`in-e-${m.id}`} className="field-label">Expiry date</label><input id={`in-e-${m.id}`} type="date" className="field-input" value={f.expiry_date} onChange={set('expiry_date')} /><p className="mt-1 text-xs text-muted">Printed on the box or bottle.</p></div>
      <div><label htmlFor={`in-s-${m.id}`} className="field-label">Where it came from</label><select id={`in-s-${m.id}`} className="field-input" value={f.source} onChange={set('source')}>{Object.entries(SOURCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label htmlFor={`in-d-${m.id}`} className="field-label">Date received</label><input id={`in-d-${m.id}`} type="date" max={today} className="field-input" value={f.received_on} onChange={set('received_on')} /></div>
      <div><label htmlFor={`in-r-${m.id}`} className="field-label">RIS or slip no. (optional)</label><input id={`in-r-${m.id}`} maxLength={60} className="field-input" value={f.reference_no} onChange={set('reference_no')} /></div>
      <div><label htmlFor={`in-f-${m.id}`} className="field-label">Photo of the delivery slip</label><input id={`in-f-${m.id}`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="field-input" onChange={(e) => setSlip(e.target.files?.[0] ?? null)} /><p className="mt-1 text-xs text-muted">Recommended: the RIS or receipt that came with the medicine.</p></div>
      {error && <div className="sm:col-span-3"><Alert tone="danger">{error}</Alert></div>}
      <button className="btn-primary sm:w-fit" disabled={busy}>{busy ? 'Saving…' : 'Add to stock'}</button>
    </form>
  );
}

type Found = { id: string; name: string; age: number; purok: string | null };

function GiveForm({ m, onDone }: { m: Medicine; onDone: (text: string) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [who, setWho] = useState<Found | null>(null);
  const [outsider, setOutsider] = useState(false);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    const id = setTimeout(() => {
      api<Found[]>(`/manage/medicines-residents?q=${encodeURIComponent(q.trim())}`).then(setFound).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <form
      className="space-y-3 rounded-xl border border-line bg-canvas p-4"
      onSubmit={(e) => run(e, async () => {
        await api(`/manage/medicines/${m.id}/dispense`, { method: 'POST', json: { quantity: Number(quantity), resident_id: who?.id, recipient_name: outsider ? name : undefined, note } });
        return `Recorded: ${quantity} ${m.unit} of ${m.name} given to ${who?.name ?? name}.`;
      })}
    >
      <h3 className="font-semibold">Give to a resident</h3>
      {who ? (
        <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{who.name}</span> <span className="text-sm text-muted">{who.age} years old{who.purok ? ` · ${who.purok}` : ''}</span> <button type="button" className="text-sm underline" onClick={() => setWho(null)}>Change</button></p>
      ) : outsider ? (
        <div>
          <label htmlFor={`g-n-${m.id}`} className="field-label">Name of the person</label>
          <input id={`g-n-${m.id}`} required maxLength={120} className="field-input" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="mt-1 text-sm underline" onClick={() => setOutsider(false)}>Search the residents list instead</button>
        </div>
      ) : (
        <div>
          <label htmlFor={`g-q-${m.id}`} className="field-label">Find the resident</label>
          <input id={`g-q-${m.id}`} type="search" className="field-input" placeholder="Type at least 2 letters of the name" value={q} onChange={(e) => setQ(e.target.value)} />
          {found && (
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-surface">
              {found.map((r) => (
                <li key={r.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-brand-soft" onClick={() => setWho(r)}><span className="font-semibold">{r.name}</span> <span className="text-sm text-muted">{r.age} years old{r.purok ? ` · ${r.purok}` : ''}</span></button></li>
              ))}
              {found.length === 0 && <li className="px-3 py-2 text-sm text-muted">No resident found.</li>}
            </ul>
          )}
          <button type="button" className="mt-1 text-sm underline" onClick={() => setOutsider(true)}>Not on the residents list? Type the name</button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`g-qty-${m.id}`} className="field-label">How many ({m.unit}) · {m.available} available</label><input id={`g-qty-${m.id}`} type="number" min={1} max={m.available} required className="field-input" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
        <div><label htmlFor={`g-note-${m.id}`} className="field-label">Note (optional)</label><input id={`g-note-${m.id}`} maxLength={300} className="field-input" placeholder="e.g. for fever, 3 days" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <p className="text-xs text-muted">The ones expiring first are used first. Who received medicine is private: only health staff see it.</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <button className="btn-primary" disabled={busy || (!who && !(outsider && name.trim()))}>{busy ? 'Saving…' : 'Record'}</button>
    </form>
  );
}

function RemoveForm({ m, onDone }: { m: Medicine; onDone: (text: string) => void }) {
  const firstExpired = m.batches.find((b) => b.expired);
  const [reason, setReason] = useState(firstExpired ? 'expired' : 'damaged');
  const [batch, setBatch] = useState(firstExpired?.id ?? '');
  const [quantity, setQuantity] = useState(firstExpired ? String(firstExpired.quantity_left) : '');
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  return (
    <form
      className="grid gap-3 rounded-xl border border-line bg-canvas p-4 sm:grid-cols-2"
      onSubmit={(e) => run(e, async () => {
        await api(`/manage/medicines/${m.id}/remove`, { method: 'POST', json: { quantity: Number(quantity), reason, batch_id: batch || undefined, note } });
        return `Removed ${quantity} ${m.unit} of ${m.name} (${REASONS[reason]?.toLowerCase()}).`;
      })}
    >
      <h3 className="font-semibold sm:col-span-2">Remove from stock</h3>
      <div><label htmlFor={`r-why-${m.id}`} className="field-label">Why</label><select id={`r-why-${m.id}`} className="field-input" value={reason} onChange={(e) => setReason(e.target.value)}>{Object.entries(REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div>
        <label htmlFor={`r-b-${m.id}`} className="field-label">From which delivery</label>
        <select id={`r-b-${m.id}`} className="field-input" value={batch} onChange={(e) => { setBatch(e.target.value); const b = m.batches.find((x) => x.id === e.target.value); if (b && reason === 'expired') setQuantity(String(b.quantity_left)); }}>
          <option value="">Oldest first (not expired)</option>
          {m.batches.map((b) => <option key={b.id} value={b.id}>{b.quantity_left} left · {b.expiry_date ? `expires ${formatDate(b.expiry_date)}` : 'no expiry'}{b.expired ? ' (EXPIRED)' : ''}</option>)}
        </select>
      </div>
      <div><label htmlFor={`r-q-${m.id}`} className="field-label">How many ({m.unit})</label><input id={`r-q-${m.id}`} type="number" min={1} required className="field-input" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
      <div><label htmlFor={`r-n-${m.id}`} className="field-label">Note {reason === 'other' ? '' : '(optional)'}</label><input id={`r-n-${m.id}`} maxLength={300} required={reason === 'other'} className="field-input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      {error && <div className="sm:col-span-2"><Alert tone="danger">{error}</Alert></div>}
      <button className="btn-danger sm:w-fit" disabled={busy}>{busy ? 'Saving…' : 'Remove'}</button>
    </form>
  );
}

type Move = { id: string; kind: 'in' | 'dispensed' | 'removed'; quantity: number; reason: string | null; note: string | null; created_at: string; to: string | null; by: string | null; expiry_date: string | null; source: string | null; reference_no: string | null; slip_url: string | null };

function History({ m }: { m: Medicine }) {
  const [rows, setRows] = useState<Move[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Move[]>(`/manage/medicines/${m.id}/history`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [m.id]);
  if (!rows) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  if (!rows.length) return <p className="text-sm text-muted">Nothing recorded yet.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-canvas text-left"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">What</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2">Details</th><th className="px-3 py-2">By</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.created_at)}</td>
              <td className="px-3 py-2">{r.kind === 'in' ? <span className="font-semibold text-ok">Stock in</span> : r.kind === 'dispensed' ? 'Given' : <span className="text-danger">Removed</span>}</td>
              <td className="px-3 py-2 text-right font-semibold">{r.kind === 'in' ? '+' : '−'}{r.quantity}</td>
              <td className="px-3 py-2">
                {r.kind === 'in' && <>{r.source ? SOURCES[r.source] : ''}{r.expiry_date ? ` · expires ${formatDate(r.expiry_date)}` : ''}{r.reference_no ? ` · ref. ${r.reference_no}` : ''}{r.slip_url && <> · <a href={r.slip_url} target="_blank" rel="noreferrer" className="underline">slip</a></>}</>}
                {r.kind === 'dispensed' && <>To {r.to ?? '—'}</>}
                {r.kind === 'removed' && <>{r.reason ? REASONS[r.reason] : ''}</>}
                {r.note && <span className="block text-muted">{r.note}</span>}
              </td>
              <td className="px-3 py-2 text-muted">{r.by ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type StaffRequest = MedRequest & { label: string; available: number | null; requester: { name: string; phone: string | null; purok: string | null } | null };

/** Residents' medicine requests: approve with a pickup date and time, decline with a reason, or mark as given. */
function RequestsTab() {
  const [status, setStatus] = useState('open');
  const [data, setData] = useState<{ requests: StaffRequest[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    api<{ requests: StaffRequest[] }>(`/manage/medicine-requests?status=${status}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {([['open', 'Open'], ['given', 'Given'], ['declined', 'Not approved'], ['cancelled', 'Cancelled']] as const).map(([k, l]) => (
          <button key={k} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${status === k ? 'border-brand bg-brand text-white' : 'border-line'}`} onClick={() => { setData(null); setStatus(k); }}>{l}</button>
        ))}
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.requests.length === 0 && <p className="text-muted">Nothing here.</p>}
      <ul className="space-y-3">
        {data?.requests.map((r) => <RequestCard key={r.id} r={r} onDone={(text) => { setNotice(text); load(); }} />)}
      </ul>
    </div>
  );
}

function RequestCard({ r, onDone }: { r: StaffRequest; onDone: (text: string) => void }) {
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setHours(9, 0, 0, 0);
  const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [mode, setMode] = useState<'' | 'approve' | 'decline' | 'given'>('');
  const [pickup, setPickup] = useState(r.pickup_at ? local(new Date(r.pickup_at)) : local(tomorrow));
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(r.quantity ? String(r.quantity) : '');
  const { busy, error, run } = useSubmit(onDone);
  const open = r.status === 'pending' || r.status === 'approved';
  const decide = (json: object) => api(`/manage/medicine-requests/${r.id}/decide`, { method: 'POST', json });
  return (
    <li className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">
            {r.label}{r.quantity ? ` · ${r.quantity}` : ''}{' '}
            {!r.medicine_id && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">Not on the list: request to stock</span>}
          </p>
          <p className="text-sm">For <strong>{r.patient_name}</strong>{r.patient_age !== null ? `, ${r.patient_age} years old` : ''}</p>
          <p className="text-sm text-muted">
            Asked by {r.requester?.name ?? '—'}{r.requester?.purok ? ` · ${r.requester.purok}` : ''}{r.requester?.phone ? ` · ${r.requester.phone}` : ''} · {formatDateTime(r.created_at)}
          </p>
        </div>
        <div className="text-right">
          <RequestStatus status={r.status} />
          {r.available !== null && (
            <p className={`mt-1 text-sm font-semibold ${r.available > 0 ? 'text-ok' : 'text-danger'}`}>{r.available > 0 ? `${r.available} ${r.medicines?.unit ?? ''} in stock` : 'Out of stock'}</p>
          )}
        </div>
      </div>
      <p className="rounded-lg bg-canvas px-3 py-2 text-sm"><span className="font-semibold">Reason:</span> {r.reason}</p>
      {r.status === 'approved' && r.pickup_at && <p className="text-sm font-semibold text-ok">Pickup: {formatDateTime(r.pickup_at)}{r.staff_note ? ` · ${r.staff_note}` : ''}</p>}
      {r.status === 'declined' && r.staff_note && <p className="text-sm text-danger">Reason given: {r.staff_note}</p>}
      {open && (
        <div className="flex flex-wrap gap-2">
          <button className={mode === 'approve' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode(mode === 'approve' ? '' : 'approve')}>{r.status === 'approved' ? 'Change pickup time' : 'Approve and set pickup'}</button>
          <button className={mode === 'given' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode(mode === 'given' ? '' : 'given')}>Given</button>
          <button className={mode === 'decline' ? 'btn-danger' : 'btn-secondary text-danger'} onClick={() => setMode(mode === 'decline' ? '' : 'decline')}>Not approved</button>
          <MessageButton type="medicine" id={r.id} />
        </div>
      )}
      {mode === 'approve' && (
        <form
          className="grid gap-3 rounded-xl border border-line bg-canvas p-3 sm:grid-cols-2"
          onSubmit={(e) => run(e, async () => {
            await decide({ action: 'approve', pickup_at: new Date(pickup).toISOString(), note });
            return `Approved. ${r.requester?.name ?? 'The resident'} was told to come on ${formatDateTime(new Date(pickup).toISOString())}.`;
          })}
        >
          <div>
            <label htmlFor={`pk-${r.id}`} className="field-label">Date and time to come</label>
            <input id={`pk-${r.id}`} type="datetime-local" required className="field-input" value={pickup} onChange={(e) => setPickup(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`pkn-${r.id}`} className="field-label">Note (optional)</label>
            <input id={`pkn-${r.id}`} maxLength={500} className="field-input" placeholder="e.g. Bring the child's health record." value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {r.available === 0 && <p className="text-sm text-warn sm:col-span-2">This medicine is out of stock. Pick a date after the next delivery.</p>}
          {error && <div className="sm:col-span-2"><Alert tone="danger">{error}</Alert></div>}
          <button className="btn-primary sm:w-fit" disabled={busy}>{busy ? 'Saving…' : 'Approve and notify'}</button>
        </form>
      )}
      {mode === 'decline' && (
        <form
          className="space-y-3 rounded-xl border border-line bg-canvas p-3"
          onSubmit={(e) => run(e, async () => {
            await decide({ action: 'decline', note });
            return 'Marked as not approved. The resident was told why.';
          })}
        >
          <label htmlFor={`dn-${r.id}`} className="field-label">Reason (the resident will see this)</label>
          <textarea id={`dn-${r.id}`} required minLength={3} maxLength={500} rows={2} className="field-input" placeholder="e.g. Please come for a check-up first. This medicine needs a doctor's advice." value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <Alert tone="danger">{error}</Alert>}
          <button className="btn-danger" disabled={busy}>{busy ? 'Saving…' : 'Send'}</button>
        </form>
      )}
      {mode === 'given' && (
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-canvas p-3"
          onSubmit={(e) => run(e, async () => {
            await decide({ action: 'given', quantity: qty ? Number(qty) : undefined });
            return r.medicine_id ? `Recorded as given. ${qty} taken off the stock.` : 'Recorded as given.';
          })}
        >
          {r.medicine_id ? (
            <div>
              <label htmlFor={`gq-${r.id}`} className="field-label">How many were given ({r.medicines?.unit ?? 'pieces'})</label>
              <input id={`gq-${r.id}`} type="number" min={1} required className="field-input w-40" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
          ) : (
            <p className="text-sm text-muted">This medicine is not on the stock list, so nothing is taken off the count.</p>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Confirm given'}</button>
        </form>
      )}
    </li>
  );
}

type ReportRow = { id: string; name: string; form: string; unit: string; age_group: string; opening: number; received: number; given: number; removed: number; closing: number };

function ReportTab() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    setError('');
    api<{ rows: ReportRow[] }>(`/manage/medicines-report?month=${month}`).then((r) => setRows(r.rows)).catch((e) => setError(errorMessage(e)));
  }, [month]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div><label htmlFor="rp-m" className="field-label">Month</label><input id="rp-m" type="month" className="field-input" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></div>
        <button className="btn-secondary" onClick={() => downloadFile(`/manage/medicines-report?month=${month}&format=csv`, `medicine-stock-${month}.csv`)}>Download for the RHU (CSV)</button>
        <button className="btn-secondary" onClick={() => window.print()}>Print</button>
      </div>
      <p className="text-sm text-muted">For each medicine: how many at the start of the month, received, given to residents, removed, and left at the end.</p>
      {error && <Alert tone="danger">{error}</Alert>}
      {!rows && !error && <Spinner />}
      {rows && rows.length === 0 && <p className="text-muted">Nothing recorded for this month.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-canvas text-left"><tr><th className="px-3 py-2">Medicine</th><th className="px-3 py-2 text-right">Start</th><th className="px-3 py-2 text-right">Received</th><th className="px-3 py-2 text-right">Given</th><th className="px-3 py-2 text-right">Removed</th><th className="px-3 py-2 text-right">End</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-3 py-2"><span className="font-semibold">{r.name}</span> <span className="text-muted">({r.unit})</span></td>
                  <td className="px-3 py-2 text-right">{r.opening}</td>
                  <td className="px-3 py-2 text-right text-ok">{r.received ? `+${r.received}` : 0}</td>
                  <td className="px-3 py-2 text-right">{r.given}</td>
                  <td className="px-3 py-2 text-right">{r.removed}</td>
                  <td className="px-3 py-2 text-right font-semibold">{r.closing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
