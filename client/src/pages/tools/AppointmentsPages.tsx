import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field } from '../../components/services';

export type ApptOffice = 'health' | 'barangay' | 'lupon' | 'treasurer' | 'sk';
export const APPT_OFFICES: { key: ApptOffice; en: string; fil: string; icon: string; examples: [string, string] }[] = [
  { key: 'barangay', en: 'Barangay Hall', fil: 'Barangay Hall', icon: '🏛️', examples: ['Clearance pickup, talk to the Secretary', 'Pagkuha ng clearance, makipag-usap sa Kalihim'] },
  { key: 'health', en: 'Health Center', fil: 'Health Center', icon: '➕', examples: ['Check-ups, prenatal, blood pressure, vaccines', 'Check-up, prenatal, blood pressure, bakuna'] },
  { key: 'lupon', en: 'Lupon (disputes)', fil: 'Lupon (alitan)', icon: '⚖️', examples: ['Talk to the Lupon about a dispute or hearing', 'Makipag-usap sa Lupon tungkol sa alitan o pagdinig'] },
  { key: 'treasurer', en: "Treasurer's desk", fil: 'Ingat-yaman', icon: '💰', examples: ['Payments, rentals, receipts', 'Bayarin, renta, resibo'] },
  { key: 'sk', en: 'SK office', fil: 'Opisina ng SK', icon: '🏀', examples: ['Youth programs, scholarships, sports', 'Programa ng kabataan, scholarship, palakasan'] },
];

type Slot = { id: string; office: ApptOffice; service: string; slot_date: string; start_time: string; end_time: string; capacity: number; location: string | null; taken: number; mine: boolean };
type MyAppt = { id: string; status: string; reason: string | null; appointment_slots: { office: ApptOffice; service: string; slot_date: string; start_time: string; end_time: string; location: string | null } | null };

function officeName(key: ApptOffice, t: (en: string, fil: string) => string) {
  const o = APPT_OFFICES.find((x) => x.key === key);
  return o ? t(o.en, o.fil) : key;
}

