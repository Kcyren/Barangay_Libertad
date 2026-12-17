import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert } from '../../components/ui';
import { QrImage } from '../../components/services';
import { useFeature } from '../../lib/useFeature';

/** Profile QR for assembly attendance and household invitations. */
export function MyQrCode() {
  const { me } = useAuth();
  const [data, setData] = useState<{ member_code: string; attended: { scanned_at: string; assemblies: { title: string } | null }[] } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && !data) api<typeof data>('/me/member-code').then(setData).catch(() => undefined);
  }, [open, data]);
  if (me?.profile?.status !== 'verified') return null;
  return (
    <section className="card space-y-3" aria-labelledby="qr">
      <h2 id="qr" className="text-lg font-semibold">My QR code</h2>
      <p className="text-sm text-muted">Show this at barangay assemblies for attendance, or give the code to your head of household so they can add you.</p>
      {!open ? (
        <button className="btn-secondary" onClick={() => setOpen(true)}>Show my QR code</button>
      ) : data ? (
        <div className="flex flex-wrap items-center gap-5">
          <QrImage value={data.member_code} label="My member QR code" />
          <div>
            <p className="text-2xl font-bold tracking-widest">{data.member_code}</p>
            {data.attended.length > 0 && <p className="mt-2 text-sm">Attended: {data.attended.map((a) => a.assemblies?.title).filter(Boolean).join(', ')}</p>}
          </div>
        </div>
      ) : null}
    </section>
  );
}

type HouseholdData = {
  household: { id: string; address: string; head_name: string } | null;
  is_head?: boolean;
  members?: { id: string; user_id: string | null; full_name: string; relationship: string; birthdate: string | null; link_status: string }[];
  invites: { id: string; relationship: string; households: { address: string; profiles: { full_name: string } | null } | null }[];
};

export function HouseholdSettings() {
  const on = useFeature();
  const { me } = useAuth();
  const [data, setData] = useState<HouseholdData | null>(null);
  const [form, setForm] = useState({ full_name: '', relationship: '', birthdate: '', member_code: '' });
  const [withAccount, setWithAccount] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api<HouseholdData>('/households/mine').then(setData).catch(() => setData(null));
  }, []);
  const enabled = on('households') && me?.profile?.status === 'verified';
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  if (!enabled || !data) return null;

  async function run(fn: () => Promise<unknown>) {
    setMsg('');
    try {
      await fn();
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  function add(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api('/households/members', { method: 'POST', json: withAccount ? { relationship: form.relationship, member_code: form.member_code } : { full_name: form.full_name, relationship: form.relationship, birthdate: form.birthdate || undefined } });
      setForm({ full_name: '', relationship: '', birthdate: '', member_code: '' });
    });
  }

  return (
    <section className="card space-y-3" aria-labelledby="hh">
      <h2 id="hh" className="text-lg font-semibold">My household</h2>
      <p className="text-sm text-muted">Used for relief distribution and calamity headcounts. Only the head of the household and the Barangay Admin see the member list.</p>
      {msg && <Alert tone="danger">{msg}</Alert>}
      {data.invites.map((i) => (
        <Alert key={i.id} tone="info" title="Household invitation">
          <p>{i.households?.profiles?.full_name} added you as {i.relationship} at {i.households?.address}.</p>
          <div className="mt-2 flex gap-2">
            <button className="btn-primary" onClick={() => run(() => api(`/households/invites/${i.id}`, { method: 'POST', json: { accept: true } }))}>Accept</button>
            <button className="btn-secondary" onClick={() => run(() => api(`/households/invites/${i.id}`, { method: 'POST', json: { accept: false } }))}>Decline</button>
          </div>
        </Alert>
      ))}
      {!data.household ? (
        <button className="btn-secondary" onClick={() => run(() => api('/households', { method: 'POST' }))}>I am the head of my household: start one</button>
      ) : !data.is_head ? (
        <p>You are in the household of {data.household.head_name}, {data.household.address}.</p>
      ) : (
        <>
          <p>Head: you · {data.household.address}</p>
          <ul className="space-y-1">
            {data.members?.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2">
                <span>{m.full_name} · {m.relationship}{m.birthdate ? ` · born ${formatDate(m.birthdate)}` : ''}{m.link_status === 'pending' ? ' · waiting to accept' : ''}</span>
                <button className="text-sm text-danger underline" onClick={() => run(() => api(`/households/members/${m.id}`, { method: 'DELETE' }))}>Remove</button>
              </li>
            ))}
          </ul>
          <form onSubmit={add} className="space-y-2 border-t border-line pt-3">
            <label className="flex items-center gap-2"><input type="checkbox" checked={withAccount} onChange={(e) => setWithAccount(e.target.checked)} /> This person has their own account</label>
            <div className="grid gap-2 sm:grid-cols-3">
              {withAccount ? (
                <input aria-label="Their QR code" placeholder="Their code (Settings > My QR code)" required className="field-input" value={form.member_code} onChange={(e) => setForm({ ...form, member_code: e.target.value })} />
              ) : (
                <>
                  <input aria-label="Full name" placeholder="Full name" required className="field-input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                  <input aria-label="Birthdate" type="date" className="field-input" value={form.birthdate} onChange={(e) => setForm({ ...form, birthdate: e.target.value })} />
                </>
              )}
              <input aria-label="Relationship" placeholder="Relationship (e.g. son, mother)" required className="field-input" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} />
            </div>
            <button className="btn-secondary">Add member</button>
          </form>
        </>
      )}
    </section>
  );
}

