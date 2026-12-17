import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { squarePhoto } from '../../lib/image';
import { formatDate } from '../../lib/age';
import type { Official } from '../../lib/types';
import { Alert, Avatar, PageHeader, Spinner } from '../../components/ui';

type Draft = {
  id?: string;
  display_name: string;
  position_title: string;
  committee: string;
  sort_order: string;
  term_start: string;
  term_end: string;
  photo_url: string | null;
  user_id: string;
  contact_enabled: boolean;
};
type Member = { id: string; name: string };
type Position = Official & { user_id: string | null; contact_enabled: boolean };

const EMPTY: Draft = {
  display_name: '',
  position_title: '',
  committee: '',
  sort_order: '100',
  term_start: '',
  term_end: '',
  photo_url: null,
  user_id: '',
  contact_enabled: true,
};

function PositionForm({ officeId, draft, members, onSaved, onCancel }: {
  officeId: string;
  members: Member[];
  draft: Draft;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Draft>(draft);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(draft.photo_url);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      setPhoto(await squarePhoto(file));
      setRemovePhoto(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData();
    for (const key of ['display_name', 'position_title', 'committee', 'sort_order', 'term_start', 'term_end'] as const) {
      data.set(key, form[key]);
    }
    data.set('user_id', form.user_id);
    data.set('contact_enabled', String(form.contact_enabled));
    if (photo) data.set('photo', photo, 'photo.jpg');
    if (removePhoto) data.set('remove_photo', 'true');
    try {
      await api(form.id ? `/manage/positions/${form.id}` : `/manage/offices/${officeId}/positions`, {
        method: form.id ? 'PATCH' : 'POST',
        form: data,
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <h2 className="text-lg font-semibold">{form.id ? 'Edit entry' : 'Add an official'}</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex items-center gap-4">
        <Avatar src={removePhoto ? null : preview} alt="Photo preview" size={88} />
        <div className="space-y-2">
          <label className="btn-secondary cursor-pointer">
            Choose photo
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          </label>
          {(preview || photo) && !removePhoto && (
            <button type="button" className="block text-sm text-danger underline" onClick={() => { setPhoto(null); setPreview(null); setRemovePhoto(true); }}>
              Remove photo
            </button>
          )}
          <p className="text-xs text-muted">Cropped to a square and resized automatically.</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="pf-name" className="field-label">Full name</label>
          <input id="pf-name" required className="field-input" value={form.display_name} onChange={set('display_name')} />
        </div>
        <div>
          <label htmlFor="pf-title" className="field-label">Position</label>
          <input id="pf-title" required placeholder="e.g. Barangay Kagawad" className="field-input" value={form.position_title} onChange={set('position_title')} />
        </div>
        <div>
          <label htmlFor="pf-committee" className="field-label">Committee (optional)</label>
          <input id="pf-committee" placeholder="e.g. Committee on Health" className="field-input" value={form.committee} onChange={set('committee')} />
        </div>
        <div>
          <label htmlFor="pf-order" className="field-label">Display order (lower shows first)</label>
          <input id="pf-order" type="number" min={0} max={9999} className="field-input" value={form.sort_order} onChange={set('sort_order')} />
        </div>
        <div>
          <label htmlFor="pf-start" className="field-label">Term starts</label>
          <input id="pf-start" type="date" className="field-input" value={form.term_start} onChange={set('term_start')} />
        </div>
        <div>
          <label htmlFor="pf-end" className="field-label">Term ends</label>
          <input id="pf-end" type="date" className="field-input" value={form.term_end} onChange={set('term_end')} />
        </div>
      </div>
      <fieldset className="rounded-lg border border-line p-4">
        <legend className="px-1 font-semibold">Contact an official</legend>
        <label htmlFor="pf-user" className="field-label">Linked account (office member)</label>
        <select id="pf-user" className="field-input" value={form.user_id} onChange={set('user_id')}>
          <option value="">Not linked: residents message the office instead</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={form.contact_enabled} onChange={(e) => setForm((f) => ({ ...f, contact_enabled: e.target.checked }))} />
          Show a Contact button for this official
        </label>
        <p className="mt-2 text-xs text-muted">Only office members appear in the list. Add them under Users first. Messages from minors always go to the office inbox.</p>
      </fieldset>
      <p className="text-sm text-muted">
        Entries show in the public directory only while their term is in force. Do not add personal phone numbers or addresses.
      </p>
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function OfficeContact({ officeId }: { officeId: string }) {
  const { bootstrap } = useAuth();
  const office = bootstrap?.offices.find((o) => o.id === officeId);
  const [hotline, setHotline] = useState(office?.hotline ?? '');
  const [hours, setHours] = useState(office?.office_hours ?? '');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setHotline(office?.hotline ?? '');
    setHours(office?.office_hours ?? '');
    setMsg('');
  }, [office]);

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api(`/manage/offices/${officeId}`, { method: 'PUT', json: { hotline, office_hours: hours } });
      setMsg('Saved.');
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <form onSubmit={save} className="card space-y-3">
      <h2 className="text-lg font-semibold">Office contact</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="oc-hotline" className="field-label">Office hotline</label>
          <input id="oc-hotline" className="field-input" value={hotline} onChange={(e) => setHotline(e.target.value)} />
        </div>
        <div>
          <label htmlFor="oc-hours" className="field-label">Office hours</label>
          <input id="oc-hours" className="field-input" value={hours} onChange={(e) => setHours(e.target.value)} />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-secondary">Save contact</button>
        <span role="status" className="text-sm text-muted">{msg}</span>
      </div>
    </form>
  );
}

export function OfficialsManagePage() {
  const { me } = useAuth();
  const offices = me?.managedOffices ?? [];
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? '');
  const [list, setList] = useState<Position[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    if (!officeId) return;
    setList(null);
    api<{ positions: Position[]; members: Member[] }>(`/manage/offices/${officeId}/positions`).then((d) => { setList(d.positions); setMembers(d.members); }).catch((e) => setError(errorMessage(e)));
  }, [officeId]);
  useEffect(load, [load]);

  async function remove(p: Position) {
    if (!window.confirm(`Delete ${p.display_name} (${p.position_title}) from the directory? To keep history, set a term end date instead.`)) return;
    try {
      await api(`/manage/positions/${p.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!offices.length) return <Alert tone="warn">You do not manage any group.</Alert>;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Manage officials directory"
        actions={!editing && <button className="btn-primary" onClick={() => setEditing({ ...EMPTY })}>Add an official</button>}
      />
      {offices.length > 1 && (
        <div>
          <label htmlFor="office" className="field-label">Group</label>
          <select id="office" className="field-input max-w-sm" value={officeId} onChange={(e) => { setOfficeId(e.target.value); setEditing(null); }}>
            {offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {editing && (
        <PositionForm
          key={editing.id ?? 'new'}
          officeId={officeId}
          draft={editing}
          members={members}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {!list ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-muted">No entries yet.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((p) => (
            <li key={p.id} className={`card flex flex-wrap items-center gap-4 ${p.is_current ? '' : 'opacity-70'}`}>
              <Avatar src={p.photo_url} alt="" size={56} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {p.display_name}{' '}
                  {!p.is_current && <span className="ml-1 rounded bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Not in term</span>}
                </p>
                <p className="text-sm">{p.position_title}{p.committee ? ` · ${p.committee}` : ''}</p>
                <p className="text-xs text-muted">
                  Order {p.sort_order}
                  {(p.term_start || p.term_end) && ` · Term ${formatDate(p.term_start) || '…'} to ${formatDate(p.term_end) || '…'}`}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  className="btn-secondary"
                  onClick={() =>
                    setEditing({
                      id: p.id,
                      display_name: p.display_name,
                      position_title: p.position_title,
                      committee: p.committee ?? '',
                      sort_order: String(p.sort_order),
                      term_start: p.term_start ?? '',
                      term_end: p.term_end ?? '',
                      photo_url: p.photo_url,
                      user_id: p.user_id ?? '',
                      contact_enabled: p.contact_enabled,
                    })
                  }
                >
                  Edit
                </button>
                <button className="btn-secondary text-danger" onClick={() => remove(p)}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {officeId && <OfficeContact officeId={officeId} />}
    </div>
  );
}