export function AppointmentsPage() {
  const { me } = useAuth();
  const { t } = useLang();
  const [office, setOffice] = useState<ApptOffice>('barangay');
  const [data, setData] = useState<{ slots: Slot[]; my_appointments: MyAppt[]; can_manage: ApptOffice[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const verified = me?.profile?.status === 'verified';

  const load = useCallback(() => {
    api<typeof data>('/appointments').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function book(id: string) {
    setBusy(id);
    setMsg('');
    setError('');
    try {
      await api(`/appointments/slots/${id}/book`, { method: 'POST', json: { reason: reason || undefined } });
      setMsg(t('Booked. You will get a reminder in your notifications. Please come on time.', 'Naka-book na. Makikita mo ito sa iyong notification. Pumunta sa tamang oras.'));
      setReason('');
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy('');
  }
  async function cancel(id: string) {
    if (!window.confirm(t('Cancel this appointment?', 'Kanselahin ang appointment na ito?'))) return;
    await api(`/appointments/${id}/cancel`, { method: 'POST' }).catch((e) => setError(errorMessage(e)));
    load();
  }

  const upcoming = (data?.my_appointments ?? []).filter((a) => a.status === 'booked' && a.appointment_slots && a.appointment_slots.slot_date >= new Date().toISOString().slice(0, 10));
  const slots = (data?.slots ?? []).filter((s) => s.office === office);
  const byDay = slots.reduce<Record<string, Slot[]>>((m, s) => ({ ...m, [s.slot_date]: [...(m[s.slot_date] ?? []), s] }), {});

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Book an appointment', 'Mag-book ng appointment')}
        subtitle={t('Pick an office and a time. You skip the long wait at the hall.', 'Pumili ng opisina at oras. Hindi ka na maghihintay nang matagal sa hall.')}
        actions={data && data.can_manage.length > 0 ? <Link to="/admin/appointments" className="btn-secondary">{t('Manage times', 'Ayusin ang mga oras')}</Link> : undefined}
      />
      {!verified && <Alert tone="info">{t('Booking opens once your account is verified. You can still look at the open times.', 'Magbubukas ang booking kapag verified na ang iyong account. Puwede mo pa ring tingnan ang mga bukas na oras.')}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      {upcoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{t('My appointments', 'Aking mga appointment')}</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {upcoming.map((a) => (
              <li key={a.id} className="card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-ok">
                <div>
                  <p className="font-semibold">{a.appointment_slots!.service}</p>
                  <p className="text-sm text-muted">
                    {officeName(a.appointment_slots!.office, t)} · {formatDate(a.appointment_slots!.slot_date)} · {a.appointment_slots!.start_time}–{a.appointment_slots!.end_time}
                    {a.appointment_slots!.location ? ` · ${a.appointment_slots!.location}` : ''}
                  </p>
                </div>
                <button className="btn-secondary text-danger" onClick={() => cancel(a.id)}>{t('Cancel', 'Kanselahin')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div role="tablist" aria-label={t('Offices', 'Mga opisina')} className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {APPT_OFFICES.map((o) => {
          const open = (data?.slots ?? []).filter((s) => s.office === o.key && s.taken < s.capacity).length;
          return (
            <button key={o.key} role="tab" aria-selected={office === o.key} onClick={() => setOffice(o.key)} className={`fee-card rounded-2xl border p-3 text-left ${office === o.key ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-brand/40'}`}>
              <span className="text-lg" aria-hidden>{o.icon}</span>
              <span className="block font-semibold text-ink">{t(o.en, o.fil)}</span>
              <span className="block text-xs text-muted">{t(...o.examples)}</span>
              <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${open ? 'bg-ok-soft text-ok' : 'bg-canvas text-muted'}`}>{open ? t(`${open} open times`, `${open} bukas na oras`) : t('No open times', 'Walang bukas na oras')}</span>
            </button>
          );
        })}
      </div>

      {verified && (
        <div className="max-w-md">
          <Field id="ap-reason" label={t('What is it for? (optional, keep it short)', 'Para saan? (hindi kailangan, maikli lang)')}>
            <input id="ap-reason" maxLength={200} className="field-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('e.g. claim my clearance', 'hal. kukunin ang clearance')} />
          </Field>
        </div>
      )}

      {!data ? <Spinner /> : slots.length === 0 ? (
        <p className="card text-muted">{t('This office has no open times yet. Check again soon, or message the office.', 'Wala pang bukas na oras ang opisinang ito. Tingnan muli mamaya, o magmensahe sa opisina.')}</p>
      ) : (
        <div className="space-y-4">
          {Object.entries(byDay).map(([day, list]) => (
            <section key={day}>
              <h3 className="mb-2 font-semibold">{formatDate(day)}</h3>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((s) => {
                  const left = s.capacity - s.taken;
                  return (
                    <li key={s.id} className="card flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold">{s.start_time}–{s.end_time}</p>
                        <p className="truncate text-sm text-muted">{s.service}{s.location ? ` · ${s.location}` : ''}</p>
                        <p className={`text-xs font-semibold ${left > 0 ? 'text-ok' : 'text-danger'}`}>{left > 0 ? t(`${left} left`, `${left} natitira`) : t('Full', 'Puno na')}</p>
                      </div>
                      {s.mine ? <span className="rounded-full bg-ok-soft px-2.5 py-1 text-xs font-bold text-ok">{t('Booked', 'Naka-book')}</span> : (
                        <button className="btn-primary" disabled={!verified || left <= 0 || busy === s.id} onClick={() => book(s.id)}>{t('Book', 'I-book')}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

type AdminSlot = Slot & { appointments: { id: string; status: string; reason: string | null; profiles: { full_name: string; phone: string | null } | null }[] };

export function AppointmentsAdminPage() {
  const { hasRole } = useAuth();
  const { t } = useLang();
  const mine = APPT_OFFICES.filter((o) =>
    o.key === 'health' ? hasRole('barangay_admin', 'health_admin') : o.key === 'treasurer' ? hasRole('barangay_admin', 'treasurer') : o.key === 'sk' ? hasRole('barangay_admin', 'sk_admin') : hasRole('barangay_admin', 'secretary'),
  );
  const [office, setOffice] = useState<ApptOffice>(mine[0]?.key ?? 'barangay');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<{ slots: AdminSlot[]; days_with_slots: string[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ service: '', location: '', from: new Date().toISOString().slice(0, 10), to: '', start: '08:00', end: '12:00', every: '30', capacity: '5', weekdaysOnly: true });

  const load = useCallback(() => {
    setData(null);
    api<typeof data>(`/manage/appointments?office=${office}&date=${date}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [office, date]);
  useEffect(load, [load]);

  function times() {
    const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
    const fmt = (m: number) => {
      const h = Math.floor(m / 60);
      return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    };
    const step = Math.max(10, Number(form.every) || 30);
    const out: { start_time: string; end_time: string }[] = [];
    for (let m = toMin(form.start); m + step <= toMin(form.end) && out.length < 40; m += step) out.push({ start_time: fmt(m), end_time: fmt(m + step) });
    return out;
  }
  function dates() {
    const out: string[] = [];
    const end = form.to || form.from;
    for (let d = new Date(`${form.from}T00:00:00`); d <= new Date(`${end}T00:00:00`) && out.length < 31; d.setDate(d.getDate() + 1)) {
      if (form.weekdaysOnly && (d.getDay() === 0 || d.getDay() === 6)) continue;
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
    return out;
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    const ts = times();
    const ds = dates();
    if (!ts.length || !ds.length) return setError(t('Check the dates and times.', 'Suriin ang mga petsa at oras.'));
    try {
      const r = await api<{ count: number }>('/manage/appointments/slots', { method: 'POST', json: { office, service: form.service, location: form.location || undefined, dates: ds, times: ts, capacity: Number(form.capacity) } });
      setMsg(t(`Added ${r.count} time slots.`, `Naidagdag ang ${r.count} na oras.`));
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  async function remove(id: string) {
    if (!window.confirm(t('Remove this time? People who booked it will be told.', 'Alisin ang oras na ito? Sasabihan ang mga naka-book.'))) return;
    await api(`/manage/appointments/slots/${id}`, { method: 'DELETE' }).catch((x) => setError(errorMessage(x)));
    load();
  }
  async function mark(id: string, status: string) {
    await api(`/manage/appointments/${id}`, { method: 'POST', json: { status } }).catch((x) => setError(errorMessage(x)));
    load();
  }

  const preview = times();
  return (
    <div className="space-y-5">
      <PageHeader title={t('Appointments', 'Mga appointment')} subtitle={t('Open times residents can book, and who is coming each day.', 'Mga oras na puwedeng i-book ng residente, at sino ang darating bawat araw.')} actions={<Link to="/appointments" className="btn-secondary">{t('Resident view', 'Tingin ng residente')}</Link>} />
      {mine.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {mine.map((o) => <button key={o.key} className={office === o.key ? 'btn-primary' : 'btn-secondary'} onClick={() => setOffice(o.key)}>{o.icon} {t(o.en, o.fil)}</button>)}
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}

      <form onSubmit={add} className="card space-y-3">
        <h2 className="text-lg font-semibold">{t('Open new times', 'Magbukas ng bagong oras')}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="as-service" label={t('Service', 'Serbisyo')}><input id="as-service" required minLength={2} maxLength={120} className="field-input" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} placeholder={t('e.g. Clearance pickup', 'hal. Pagkuha ng clearance')} /></Field>
          <Field id="as-loc" label={t('Where (optional)', 'Saan (hindi kailangan)')}><input id="as-loc" maxLength={120} className="field-input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder={t('e.g. Window 1', 'hal. Window 1')} /></Field>
          <Field id="as-from" label={t('From date', 'Mula petsa')}><input id="as-from" type="date" required className="field-input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
          <Field id="as-to" label={t('To date (optional)', 'Hanggang petsa (hindi kailangan)')}><input id="as-to" type="date" className="field-input" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
          <Field id="as-start" label={t('Start time', 'Simula')}><input id="as-start" type="time" required className="field-input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></Field>
          <Field id="as-end" label={t('End time', 'Katapusan')}><input id="as-end" type="time" required className="field-input" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></Field>
          <Field id="as-every" label={t('Each slot (minutes)', 'Bawat slot (minuto)')}><input id="as-every" type="number" min={10} max={240} className="field-input" value={form.every} onChange={(e) => setForm({ ...form, every: e.target.value })} /></Field>
          <Field id="as-cap" label={t('People per slot', 'Tao bawat slot')}><input id="as-cap" type="number" min={1} max={200} className="field-input" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.weekdaysOnly} onChange={(e) => setForm({ ...form, weekdaysOnly: e.target.checked })} /> {t('Skip Saturdays and Sundays', 'Laktawan ang Sabado at Linggo')}</label>
        <p className="text-sm text-muted">{t(`This makes ${preview.length} slots a day on ${dates().length} day(s)`, `Gagawa ito ng ${preview.length} slot bawat araw sa ${dates().length} araw`)}{preview.length ? `: ${preview[0]!.start_time} … ${preview[preview.length - 1]!.end_time}` : ''}.</p>
        <button className="btn-primary">{t('Open these times', 'Buksan ang mga oras na ito')}</button>
      </form>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field id="as-day" label={t('Show day', 'Ipakita ang araw')}><input id="as-day" type="date" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {data && data.days_with_slots.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {data.days_with_slots.slice(0, 10).map((d) => <button key={d} type="button" className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${d === date ? 'border-brand bg-brand text-white' : 'border-line hover:bg-brand-soft'}`} onClick={() => setDate(d)}>{formatDate(d)}</button>)}
            </div>
          )}
        </div>
        {!data ? <Spinner /> : data.slots.length === 0 ? <p className="card text-muted">{t('No times open on this day.', 'Walang bukas na oras sa araw na ito.')}</p> : (
          <ul className="space-y-2">
            {data.slots.map((s) => (
              <li key={s.id} className="card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{s.start_time}–{s.end_time} · {s.service}{s.location ? ` · ${s.location}` : ''} <span className="text-sm font-normal text-muted">({s.appointments.filter((a) => a.status !== 'cancelled').length}/{s.capacity})</span></p>
                  <button className="btn-secondary text-sm text-danger" onClick={() => remove(s.id)}>{t('Remove time', 'Alisin ang oras')}</button>
                </div>
                {s.appointments.length > 0 && (
                  <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                    {s.appointments.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span><b>{a.profiles?.full_name}</b>{a.profiles?.phone ? ` · ${a.profiles.phone}` : ''}{a.reason ? ` · ${a.reason}` : ''}</span>
                        <span className="flex gap-1.5">
                          <button className={`rounded-full px-2.5 py-1 text-xs font-bold ${a.status === 'attended' ? 'bg-ok text-white' : 'bg-ok-soft text-ok'}`} onClick={() => mark(a.id, a.status === 'attended' ? 'booked' : 'attended')}>{t('Came', 'Dumating')}</button>
                          <button className={`rounded-full px-2.5 py-1 text-xs font-bold ${a.status === 'no_show' ? 'bg-danger text-white' : 'bg-danger-soft text-danger'}`} onClick={() => mark(a.id, a.status === 'no_show' ? 'booked' : 'no_show')}>{t('Did not come', 'Hindi dumating')}</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