type Pet = { id: string; kind: 'dog' | 'cat' | 'other'; name: string; color: string | null; last_vaccination_date: string | null };

export function PetSettings() {
  const on = useFeature();
  const { me } = useAuth();
  const [pets, setPets] = useState<Pet[] | null>(null);
  const [form, setForm] = useState({ kind: 'dog', name: '', color: '', last_vaccination_date: '' });
  const [msg, setMsg] = useState('');
  const enabled = on('pets') && me?.profile?.status === 'verified';
  const load = useCallback(() => {
    api<Pet[]>('/pets').then(setPets).catch(() => setPets(null));
  }, []);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  if (!enabled || !pets) return null;
  async function add(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await api('/pets', { method: 'POST', json: { kind: form.kind, name: form.name, color: form.color || null, last_vaccination_date: form.last_vaccination_date || null } });
      setForm({ kind: 'dog', name: '', color: '', last_vaccination_date: '' });
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <section className="card space-y-3" aria-labelledby="pets">
      <h2 id="pets" className="text-lg font-semibold">My pets</h2>
      <p className="text-sm text-muted">Registered owners are told about free anti-rabies vaccination drives.</p>
      {msg && <Alert tone="danger">{msg}</Alert>}
      <ul className="space-y-1">
        {pets.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2">
            <span>{p.name} · {p.kind}{p.color ? ` · ${p.color}` : ''} · {p.last_vaccination_date ? `vaccinated ${formatDate(p.last_vaccination_date)}` : 'no vaccination recorded'}</span>
            <button className="text-sm text-danger underline" onClick={() => api(`/pets/${p.id}`, { method: 'DELETE' }).then(load)}>Remove</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-2 sm:grid-cols-5">
        <select aria-label="Kind" className="field-input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="dog">Dog</option><option value="cat">Cat</option><option value="other">Other</option></select>
        <input aria-label="Pet name" placeholder="Name" required className="field-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input aria-label="Color" placeholder="Color (optional)" className="field-input" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
        <input aria-label="Last vaccination date" type="date" className="field-input" value={form.last_vaccination_date} onChange={(e) => setForm({ ...form, last_vaccination_date: e.target.value })} />
        <button className="btn-secondary">Add pet</button>
      </form>
    </section>
  );
}

type PickupSlot = { id: string; slot_date: string; start_time: string; end_time: string; capacity: number; booked: number };

/** On a request that is ready: choose a pickup time window. */
export function PickupPicker({ requestId }: { requestId: string }) {
  const on = useFeature();
  const [slots, setSlots] = useState<PickupSlot[] | null>(null);
  const [booking, setBooking] = useState<{ pickup_slots: { slot_date: string; start_time: string; end_time: string } | null } | null>(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api<PickupSlot[]>('/pickup-slots').then(setSlots).catch(() => setSlots([]));
    api<{ booking: typeof booking }>(`/requests/${requestId}/pickup`).then((d) => setBooking(d.booking)).catch(() => undefined);
  }, [requestId]);
  useEffect(() => {
    if (on('pickup_slots')) load();
  }, [load, on]);
  if (!on('pickup_slots') || !slots) return null;
  async function pick(id: string) {
    setMsg('');
    try {
      await api(`/requests/${requestId}/pickup`, { method: 'POST', json: { slot_id: id } });
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <div className="space-y-2">
      <p className="font-semibold">Pickup time</p>
      {booking?.pickup_slots && <p className="text-ok">Your time: {formatDate(booking.pickup_slots.slot_date)}, {booking.pickup_slots.start_time}–{booking.pickup_slots.end_time}</p>}
      {msg && <p className="text-danger">{msg}</p>}
      {slots.length === 0 ? <p className="text-sm text-muted">No pickup times posted. Come during office hours.</p> : (
        <select aria-label="Choose a pickup time" className="field-input max-w-sm" value="" onChange={(e) => e.target.value && pick(e.target.value)}>
          <option value="">{booking ? 'Change time…' : 'Choose a time…'}</option>
          {slots.map((s) => <option key={s.id} value={s.id}>{formatDate(s.slot_date)} {s.start_time}–{s.end_time} ({s.capacity - s.booked} left)</option>)}
        </select>
      )}
    </div>
  );
}

/** 1–5 rating after a request or report is finished. Comments are private to admins. */
export function FeedbackBox({ targetType, targetId }: { targetType: 'request' | 'report'; targetId: string }) {
  const on = useFeature();
  const [given, setGiven] = useState<boolean | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (on('feedback')) api<{ given: boolean }>(`/feedback/given?target_id=${targetId}`).then((d) => setGiven(d.given)).catch(() => setGiven(true));
  }, [targetId, on]);
  if (!on('feedback') || given === null) return null;
  if (given) return <p className="text-sm text-muted">Thank you for your feedback.</p>;
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!rating) return setMsg('Choose a rating.');
    try {
      await api('/feedback', { method: 'POST', json: { target_type: targetType, target_id: targetId, rating, comment: comment || undefined } });
      setGiven(true);
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <form onSubmit={send} className="card space-y-2">
      <p className="font-semibold">How was this service?</p>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating from 1 to 5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={`h-11 w-11 rounded-lg border text-xl ${rating >= n ? 'border-warn bg-warn-soft' : 'border-line'}`} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      <textarea aria-label="Comment (optional)" placeholder="Comment (optional, only admins see it)" rows={2} maxLength={1000} className="field-input" value={comment} onChange={(e) => setComment(e.target.value)} />
      {msg && <p className="text-sm text-danger">{msg}</p>}
      <button className="btn-secondary">Send</button>
    </form>
  );
}

