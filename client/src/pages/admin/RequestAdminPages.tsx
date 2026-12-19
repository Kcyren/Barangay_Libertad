import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field, peso, QrImage, ServiceStatus, Timeline, type TimelineItem } from '../../components/services';
import { MessageResident } from '../../components/OfficeMessages';
import type { FormFieldDef, RequestItem } from '../services/RequestPages';
import { useLang } from '../../lib/i18n';

const FILTERS = [
  ['active', 'To do', 'Gagawin'],
  ['submitted', 'New', 'Bago'],
  ['under_review', 'Under review', 'Sinusuri'],
  ['approved', 'Approved', 'Aprubado'],
  ['ready', 'Ready for pickup', 'Puwede nang kunin'],
  ['returned', 'Returned', 'Ibinalik'],
  ['released', 'Released', 'Naibigay na'],
  ['all', 'All', 'Lahat'],
] as const;

export function RequestsQueuePage() {
  const { t } = useLang();
  const [status, setStatus] = useState('active');
  const [typeId, setTypeId] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ requests: RequestItem[]; types: { id: string; name: string }[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const p = new URLSearchParams({ status });
    if (typeId) p.set('type_id', typeId);
    if (search) p.set('q', search);
    setData(null);
    api<typeof data>(`/manage/requests?${p}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [status, typeId, search]);

  return (
    <div className="space-y-4">
      <PageHeader title={t('Document requests', 'Mga hiling na dokumento')} actions={<Link to="/admin/desk" className="btn-secondary">{t('Assisted desk', 'Tulong sa desk')}</Link>} />
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([k, en, fil]) => <button key={k} className={k === status ? 'btn-primary' : 'btn-secondary'} onClick={() => setStatus(k)}>{t(en, fil)}</button>)}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
        <input aria-label={t('Search by name or request number', 'Hanapin ayon sa pangalan o numero ng hiling')} placeholder={t('Name or request no. (scan the claim stub QR into this box)', 'Pangalan o numero ng hiling (i-scan dito ang QR ng claim stub)')} className="field-input max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label={t('Request type', 'Uri ng hiling')} className="field-input max-w-xs" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          <option value="">{t('All types', 'Lahat ng uri')}</option>
          {data?.types.map((ty) => <option key={ty.id} value={ty.id}>{ty.name}</option>)}
        </select>
        <button className="btn-secondary">{t('Search', 'Hanapin')}</button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.requests.length === 0 && <p className="text-muted">{t('Nothing here.', 'Wala rito.')}</p>}
      <ul className="space-y-2">
        {data?.requests.map((r) => (
          <li key={r.id}>
            <Link to={`/admin/requests/${r.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
              <div>
                <p className="font-semibold">{r.resident_name} <span className="font-normal text-muted">· {r.type?.name}</span></p>
                <p className="text-sm text-muted">{r.request_number} · {formatDateTime(r.created_at)}{r.purok ? ` · ${r.purok}` : ''}{r.exemption ? ` · ${t('Exemption', 'Exemption')}: ${r.exemption.name}` : ''}{r.assisted ? ` · ${t('Assisted', 'Tinulungan sa desk')}` : ''}</p>
              </div>
              <ServiceStatus status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ManageDetail = {
  request: RequestItem;
  events: TimelineItem[];
  what_to_bring: string[];
  type: { name: string; form_fields: FormFieldDef[]; purposes: string[]; needs_pb_approval?: boolean };
  resident: { full_name: string; birthdate: string; sex: string | null; address: string; phone: string | null; status: string; purok: string | null; age: number };
  exemption_proof_url: string | null;
  blotter_matches: { report_id: string; report_number: string; respondent: string; status: string }[];
  actor_names: Record<string, string>;
  prints: { created_at: string; is_reprint: boolean }[];
};

export function RequestManagePage() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const { t } = useLang();
  const [data, setData] = useState<ManageDetail | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [exemption, setExemption] = useState<'' | 'approve' | 'reject'>('');
  const [checks, setChecks] = useState({ id_checked: false, fee_recorded: false, signed_and_thumbmarked: false, dry_seal_applied: false });
  const [orNumber, setOrNumber] = useState('');
  const [payOr, setPayOr] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixParts, setFixParts] = useState<string[]>([]);
  const load = useCallback(() => {
    api<ManageDetail>(`/requests/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  const pbOnly = !!data?.type.needs_pb_approval;
  const isPB = hasRole('barangay_admin');
  async function act(action: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/action`, { method: 'POST', json: { action, message: message || undefined, exemption: exemption || undefined, fields: action === 'return' ? fixParts : undefined } });
      setFixParts([]);
      setMessage('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function markPaid(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/paid`, { method: 'POST', json: { or_number: payOr } });
      setPayOr('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function release(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/release`, { method: 'POST', json: { ...checks, or_number: orNumber || undefined } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function voidIt() {
    const reason = window.prompt(t('Why is this document void? (for example: lost, replaced by a new request)', 'Bakit walang bisa ang dokumentong ito? (halimbawa: nawala, pinalitan ng bagong hiling)'));
    if (!reason) return;
    try {
      await api(`/manage/requests/${id}/void`, { method: 'POST', json: { reason } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const r = data.request;
  const s = r.raw_status;
  const allChecked = Object.values(checks).every(Boolean);
  return (
    <div className="space-y-5">
      <PageHeader title={`${r.type?.name}: ${data.resident.full_name}`} subtitle={`${r.request_number} · ${t('sent', 'ipinadala')} ${formatDateTime(r.created_at)}${r.assisted ? ` · ${t('assisted desk', 'tulong sa desk')}` : ''}`} actions={<ServiceStatus status={r.status} />} />
      {error && <Alert tone="danger">{error}</Alert>}
      {data.resident.status !== 'verified' && <Alert tone="warn">{t('This account is', 'Ang account na ito ay')} {data.resident.status}.</Alert>}
      {pbOnly && ['submitted', 'under_review'].includes(s) && (
        <Alert tone="info" title={t("Needs the Punong Barangay's approval", 'Kailangan ang pag-apruba ng Punong Barangay')}>
          {isPB
            ? t('You give the final yes or no on this paper.', 'Ikaw ang huling magpapasya kung oo o hindi sa papel na ito.')
            : s === 'under_review'
              ? t('Checked and waiting for the Punong Barangay. You can still return it for fixing or message the resident.', 'Nasuri na at hinihintay ang Punong Barangay. Puwede mo pa itong ibalik para ayusin o padalhan ng mensahe ang residente.')
              : t('Check the details, then tap "Checked: send to the Punong Barangay". Only the Punong Barangay can approve or deny it.', 'Suriin ang detalye, saka pindutin ang "Nasuri: ipadala sa Punong Barangay". Ang Punong Barangay lang ang puwedeng mag-apruba o tumanggi.')}
        </Alert>
      )}
      {data.blotter_matches.length > 0 && (
        <Alert tone="warn" title={t('Open blotter cases name a similar respondent', 'May bukas na blotter na may kaparehong pangalan ng inirereklamo')}>
          <p>{t('Check before approving. The decision is yours.', 'Suriin bago aprubahan. Ikaw ang magpapasya.')}</p>
          <ul className="ml-5 list-disc">{data.blotter_matches.map((b) => <li key={b.report_id}><Link className="underline" to={`/admin/resident-reports/${b.report_id}`}>{b.report_number}</Link>: {b.respondent} ({b.status})</li>)}</ul>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-1">
          <h2 className="text-lg font-semibold">{t('Resident', 'Residente')}</h2>
          <p>{data.resident.full_name}, {data.resident.age}{data.resident.sex ? `, ${data.resident.sex}` : ''}</p>
          <p>{data.resident.address}{data.resident.purok ? ` · ${data.resident.purok}` : ''}</p>
          {data.resident.phone && <p>{data.resident.phone}</p>}
          <p className="text-sm text-muted">{t('Born', 'Ipinanganak')} {formatDate(data.resident.birthdate)}</p>
        </div>
        <div className="card space-y-1">
          <h2 className="text-lg font-semibold">{t('Request', 'Hiling')}</h2>
          {data.type.form_fields.map((f) => r.form_data[f.key] && <p key={f.key}><span className="font-semibold">{f.label}:</span> {r.form_data[f.key]}</p>)}
          {(r.purposes.length > 0 || r.other_purpose) && <p><span className="font-semibold">{t('Purpose', 'Layunin')}:</span> {[...r.purposes, r.other_purpose].filter(Boolean).join(', ')}</p>}
          {r.preferred_pickup_date && <p><span className="font-semibold">{t('Preferred pickup', 'Gustong araw ng pagkuha')}:</span> {formatDate(r.preferred_pickup_date)}</p>}
          <p><span className="font-semibold">{t('Fee', 'Bayad')}:</span> {peso(r.fee)}{r.fee_locked ? ` (${t('locked', 'nakapirmi na')})` : ` (${t('locks on approval', 'mapipirmi kapag inaprubahan')})`}</p>
          {r.exemption && (
            <p>
              <span className="font-semibold">{t('Exemption', 'Exemption')}:</span> {r.exemption.name} ({r.exemption.status}){' '}
              {data.exemption_proof_url && <a className="underline" href={data.exemption_proof_url} target="_blank" rel="noreferrer">{t('View proof', 'Tingnan ang patunay')}</a>}
            </p>
          )}
          {r.or_number && <p><span className="font-semibold">{t('OR no.', 'Numero ng OR')}:</span> {r.or_number}</p>}
          {r.fee !== null && r.fee > 0 && <p><span className="font-semibold">{t('Payment', 'Bayad')}:</span> {r.paid_at ? <span className="font-semibold text-ok">{t('Paid', 'Bayad na')} {formatDateTime(r.paid_at)}</span> : <span className="font-semibold text-warn">{t('Not paid yet', 'Hindi pa bayad')}</span>}</p>}
          {r.valid_until && <p><span className="font-semibold">{t('Valid until', 'May bisa hanggang')}:</span> {formatDate(r.valid_until)}</p>}
        </div>
      </div>

      {r.fee !== null && r.fee > 0 && !r.paid_at && ['approved', 'ready'].includes(s) && (
        <form onSubmit={markPaid} className="card space-y-3 border-l-4 border-l-warn">
          <h2 className="text-lg font-semibold">{t('Payment at the hall', 'Pagbabayad sa barangay hall')}</h2>
          <p className="text-sm text-muted">{t(`When the resident pays ${peso(r.fee)}, write the official receipt number and tap Mark as paid. The money is added to the funds board.`, `Kapag nagbayad ang residente ng ${peso(r.fee)}, isulat ang numero ng opisyal na resibo at pindutin ang Markahang bayad na. Idadagdag ang pera sa talaan ng pondo.`)}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field id="pay-or" label={t('Official receipt (OR) number', 'Numero ng opisyal na resibo (OR)')}>
              <input id="pay-or" required maxLength={40} className="field-input max-w-xs" value={payOr} onChange={(e) => setPayOr(e.target.value)} />
            </Field>
            <button className="btn-primary" disabled={busy || !payOr.trim()}>{t('Mark as paid', 'Markahang bayad na')}</button>
          </div>
        </form>
      )}

      {['submitted', 'under_review', 'approved'].includes(s) && (
        <div className="card space-y-3">
          <h2 className="text-lg font-semibold">{t('Action', 'Aksyon')}</h2>
          {r.exemption?.status === 'claimed' && s !== 'approved' && (
            <fieldset className="flex flex-wrap gap-4">
              <legend className="font-semibold">{t('Fee exemption', 'Exemption sa bayad')}</legend>
              <label className="flex items-center gap-2"><input type="radio" name="ex" checked={exemption === 'approve'} onChange={() => setExemption('approve')} /> {t('Approve (no fee)', 'Aprubahan (walang bayad)')}</label>
              <label className="flex items-center gap-2"><input type="radio" name="ex" checked={exemption === 'reject'} onChange={() => setExemption('reject')} /> {t('Reject (regular fee)', 'Tanggihan (karaniwang bayad)')}</label>
            </fieldset>
          )}
          <fieldset className="rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{t('If you return it: which parts must be fixed?', 'Kung ibabalik mo: aling bahagi ang dapat ayusin?')}</legend>
            <p className="mb-2 text-xs text-muted">{t('Tick only what is wrong (for example a blurred picture). The resident fixes just those, not the whole form. Tick nothing to reopen the whole form.', 'Lagyan ng tsek ang mali lang (halimbawa, malabong litrato). Iyon lang ang aayusin ng residente, hindi ang buong form. Walang tsek para buksan muli ang buong form.')}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {[
                ...data.type.form_fields.map((f) => [f.key, f.label] as const),
                ...(data.type.purposes.length ? [['purposes', t('Purpose', 'Layunin')] as const] : []),
                ['pickup_date', t('Pickup date', 'Araw ng pagkuha')] as const,
                ...(r.exemption ? [['exemption', t('Proof for the fee exemption', 'Patunay para sa exemption sa bayad')] as const] : []),
              ].map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={fixParts.includes(k)} onChange={(e) => setFixParts((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
                  {l}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">{t("Name, birthdate or address wrong? Those come from the resident's account: correct them in Accounts.", 'Mali ang pangalan, petsa ng kapanganakan o tirahan? Galing iyon sa account ng residente: itama sa Mga account.')}</p>
          </fieldset>
          <Field id="a-msg" label={t('Message to the resident', 'Mensahe sa residente')} hint={t('Required when returning or denying: say what to fix, or why it is denied.', 'Kailangan kapag ibinabalik o tinatanggihan: sabihin kung ano ang aayusin, o bakit tinanggihan.')}>
            <textarea id="a-msg" rows={2} maxLength={1000} className="field-input" value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {s === 'submitted' && <button className={pbOnly && !isPB ? 'btn-primary' : 'btn-secondary'} disabled={busy} onClick={() => act('review')}>{pbOnly && !isPB ? t('Checked: send to the Punong Barangay', 'Nasuri: ipadala sa Punong Barangay') : t('Mark under review', 'Markahang sinusuri')}</button>}
            {s !== 'approved' && (!pbOnly || isPB) && <button className="btn-primary" disabled={busy} onClick={() => act('approve')}>{t('Approve', 'Aprubahan')}</button>}
            {s !== 'approved' && <button className="btn-secondary" disabled={busy} onClick={() => act('return')}>{t('Return for fixing', 'Ibalik para ayusin')}</button>}
            {s !== 'approved' && (!pbOnly || isPB) && <button className="btn-secondary text-danger" disabled={busy} onClick={() => act('deny')}>{t('Deny', 'Tanggihan')}</button>}
            {s === 'approved' && <button className="btn-primary" disabled={busy} onClick={() => act('ready')}>{r.type?.requires_pickup ? t('Ready for pickup', 'Puwede nang kunin') : t('Mark done', 'Markahang tapos')}</button>}
            <button className="btn-secondary" disabled={busy || !message} onClick={() => act('note')}>{t('Save as internal note', 'I-save bilang panloob na tala')}</button>
          </div>
        </div>
      )}

      {!['cancelled', 'void'].includes(s) && <MessageResident type="request" id={r.id} />}

      {s === 'ready' && (
        <form onSubmit={release} className="card space-y-3">
          <h2 className="text-lg font-semibold">{t('Release checklist', 'Checklist bago ibigay')}</h2>
          {([
            ['id_checked', t('Valid ID checked', 'Nasuri ang valid ID')],
            ['fee_recorded', r.fee && r.fee > 0 ? t(`Fee of ${peso(r.fee)} received and recorded`, `Natanggap at naitala ang bayad na ${peso(r.fee)}`) : t('No fee due (confirmed)', 'Walang bayad (nakumpirma)')],
            ['signed_and_thumbmarked', t('Resident signed and gave a right thumbmark', 'Pumirma at nag-thumbmark (kanan) ang residente')],
            ['dry_seal_applied', t('Dry seal applied', 'Nalagyan ng dry seal')],
          ] as const).map(([k, l]) => (
            <label key={k} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={checks[k]} onChange={(e) => setChecks((c) => ({ ...c, [k]: e.target.checked }))} /> {l}
            </label>
          ))}
          {r.fee !== null && r.fee > 0 && !r.paid_at && (
            <Field id="or" label={t('Official receipt number', 'Numero ng opisyal na resibo')}>
              <input id="or" required maxLength={40} className="field-input max-w-xs" value={orNumber} onChange={(e) => setOrNumber(e.target.value)} />
            </Field>
          )}
          <button className="btn-primary" disabled={busy || !allChecked}>{t('Released', 'Naibigay na')}</button>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        {['ready', 'released'].includes(s) && <Link to={r.type?.slug === 'clearance' ? `/requests/${id}/paper` : `/admin/requests/${id}/print`} className="btn-secondary">{data.prints.length ? t('Reprint', 'I-print muli') : t('Print', 'I-print')}</Link>}
        {!['denied', 'cancelled'].includes(s) && <Link to={`/requests/${id}/paper`} className="btn-secondary">{['ready', 'released'].includes(s) ? t('View the paper', 'Tingnan ang papel') : t('Preview the filled-in form', 'Silipin ang napunang form')}</Link>}
        {s === 'released' && !r.is_void && <button className="btn-secondary text-danger" onClick={voidIt}>{t('Mark void', 'Markahang walang bisa')}</button>}
      </div>
      {data.prints.length > 0 && <p className="text-sm text-muted">{t(`Printed ${data.prints.length} time(s); last`, `Na-print nang ${data.prints.length} beses; huli noong`)} {formatDateTime(data.prints[data.prints.length - 1]!.created_at)}.</p>}
      <section>
        <h2 className="mb-2 text-lg font-semibold">{t('Timeline', 'Kasaysayan')}</h2>
        <Timeline items={data.events} names={data.actor_names} />
      </section>
    </div>
  );
}

type PrintData = {
  settings: { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name: string | null; logo_url: string | null };
  title: string;
  body: string;
  request_number: string;
  verification_code: string | null;
  fee: number;
  or_number: string | null;
  exempt: boolean;
  issued_date: string | null;
  valid_until: string | null;
  reprint: boolean;
};

export function RequestPrintPage() {
  const { id } = useParams();
  const [data, setData] = useState<PrintData | null>(null);
  const [error, setError] = useState('');
  const { t } = useLang();
  const [paper, setPaper] = useState<'A4' | 'legal'>('A4');
  const started = useRef(false);
  useEffect(() => {
    // Each open of this page logs one print (the guard stops a double log in development).
    if (started.current) return;
    started.current = true;
    api<PrintData>(`/manage/requests/${id}/print`, { method: 'POST' }).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const s = data.settings;
  return (
    <div>
      <style>{`@media print { @page { size: ${paper === 'A4' ? 'A4' : 'legal'}; margin: 18mm; } header, nav, footer, .no-print { display: none !important; } main { max-width: none !important; padding: 0 !important; } body { background: white; } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={() => window.print()}>{t('Print', 'I-print')}</button>
        <label className="flex items-center gap-2">{t('Paper', 'Papel')}
          <select className="field-input" value={paper} onChange={(e) => setPaper(e.target.value as 'A4' | 'legal')}>
            <option value="A4">A4</option>
            <option value="legal">Legal</option>
          </select>
        </label>
        <Link to={`/admin/requests/${id}`} className="btn-secondary">{t('Back', 'Bumalik')}</Link>
        {data.reprint && <span className="text-sm font-semibold text-warn">{t('Reprint (logged)', 'Muling pag-print (naitala)')}</span>}
      </div>
      <article className="mx-auto max-w-[180mm] bg-white p-8 font-serif text-black">
        <header className="text-center" style={{ display: 'block' }}>
          {s.logo_url && <img src={s.logo_url} alt="" className="mx-auto mb-2 h-20 w-20 object-contain" />}
          <p>Republic of the Philippines</p>
          {s.province && <p>Province of {s.province}</p>}
          {s.municipality && <p>{s.municipality}</p>}
          <p className="text-lg font-bold">{s.barangay_name.toUpperCase()}</p>
          <p className="font-semibold">OFFICE OF THE PUNONG BARANGAY</p>
        </header>
        <h1 className="my-8 text-center text-2xl font-bold tracking-wide">{data.title}</h1>
        <div className="whitespace-pre-wrap text-justify leading-8">{data.body}</div>
        <div className="mt-16 flex items-end justify-between gap-6">
          <div className="text-sm">
            {data.verification_code && <QrImage value={`${window.location.origin}/verify/${data.verification_code}`} size={110} label="Scan to check this document" />}
            <p className="mt-1">No. {data.request_number}</p>
            <p>{data.exempt ? 'Fee: exempt' : data.fee > 0 ? `Fee: ${peso(data.fee)}${data.or_number ? ` · OR ${data.or_number}` : ''}` : 'Fee: none'}</p>
            {data.valid_until && <p>Valid until {formatDate(data.valid_until)}</p>}
            <p className="mt-6">Signature: ____________________</p>
            <p>Right thumbmark: ☐</p>
          </div>
          <div className="text-center">
            <p className="font-bold uppercase">{s.punong_barangay_name ?? '______________________'}</p>
            <p>Punong Barangay</p>
          </div>
        </div>
      </article>
    </div>
  );
}

type TypeRow = {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  description: string | null;
  requires_pickup: boolean;
  validity_days: number | null;
  template_title: string | null;
  template_body: string | null;
  checks_blotter: boolean;
  needs_pb_approval?: boolean;
  privacy_level: string;
  current_fee: number;
  fee_history: { amount: number; effective_from: string }[];
  exemption_ids: string[];
  what_to_bring: string[];
};
type ExemptionType = { id: string; name: string; proof_required: boolean; proof_hint: string | null; is_active: boolean };

export function RequestTypesPage() {
  const [data, setData] = useState<{ types: TypeRow[]; exemption_types: ExemptionType[] } | null>(null);
  const [error, setError] = useState('');
  const { t } = useLang();
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<typeof data>('/manage/request-types').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('Request types and fees', 'Mga uri ng hiling at bayad')} subtitle={t('Fee changes apply to new requests only; approved requests keep their locked fee.', 'Ang bagong bayad ay para lang sa mga bagong hiling; ang mga naaprubahan ay mananatili sa nakapirming bayad.')} />
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="space-y-2">
        {data.types.map((ty) => (
          <li key={ty.id} className="card">
            <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === ty.id ? null : ty.id)} aria-expanded={open === ty.id}>
              <span className="font-semibold">{ty.name}{ty.privacy_level === 'private' ? ` (${t('private', 'pribado')})` : ''}{!ty.is_active ? ` — ${t('off', 'nakapatay')}` : ''}</span>
              <span className="text-sm">{peso(ty.current_fee)}</span>
            </button>
            {open === ty.id && <TypeEditor type={ty} exemptions={data.exemption_types} onSaved={load} />}
          </li>
        ))}
      </ul>
      <ExemptionTypes list={data.exemption_types} onSaved={load} />
    </div>
  );
}

function TypeEditor({ type, exemptions, onSaved }: { type: TypeRow; exemptions: ExemptionType[]; onSaved: () => void }) {
  const { t } = useLang();
  const [form, setForm] = useState({
    is_active: type.is_active,
    description: type.description ?? '',
    requires_pickup: type.requires_pickup,
    validity_days: type.validity_days ? String(type.validity_days) : '',
    template_title: type.template_title ?? '',
    template_body: type.template_body ?? '',
    checks_blotter: type.checks_blotter,
    needs_pb_approval: !!type.needs_pb_approval,
  });
  const [fee, setFee] = useState(String(type.current_fee));
  const [feeDate, setFeeDate] = useState(new Date().toISOString().slice(0, 10));
  const [bring, setBring] = useState(type.what_to_bring.join('\n'));
  const [exIds, setExIds] = useState(type.exemption_ids);
  const [msg, setMsg] = useState('');

  async function run(fn: () => Promise<unknown>) {
    setMsg('');
    try {
      await fn();
      setMsg(t('Saved.', 'Na-save.'));
      onSaved();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> {t('Offered to residents', 'Inaalok sa mga residente')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.requires_pickup} onChange={(e) => setForm({ ...form, requires_pickup: e.target.checked })} /> {t('Picked up at the hall', 'Kinukuha sa barangay hall')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.checks_blotter} onChange={(e) => setForm({ ...form, checks_blotter: e.target.checked })} /> {t('Warn about open blotters', 'Magbabala kung may bukas na blotter')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.needs_pb_approval} onChange={(e) => setForm({ ...form, needs_pb_approval: e.target.checked })} /> {t('Only the Punong Barangay can approve', 'Ang Punong Barangay lang ang puwedeng mag-apruba')}</label>
        <Field id={`vd-${type.id}`} label={t('Valid for (days, empty = no expiry)', 'May bisa nang ilang araw (blangko = walang expiry)')}>
          <input id={`vd-${type.id}`} type="number" min={1} className="field-input" value={form.validity_days} onChange={(e) => setForm({ ...form, validity_days: e.target.value })} />
        </Field>
      </div>
      <Field id={`d-${type.id}`} label={t('Description', 'Paglalarawan')}>
        <input id={`d-${type.id}`} className="field-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      <Field id={`tt-${type.id}`} label={t('Printed title', 'Pamagat sa papel')}>
        <input id={`tt-${type.id}`} className="field-input" value={form.template_title} onChange={(e) => setForm({ ...form, template_title: e.target.value })} />
      </Field>
      <Field id={`tb-${type.id}`} label={t('Printed text', 'Teksto sa papel')} hint={`${t('Placeholders', 'Mga pamalit')}: {{full_name}} {{age}} {{sex}} {{birthdate}} {{address}} {{purok}} {{purposes}} {{issued_date}} {{valid_until}} {{barangay_name}} {{municipality}} {{province}} {{punong_barangay}} {{request_number}}, ${t('plus any form field key.', 'at anumang key ng field sa form.')}`}>
        <textarea id={`tb-${type.id}`} rows={8} className="field-input font-mono text-sm" value={form.template_body} onChange={(e) => setForm({ ...form, template_body: e.target.value })} />
      </Field>
      <button
        className="btn-primary"
        onClick={() =>
          run(() =>
            api(`/manage/request-types/${type.id}`, {
              method: 'PUT',
              json: { ...form, description: form.description || null, validity_days: form.validity_days ? Number(form.validity_days) : null, template_title: form.template_title || null, template_body: form.template_body || null },
            }),
          )
        }
      >
        {t('Save settings', 'I-save ang settings')}
      </button>

      <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
        <Field id={`fee-${type.id}`} label={t('New fee (₱)', 'Bagong bayad (₱)')}><input id={`fee-${type.id}`} type="number" min={0} step="0.01" className="field-input w-32" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
        <Field id={`fd-${type.id}`} label={t('Starting', 'Simula sa')}><input id={`fd-${type.id}`} type="date" className="field-input" value={feeDate} onChange={(e) => setFeeDate(e.target.value)} /></Field>
        <button className="btn-secondary" onClick={() => run(() => api(`/manage/request-types/${type.id}/fee`, { method: 'POST', json: { amount: Number(fee), effective_from: feeDate } }))}>{t('Set fee', 'Itakda ang bayad')}</button>
      </div>
      {type.fee_history.length > 0 && <p className="text-xs text-muted">{t('History', 'Kasaysayan')}: {type.fee_history.map((f) => `${peso(f.amount)} ${t('from', 'mula')} ${f.effective_from}`).join(' · ')}</p>}

      <div className="border-t border-line pt-3">
        <Field id={`wb-${type.id}`} label={t('What to bring (one per line)', 'Mga dadalhin (isa bawat linya)')}>
          <textarea id={`wb-${type.id}`} rows={4} className="field-input" value={bring} onChange={(e) => setBring(e.target.value)} />
        </Field>
        <button className="btn-secondary mt-2" onClick={() => run(() => api(`/manage/request-types/${type.id}/what-to-bring`, { method: 'PUT', json: { items: bring.split('\n').map((x) => x.trim()).filter((x) => x.length >= 2) } }))}>{t('Save list', 'I-save ang listahan')}</button>
      </div>

      <fieldset className="border-t border-line pt-3">
        <legend className="font-semibold">{t('Fee exemptions allowed', 'Mga pinapayagang exemption sa bayad')}</legend>
        <div className="flex flex-wrap gap-4">
          {exemptions.map((x) => (
            <label key={x.id} className="flex items-center gap-2">
              <input type="checkbox" checked={exIds.includes(x.id)} onChange={(e) => setExIds((ids) => (e.target.checked ? [...ids, x.id] : ids.filter((i) => i !== x.id)))} />
              {x.name}{x.is_active ? '' : ` (${t('off', 'nakapatay')})`}
            </label>
          ))}
        </div>
        <button className="btn-secondary mt-2" onClick={() => run(() => api(`/manage/request-types/${type.id}/exemptions`, { method: 'PUT', json: { exemption_type_ids: exIds } }))}>{t('Save exemptions', 'I-save ang mga exemption')}</button>
      </fieldset>
    </div>
  );
}

function ExemptionTypes({ list, onSaved }: { list: ExemptionType[]; onSaved: () => void }) {
  const [name, setName] = useState('');
  const { t } = useLang();
  const [proof, setProof] = useState(true);
  const [hint, setHint] = useState('');
  const [msg, setMsg] = useState('');
  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/manage/exemption-types', { method: 'POST', json: { name, proof_required: proof, proof_hint: hint || undefined } });
      setName('');
      setHint('');
      onSaved();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">{t('Exemption types', 'Mga uri ng exemption')}</h2>
      <ul className="space-y-1">
        {list.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-2">
            <span>{x.name}{x.proof_required ? ` · ${t('proof required', 'kailangan ng patunay')}` : ''}</span>
            <button className="btn-secondary" onClick={() => api(`/manage/exemption-types/${x.id}`, { method: 'PUT', json: { is_active: !x.is_active } }).then(onSaved)}>{x.is_active ? t('Turn off', 'Patayin') : t('Turn on', 'Buksan')}</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <Field id="ex-name" label={t('New exemption (e.g. Senior citizen, PWD, Solo parent)', 'Bagong exemption (hal. Senior citizen, PWD, Solo parent)')}><input id="ex-name" required className="field-input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="ex-hint" label={t('Proof hint', 'Paalala sa patunay')}><input id="ex-hint" className="field-input" value={hint} onChange={(e) => setHint(e.target.value)} /></Field>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={proof} onChange={(e) => setProof(e.target.checked)} /> {t('Proof required', 'Kailangan ng patunay')}</label>
        <button className="btn-secondary">{t('Add', 'Idagdag')}</button>
      </form>
      {msg && <p className="text-sm text-danger">{msg}</p>}
    </section>
  );
}
