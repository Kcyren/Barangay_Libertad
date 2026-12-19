import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { SignaturePad } from '../../components/SignaturePad';
import { type CardSettings } from '../../components/ResidentIdCard';
import { checkIdPhoto, type PhotoCheck } from '../../lib/idPhoto';
import { readQr, readQrText, scanId, type IdKind, type ScanOutcome, type ScannedFields } from '../../lib/idScan';
import { MessagesFromOffice } from '../../components/OfficeMessages';
import { freshImport } from '../../lib/freshImport';
import { CHANGE_GROUPS, CardPreview, IdStatus, PhotoGuide, type IdApplication } from './shared';

type Form = {
  last_name: string;
  first_name: string;
  middle_name: string;
  suffix: string;
  birthdate: string;
  sex: string;
  civil_status: string;
  address: string;
  purok_id: string;
  tel_no: string;
  tin: string;
  weight: string;
  height: string;
  blood_type: string;
  emergency_name: string;
  emergency_address: string;
  emergency_tel: string;
  emergency_relationship: string;
};

const EMPTY: Form = {
  last_name: '', first_name: '', middle_name: '', suffix: '', birthdate: '', sex: '', civil_status: '', address: '', purok_id: '',
  tel_no: '', tin: '', weight: '', height: '', blood_type: '', emergency_name: '', emergency_address: '', emergency_tel: '', emergency_relationship: '',
};

const OPEN = ['pending', 'needs_changes', 'for_printing', 'printed'];

export function ResidentIdPage() {
  const { session, me, bootstrap, refresh } = useAuth();
  const { t } = useLang();
  const [apps, setApps] = useState<IdApplication[] | null>(null);
  const [settings, setSettings] = useState<CardSettings | null>(null);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  const [guestDone, setGuestDone] = useState<GuestDone | null>(null);
  const verified = me?.profile?.status === 'verified';

  const load = () => {
    setError('');
    api<CardSettings>('/resident-ids/card-settings').then(setSettings).catch((e) => setError(errorMessage(e)));
    if (session && me?.profile) api<{ applications: IdApplication[] }>('/resident-ids/mine').then((r) => setApps(r.applications)).catch((e) => setError(errorMessage(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [session, me?.profile?.id]);

  const current = apps?.find((a) => OPEN.includes(a.status)) ?? null;
  const last = apps?.[0] ?? null;
  const fallbackSettings: CardSettings = settings ?? {
    barangay_name: bootstrap?.settings.barangay_name ?? 'Barangay Libertad',
    municipality: bootstrap?.settings.municipality ?? null,
    province: bootstrap?.settings.province ?? null,
    punong_barangay_name: bootstrap?.settings.punong_barangay_name ?? null,
  };

  const header = (
    <PageHeader
      title={t('Barangay Resident ID', 'Barangay Resident ID')}
      subtitle={t('Apply online. The barangay prints your ID and you claim it at the hall.', 'Mag-apply online. Ipi-print ng barangay ang iyong ID at kukunin mo sa hall.')}
    />
  );

  if (guestDone) {
    return (
      <div className="space-y-6">
        {header}
        <GuestDoneCard done={guestDone} />
        <TrackCard settings={fallbackSettings} initial={guestDone} />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="space-y-6">
        {header}
        <Steps />
        <Alert tone="info" title={t('No account needed', 'Hindi kailangan ng account')}>
          {t('Just fill in the form. Once the barangay approves your ID you become a verified resident. When you claim the card at the hall you also get your password, and you sign in to this website with your Resident ID number.', 'Punan lang ang form. Kapag inaprubahan ng barangay ang ID, verified resident ka na. Pagkuha ng card sa hall, bibigyan ka rin ng password, at magsa-sign in ka sa website gamit ang Resident ID number.')}{' '}
          <Link to="/login" className="font-semibold underline">{t('Already have an account? Sign in.', 'May account na? Mag-sign in.')}</Link>
        </Alert>
        <TrackCard settings={fallbackSettings} />
        <ApplicationForm settings={fallbackSettings} guest onDone={load} onGuestDone={setGuestDone} />
      </div>
    );
  }

  const notYetVerified = !verified && (
    <Alert tone="info" title={t('Your Resident ID verifies your account', 'Ang Resident ID ang magve-verify ng iyong account')}>
      {t('Apply now. Once the barangay approves your Resident ID, your account becomes a verified resident account and you are counted in the barangay population.', 'Mag-apply na. Kapag inaprubahan ng barangay ang iyong Resident ID, magiging verified resident ang iyong account at mabibilang ka sa populasyon ng barangay.')}
    </Alert>
  );

  // Signed in but never filled in the profile (for example a Google sign-in): the form makes it.
  if (!me?.profile) {
    return (
      <div className="space-y-6">
        {header}
        <Steps />
        {notYetVerified}
        <ApplicationForm settings={fallbackSettings} newProfile onDone={() => { void refresh().then(load); }} />
      </div>
    );
  }

  if (!apps || !settings) return <>{header}{error ? <Alert tone="danger">{error}</Alert> : <Spinner />}</>;

  if (current && current.status !== 'needs_changes') {
    return (
      <div className="space-y-6">
        {header}
        <StatusView app={current} settings={settings} onChange={load} />
      </div>
    );
  }

  if (current?.status === 'needs_changes') {
    return (
      <div className="space-y-6">
        {header}
        <Alert tone="warn" title={t('Please update your application', 'Pakiayos ang iyong application')}>
          <p>{current.change_note}</p>
          <p className="mt-1">{t('Only these can be changed:', 'Ito lang ang puwedeng baguhin:')} <b>{current.change_fields.map((k) => { const g = CHANGE_GROUPS.find((x) => x.key === k); return g ? t(g.en, g.fil) : k; }).join(', ')}</b></p>
        </Alert>
        <ApplicationForm settings={settings} existing={current} onDone={load} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      {last?.status === 'rejected' && !applying && (
        <Alert tone="danger" title={t('Your last application was declined', 'Hindi inaprubahan ang huling application')}>
          {last.reject_reason}
        </Alert>
      )}
      {last?.status === 'released' && !applying ? (
        <>
          <StatusView app={last} settings={settings} onChange={load} />
          <button className="btn-secondary" onClick={() => setApplying(true)}>{t('Apply for a replacement', 'Mag-apply ng kapalit')}</button>
        </>
      ) : (
        <>
          <Steps />
          {notYetVerified}
          <ApplicationForm settings={settings} onDone={() => { void refresh().then(load); }} />
        </>
      )}
    </div>
  );
}

function Steps() {
  const { t } = useLang();
  const steps = [
    [t('Fill in the form', 'Punan ang form'), t('Or scan the QR code or text of any valid ID.', 'O i-scan ang QR code o nakasulat sa kahit anong valid ID.')],
    [t('Add your photo', 'Ilagay ang litrato'), t('Front-facing, plain white background.', 'Nakaharap, puting background.')],
    [t('Barangay review', 'Pagsusuri ng barangay'), t('Approved, or asked to fix a specific item.', 'Aaprubahan, o ipapaayos ang isang bahagi.')],
    [t('Claim at the hall', 'Kunin sa hall'), t('Bring a valid ID; your thumbmark is taken.', 'Magdala ng valid ID; kukunan ng thumbmark.')],
  ];
  return (
    <ol className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
      {steps.map(([h, p], i) => (
        <li key={h} className="card flex flex-col gap-2 p-3 sm:flex-row sm:gap-3 sm:p-4">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-extrabold text-on-brand">{i + 1}</span>
          <div>
            <p className="font-bold">{h}</p>
            <p className="text-xs text-muted">{p}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function StatusView({ app, settings, onChange }: { app: IdApplication; settings: CardSettings; onChange: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const order = ['pending', 'for_printing', 'printed', 'released'];
  const at = order.indexOf(app.status);
  const labels = [t('Submitted', 'Naipasa'), t('Approved', 'Aprubado'), t('Printed · ready to claim', 'Na-print · puwede nang kunin'), t('Released', 'Naibigay')];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t('Your application', 'Ang iyong application')}</h2>
          <IdStatus status={app.status} />
        </div>
        <MessagesFromOffice type="resident_id" id={app.id} />
        <ol className="grid grid-cols-4 gap-2" aria-label={t('Progress', 'Progreso')}>
          {labels.map((l, i) => (
            <li key={l} className="text-center">
              <div className={`mx-auto mb-1.5 h-2 rounded-full ${i <= at ? 'bg-brand' : 'bg-line'}`} />
              <span className={`text-[0.7rem] font-semibold ${i <= at ? 'text-ink' : 'text-muted'}`}>{l}</span>
            </li>
          ))}
        </ol>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">{t('Submitted', 'Naipasa')}</dt><dd className="font-semibold">{formatDate(app.created_at)}</dd></div>
          {app.id_number && <div><dt className="text-muted">{t('ID number', 'Numero ng ID')}</dt><dd className="font-semibold">{app.id_number}</dd></div>}
          {app.issued_at && <div><dt className="text-muted">{t('Date issued', 'Petsa ng pagbigay')}</dt><dd className="font-semibold">{formatDate(app.issued_at)}</dd></div>}
          {app.released_at && <div><dt className="text-muted">{t('Released', 'Naibigay')}</dt><dd className="font-semibold">{formatDate(app.released_at)}</dd></div>}
        </dl>
        {app.status === 'pending' && <Alert>{t('The barangay is checking your details. You will get a notification.', 'Sinusuri ng barangay ang iyong detalye. Makakatanggap ka ng notification.')}</Alert>}
        {app.status === 'for_printing' && <Alert>{t('Approved. Your ID is in the printing list. We will tell you when it is ready.', 'Aprubado. Nasa listahan na ng ipi-print ang iyong ID. Sasabihan ka kapag handa na.')}</Alert>}
        {app.status === 'printed' && <Alert tone="ok" title={t('Ready to claim', 'Puwede nang kunin')}>{t('Claim it at the barangay hall. Bring a valid ID. Your right thumbmark is taken when you claim it.', 'Kunin sa barangay hall. Magdala ng valid ID. Kukunan ang iyong kanang thumbmark sa pagkuha.')}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        {app.status === 'pending' && (
          <button
            className="btn-secondary"
            disabled={busy}
            onClick={async () => {
              if (!confirm(t('Cancel this application?', 'Kanselahin ang application?'))) return;
              setBusy(true);
              try {
                await api(`/resident-ids/${app.id}/cancel`, { method: 'POST' });
                onChange();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('Cancel application', 'Kanselahin')}
          </button>
        )}
      </div>
      <div className="card">
        <p className="eyebrow mb-3">{app.id_number ? t('Your ID', 'Ang iyong ID') : t('Preview', 'Silip')}</p>
        <CardPreview
          data={app}
          settings={settings}
          images={{ photo: app.photo_url, signature: app.signature_url }}
          sample={!app.id_number}
          allowDownload={!!app.id_number}
          fileBase={`resident-id-${app.id_number ?? 'preview'}`}
        />
        {!app.id_number && <p className="mt-3 text-center text-xs text-muted">{t('The ID number is given when approved.', 'Ibibigay ang numero ng ID kapag naaprubahan.')}</p>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the form

type GuestDone = { reference_no: string; birthdate: string };

function GuestDoneCard({ done }: { done: GuestDone }) {
  const { t } = useLang();
  return (
    <div className="card mx-auto max-w-xl space-y-4 text-center">
      <p className="text-4xl text-ok" aria-hidden>✓</p>
      <h2 className="text-xl font-bold">{t('Application sent', 'Naipadala ang application')}</h2>
      <p className="text-sm text-muted">{t('Your reference number. Write it down or take a screenshot:', 'Ang iyong reference number. Isulat o i-screenshot:')}</p>
      <p className="rounded-2xl border-2 border-dashed border-brand bg-brand-soft py-4 font-mono text-3xl font-extrabold tracking-widest text-brand">{done.reference_no}</p>
      <ol className="space-y-1.5 text-left text-sm">
        <li>1. {t('The barangay checks your details and photo (usually within a few working days).', 'Susuriin ng barangay ang iyong detalye at litrato (karaniwang ilang araw ng trabaho).')}</li>
        <li>2. {t('Check your application on this page any time with this reference number and your birthdate.', 'Tingnan ang application dito anumang oras gamit ang reference number at ang iyong kaarawan.')}</li>
        <li>3. {t('Once approved you are a verified resident of the barangay. Claim your card at the hall: you also get your password there, and you sign in with your Resident ID number.', 'Kapag naaprubahan, verified resident ka na ng barangay. Kunin ang card sa hall: doon mo rin makukuha ang password, at magsa-sign in ka gamit ang Resident ID number.')}</li>
      </ol>
    </div>
  );
}

/** Follow an application without signing in: reference number + birthdate. */
function TrackCard({ settings, initial }: { settings: CardSettings; initial?: GuestDone }) {
  const { t } = useLang();
  const [open, setOpen] = useState(!!initial);
  const [reference, setReference] = useState(initial?.reference_no ?? '');
  const [birthdate, setBirthdate] = useState(initial?.birthdate ?? '');
  const [app, setApp] = useState<IdApplication | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const look = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ application: IdApplication }>('/resident-ids/track', { method: 'POST', json: { reference, birthdate } });
      setApp(r.application);
    } catch (err) {
      setApp(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        {t('Already applied? Check your application', 'Nag-apply na? Tingnan ang iyong application')}
      </button>
    );
  }

  return (
    <div className="space-y-4">
      <form onSubmit={look} className="card flex flex-wrap items-end gap-3">
        <div className="min-w-44 flex-1">
          <label htmlFor="trk-ref" className="field-label">{t('Reference number', 'Reference number')}</label>
          <input id="trk-ref" className="field-input font-mono uppercase" placeholder="RID-XXXXXX" required value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="min-w-44 flex-1">
          <label htmlFor="trk-bd" className="field-label">{t('Your date of birth', 'Iyong petsa ng kapanganakan')}</label>
          <input id="trk-bd" type="date" className="field-input" required value={birthdate} onChange={(e) => setBirthdate(e.target.value)} />
        </div>
        <button className="btn-primary" disabled={busy}>{busy ? t('Checking…', 'Tinitingnan…') : t('Check', 'Tingnan')}</button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {app && (
        app.status === 'needs_changes' ? (
          <>
            <Alert tone="warn" title={t('Please update your application', 'Pakiayos ang iyong application')}>
              <p>{app.change_note}</p>
              <p className="mt-1">{t('Only these can be changed:', 'Ito lang ang puwedeng baguhin:')} <b>{app.change_fields.map((k) => { const g = CHANGE_GROUPS.find((x) => x.key === k); return g ? t(g.en, g.fil) : k; }).join(', ')}</b></p>
            </Alert>
            <ApplicationForm settings={settings} existing={app} track={{ reference, birthdate }} onDone={() => void look()} />
          </>
        ) : (
          <div className="card space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <IdStatus status={app.status} />
              <span className="text-sm text-muted">{t('Sent', 'Ipinadala')} {formatDate(app.created_at)}</span>
              {app.id_number && <span className="text-sm">{t('ID No.', 'ID No.')} <b className="font-mono">{app.id_number}</b></span>}
            </div>
            <p className="text-sm">
              {app.status === 'pending' && t('Waiting for the barangay to check it.', 'Hinihintay ang pagsusuri ng barangay.')}
              {app.status === 'for_printing' && t('Approved! You are now a verified resident. Your card is being printed.', 'Aprubado! Verified resident ka na. Ipi-print na ang iyong card.')}
              {app.status === 'printed' && t('Your card is ready. Claim it at the barangay hall and bring a valid ID. You get your sign-in password there.', 'Handa na ang card. Kunin sa barangay hall at magdala ng valid ID. Doon mo makukuha ang password.')}
              {app.status === 'released' && t('Claimed. Sign in with your Resident ID number and the password you got at the hall.', 'Nakuha na. Mag-sign in gamit ang Resident ID number at ang password mula sa hall.')}
              {app.status === 'rejected' && <>{t('Declined:', 'Hindi inaprubahan:')} <b>{app.reject_reason}</b>. {t('You can send a new application below.', 'Puwedeng magpadala ng bagong application sa ibaba.')}</>}
              {app.status === 'cancelled' && t('Cancelled.', 'Kinansela.')}
            </p>
            {app.status === 'released' && <Link to="/login" className="btn-primary">{t('Sign in', 'Mag-sign in')}</Link>}
          </div>
        )
      )}
    </div>
  );
}

function ApplicationForm({ settings, existing, guest, newProfile, track, onDone, onGuestDone }: { settings: CardSettings; existing?: IdApplication; guest?: boolean; newProfile?: boolean; track?: { reference: string; birthdate: string }; onDone: () => void; onGuestDone?: (d: GuestDone) => void }) {
  const { me, bootstrap } = useAuth();
  const { t } = useLang();
  const p = me?.profile as (NonNullable<typeof me>['profile'] & { last_name?: string | null; first_name?: string | null; middle_name?: string | null; suffix?: string | null; civil_status?: string | null }) | undefined;

  const editable = useMemo(() => {
    if (!existing) return null; // everything
    return new Set(existing.change_fields.flatMap((k) => CHANGE_GROUPS.find((g) => g.key === k)?.fields ?? []));
  }, [existing]);
  const canEdit = (f: keyof Form) => !editable || editable.has(f);
  const photoOpen = !existing || existing.change_fields.includes('photo');
  const sigOpen = !existing || existing.change_fields.includes('signature');

  const [form, setForm] = useState<Form>(() => {
    if (existing) {
      const f = { ...EMPTY };
      for (const k of Object.keys(EMPTY) as (keyof Form)[]) f[k] = String((existing as unknown as Record<string, unknown>)[k] ?? '');
      return f;
    }
    return {
      ...EMPTY,
      last_name: p?.last_name ?? '',
      first_name: p?.first_name ?? '',
      middle_name: p?.middle_name ?? '',
      suffix: p?.suffix ?? '',
      birthdate: p?.birthdate ?? '',
      sex: p?.sex ?? '',
      civil_status: p?.civil_status ?? '',
      address: p?.address ?? '',
      purok_id: p?.purok_id ?? '',
      tel_no: p?.phone ?? '',
    };
  });
  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const [filledFrom, setFilledFrom] = useState<'manual' | IdKind>('manual');
  const [photo, setPhoto] = useState<PhotoCheck | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [facing, setFacing] = useState(false);
  const [sig, setSig] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState({ email: '', consent: false });

  const purokName = bootstrap?.puroks.find((x) => x.id === form.purok_id)?.name ?? null;
  const preview = { ...form, purok_name: purokName, id_number: existing?.id_number ?? null };

  const choosePhoto = async (file: File | undefined) => {
    setPhotoError('');
    if (!file) return;
    try {
      setPhoto(await checkIdPhoto(file, t));
    } catch (e) {
      setPhoto(null);
      setPhotoError(errorMessage(e));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (photoOpen && !photo) return setError(t('Please add your ID photo.', 'Pakilagay ang iyong ID photo.'));
    if (photo && !photo.ok) return setError(t('Please fix the photo first.', 'Pakiayos muna ang litrato.'));
    if (photoOpen && !facing) return setError(t('Please confirm your photo follows the guide.', 'Pakikumpirma na sumusunod ang litrato sa gabay.'));
    if (existing && sigOpen && !sig) return setError(t('Please sign again.', 'Pakipirma muli.'));
    if (guest || newProfile) {
      if (!form.sex) return setError(t('Choose male or female.', 'Pumili ng lalaki o babae.'));
      if (!form.purok_id) return setError(t('Choose your purok.', 'Piliin ang iyong purok.'));
      if (!account.consent) return setError(t('Please agree to the privacy notice.', 'Pakisang-ayunan ang privacy notice.'));
    }
    setBusy(true);
    try {
      const fd = new FormData();
      for (const [k, v] of Object.entries(form)) if (canEdit(k as keyof Form)) fd.set(k, v);
      if (!existing) fd.set('filled_from', filledFrom);
      if (photo && photoOpen) fd.set('photo', photo.blob, 'photo.jpg');
      if (sig && sigOpen) fd.set('signature', sig.blob, 'signature.png');
      if (guest) {
        fd.set('email', account.email.trim());
        fd.set('privacy_consent', 'true');
        const r = await api<{ reference_no: string }>('/resident-ids/guest', { method: 'POST', form: fd });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        onGuestDone?.({ reference_no: r.reference_no, birthdate: form.birthdate });
        return;
      }
      if (newProfile) fd.set('privacy_consent', 'true');
      if (track) {
        fd.set('reference', track.reference);
        fd.set('track_birthdate', track.birthdate);
      }
      await api(track ? '/resident-ids/track/resubmit' : existing ? `/resident-ids/${existing.id}/resubmit` : '/resident-ids', { method: 'POST', form: fd });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const input = (k: keyof Form, label: string, opts: { required?: boolean; type?: string; placeholder?: string; hint?: string; inputMode?: 'tel' | 'numeric' | 'text' } = {}) => (
    <div>
      <label htmlFor={`rid-${k}`} className="field-label">
        {label} {!opts.required && <span className="font-normal text-muted">({t('optional', 'opsyonal')})</span>}
      </label>
      <input
        id={`rid-${k}`}
        className="field-input disabled:bg-canvas disabled:text-muted"
        type={opts.type ?? 'text'}
        required={opts.required && canEdit(k)}
        disabled={!canEdit(k)}
        value={form[k]}
        placeholder={opts.placeholder}
        inputMode={opts.inputMode}
        onChange={(e) => set(k, e.target.value)}
      />
      {opts.hint && <p className="mt-1 text-xs text-muted">{opts.hint}</p>}
    </div>
  );

  const section = (n: number, title: string, sub: string | null, children: React.ReactNode, locked = false) => (
    <section className={`card ${locked ? 'opacity-70' : ''}`}>
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-extrabold text-brand">{n}</span>
        <div>
          <h2 className="font-bold">{title}</h2>
          {sub && <p className="text-xs text-muted">{sub}</p>}
        </div>
        {locked && <span className="ml-auto rounded-full bg-canvas px-2 py-0.5 text-[0.68rem] font-semibold text-muted">🔒 {t('No changes needed', 'Walang babaguhin')}</span>}
      </div>
      {children}
    </section>
  );
  const groupLocked = (fields: (keyof Form)[]) => !!editable && !fields.some((f) => editable.has(f));

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-5">
        {!existing && <ScanCard onFill={(f, kind) => { setForm((cur) => ({ ...cur, ...Object.fromEntries(Object.entries(f).filter(([k, v]) => v && k in EMPTY)) })); setFilledFrom(kind); }} />}

        {section(existing ? 1 : 2, t('Your details', 'Iyong detalye'), t('As written on your valid ID.', 'Ayon sa nakasulat sa iyong valid ID.'), (
          <div className="grid gap-4 sm:grid-cols-2">
            {input('last_name', t('Last name', 'Apelyido'), { required: true })}
            {input('first_name', t('First name', 'Pangalan'), { required: true })}
            {input('middle_name', t('Middle name', 'Gitnang pangalan'))}
            <div>
              <label htmlFor="rid-suffix" className="field-label">{t('Suffix', 'Suffix')} <span className="font-normal text-muted">({t('if any', 'kung mayroon')})</span></label>
              <select id="rid-suffix" className="field-input" disabled={!canEdit('suffix')} value={form.suffix} onChange={(e) => set('suffix', e.target.value)}>
                <option value="">{t('None', 'Wala')}</option>
                {['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].map((x) => <option key={x}>{x}</option>)}
              </select>
            </div>
            {input('birthdate', t('Date of birth', 'Petsa ng kapanganakan'), { required: true, type: 'date' })}
            <div>
              <label htmlFor="rid-sex" className="field-label">{t('Sex', 'Kasarian')}</label>
              <select id="rid-sex" className="field-input" disabled={!canEdit('sex')} value={form.sex} onChange={(e) => set('sex', e.target.value)}>
                <option value="">—</option>
                <option value="male">{t('Male', 'Lalaki')}</option>
                <option value="female">{t('Female', 'Babae')}</option>
              </select>
            </div>
            <div>
              <label htmlFor="rid-cs" className="field-label">{t('Civil status', 'Civil status')}</label>
              <select id="rid-cs" className="field-input" disabled={!canEdit('civil_status')} value={form.civil_status} onChange={(e) => set('civil_status', e.target.value)}>
                <option value="">—</option>
                {[['single', 'Single'], ['married', 'Married'], ['widowed', 'Widowed'], ['separated', 'Separated'], ['annulled', 'Annulled'], ['live_in', 'Live-in']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="rid-purok" className="field-label">Purok</label>
              <select id="rid-purok" className="field-input" disabled={!canEdit('purok_id')} value={form.purok_id} onChange={(e) => set('purok_id', e.target.value)}>
                <option value="">—</option>
                {bootstrap?.puroks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">{input('address', t('Address', 'Tirahan'), { required: true, placeholder: t('House no., street, Barangay Libertad, Bulan, Sorsogon', 'Numero ng bahay, kalye, Barangay Libertad, Bulan, Sorsogon') })}</div>
            {input('tel_no', t('Phone number', 'Numero ng telepono'), { inputMode: 'tel', placeholder: '09XX XXX XXXX' })}
          </div>
        ), groupLocked(['last_name', 'first_name', 'middle_name', 'suffix', 'birthdate', 'sex', 'civil_status', 'purok_id', 'address', 'tel_no']))}

        {section(existing ? 2 : 3, t('Back of the ID', 'Likod ng ID'), t('Helpful in emergencies. Leave blank what you do not know.', 'Makakatulong sa emergency. Iwanang blangko ang hindi alam.'), (
          <div className="grid gap-4 sm:grid-cols-2">
            {input('tin', 'TIN', { placeholder: '000-000-000-000', inputMode: 'numeric' })}
            <div>
              <label htmlFor="rid-blood" className="field-label">{t('Blood type', 'Blood type')} <span className="font-normal text-muted">({t('optional', 'opsyonal')})</span></label>
              <select id="rid-blood" className="field-input" disabled={!canEdit('blood_type')} value={form.blood_type} onChange={(e) => set('blood_type', e.target.value)}>
                <option value="">{t('I don\'t know', 'Hindi ko alam')}</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((x) => <option key={x}>{x}</option>)}
              </select>
            </div>
            {input('weight', t('Weight', 'Timbang'), { placeholder: t('e.g. 60 kg', 'hal. 60 kg') })}
            {input('height', t('Height', 'Taas'), { placeholder: t('e.g. 5\'4" or 163 cm', 'hal. 5\'4" o 163 cm') })}
          </div>
        ), groupLocked(['tin', 'blood_type', 'weight', 'height']))}

        {section(existing ? 3 : 4, t('In case of emergency, notify', 'Sa oras ng emergency, tawagan si'), null, (
          <div className="grid gap-4 sm:grid-cols-2">
            {input('emergency_name', t('Full name', 'Buong pangalan'), { required: true })}
            {input('emergency_relationship', t('Relationship', 'Kaugnayan'), { required: true, placeholder: t('e.g. Mother, Spouse', 'hal. Nanay, Asawa') })}
            <div className="sm:col-span-2">{input('emergency_address', t('Address', 'Tirahan'), { required: true })}</div>
            {input('emergency_tel', t('Phone number', 'Numero ng telepono'), { required: true, inputMode: 'tel', placeholder: '09XX XXX XXXX' })}
          </div>
        ), groupLocked(['emergency_name', 'emergency_relationship', 'emergency_address', 'emergency_tel']))}

        {section(existing ? 4 : 5, t('Your ID photo', 'Iyong ID photo'), t('Front-facing, plain white background, no cap or sunglasses, good light.', 'Nakaharap, puting-puti ang background, walang sombrero o shades, maliwanag.'), (
          <div className="space-y-4">
            <PhotoGuide />
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid h-[150px] w-[140px] shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-dashed border-[#c9dad2] bg-white">
                {photo ? <img src={photo.url} alt={t('Your photo', 'Iyong litrato')} className="h-full w-full object-cover" /> : existing?.photo_url ? <img src={existing.photo_url} alt="" className="h-full w-full object-cover opacity-60" /> : <span className="px-2 text-center text-xs text-muted">{t('No photo yet', 'Wala pang litrato')}</span>}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <label className={`btn-primary inline-flex cursor-pointer ${!photoOpen ? 'pointer-events-none opacity-50' : ''}`}>
                  {photo ? t('Change photo', 'Palitan ang litrato') : t('Take or choose a photo', 'Kumuha o pumili ng litrato')}
                  <input type="file" accept="image/*" capture="user" className="sr-only" disabled={!photoOpen} onChange={(e) => choosePhoto(e.target.files?.[0])} />
                </label>
                {photoError && <p className="text-sm text-danger">{photoError}</p>}
                {photo?.problems.map((m) => <p key={m} className="text-sm font-semibold text-danger">✕ {m}</p>)}
                {photo?.warnings.map((m) => <p key={m} className="text-sm text-warn">! {m}</p>)}
                {photo?.ok && photo.warnings.length === 0 && <p className="text-sm font-semibold text-ok">✓ {t('White background and clear photo. Looks good.', 'Puti ang background at malinaw. Ayos.')}</p>}
              </div>
            </div>
            {photoOpen && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={facing} onChange={(e) => setFacing(e.target.checked)} />
                <span>{t('My photo is recent, I face the camera, and I have no cap, sunglasses or filter.', 'Bago ang litrato, nakaharap ako sa camera, at walang sombrero, shades o filter.')}</span>
              </label>
            )}
          </div>
        ), !photoOpen)}

        {section(existing ? 5 : 6, t('Your signature', 'Iyong pirma'), existing ? null : t('Optional. If you skip it, you sign the card at the hall.', 'Opsyonal. Kung lalaktawan, pipirma ka sa hall.'), (
          <SignaturePad disabled={!sigOpen} onChange={(b, url) => setSig(b && url ? { blob: b, url } : null)} />
        ), !sigOpen)}

        {(guest || newProfile) && section(7, guest ? t('Contact and consent', 'Contact at pahintulot') : t('Consent', 'Pahintulot'), guest ? t('No password needed. You get it at the hall with your card.', 'Hindi kailangan ng password. Makukuha mo ito sa hall kasama ng card.') : t('You keep signing in with this account.', 'Patuloy kang magsa-sign in gamit ang account na ito.'), (
          <div className="grid gap-4">
            {guest && <div>
              <label htmlFor="rid-email" className="field-label">Email <span className="font-normal text-muted">({t('optional, for updates and password reset', 'opsyonal, para sa balita at pag-reset ng password')})</span></label>
              <input id="rid-email" type="email" autoComplete="email" className="field-input" value={account.email} onChange={(e) => setAccount((a) => ({ ...a, email: e.target.value }))} />
            </div>}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={account.consent} onChange={(e) => setAccount((a) => ({ ...a, consent: e.target.checked }))} />
              <span>{t('I agree that the barangay keeps these details in its residents list and uses them for my ID, my resident account and barangay services (Data Privacy Act, RA 10173).', 'Pumapayag ako na itago ng barangay ang mga detalyeng ito sa listahan ng mga residente at gamitin para sa aking ID, account at serbisyo ng barangay (Data Privacy Act, RA 10173).')} <Link to="/privacy" className="underline">{t('Privacy notice', 'Privacy notice')}</Link></span>
            </label>
          </div>
        ))}

        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary min-w-48" disabled={busy}>{busy ? t('Sending…', 'Ipinapadala…') : existing ? t('Send the changes', 'Ipadala ang pagbabago') : t('Submit application', 'Ipasa ang application')}</button>
          <p className="text-xs text-muted">{t('Your details are used only for your barangay ID (RA 10173).', 'Gagamitin lang ang iyong detalye para sa barangay ID (RA 10173).')}</p>
        </div>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="card">
          <p className="eyebrow mb-1">{t('Live preview', 'Silip')}</p>
          <p className="mb-3 text-xs text-muted">{t('This is how your ID will look. The ID number is added when approved.', 'Ganito ang itsura ng iyong ID. Idadagdag ang numero kapag naaprubahan.')}</p>
          <CardPreview data={preview} settings={settings} images={{ photo: photo?.url ?? existing?.photo_url ?? null, signature: sig?.url ?? existing?.signature_url ?? null }} sample />
        </div>
      </aside>
    </form>
  );
}

/** IDs people commonly have. Any of them works; only the National ID and Voter's ID are tracked separately for the reviewer. */
const ID_TYPES: { key: string; en: string; kind: IdKind; qr: boolean }[] = [
  { key: 'national_id', en: 'National ID (PhilSys) or ePhilID', kind: 'national_id', qr: true },
  { key: 'voters_id', en: "Voter's ID or Voter's Certificate", kind: 'voters_id', qr: false },
  { key: 'drivers_license', en: "Driver's License", kind: 'other_id', qr: true },
  { key: 'umid', en: 'UMID / SSS ID', kind: 'other_id', qr: false },
  { key: 'philhealth', en: 'PhilHealth ID', kind: 'other_id', qr: false },
  { key: 'postal', en: 'Postal ID', kind: 'other_id', qr: true },
  { key: 'passport', en: 'Passport', kind: 'other_id', qr: false },
  { key: 'prc', en: 'PRC ID', kind: 'other_id', qr: false },
  { key: 'tin', en: 'TIN ID', kind: 'other_id', qr: false },
  { key: 'senior', en: 'Senior Citizen ID', kind: 'other_id', qr: false },
  { key: 'pwd', en: 'PWD ID', kind: 'other_id', qr: false },
  { key: 'pagibig', en: 'Pag-IBIG ID', kind: 'other_id', qr: false },
  { key: 'school', en: 'School or company ID', kind: 'other_id', qr: false },
  { key: 'other', en: 'Other government ID', kind: 'other_id', qr: false },
];

type CameraMode = 'qr' | 'front' | 'back';

/**
 * Full-screen camera, like a payment app's scanner. In QR mode it reads
 * codes live; in ID mode the person lines the card up in the frame and taps
 * the shutter, and only the card area is kept. Frames stay on the device.
 */
function ScannerCamera({ mode, onQr, onPhoto, onClose }: { mode: CameraMode; onQr?: (text: string) => void; onPhoto?: (file: File) => void; onClose: () => void }) {
  const { t } = useLang();
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // null: the camera has no light
  const qr = mode === 'qr';
  const found = useRef(onQr);
  found.current = onQr;

  // Lock the page behind the camera.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    const canvas = document.createElement('canvas');
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-camera');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (stopped) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setReady(true);
        const tr = stream.getVideoTracks()[0] ?? null;
        track.current = tr;
        const caps = (tr?.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (caps.torch) setTorch(false);
        if (!qr) return;
        const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
        const { default: jsQR } = await freshImport(() => import('jsqr'));
        const tick = async () => {
          if (stopped) return;
          try {
            if (v.videoWidth) {
              let text: string | null = null;
              if (detector) text = (await detector.detect(v))[0]?.rawValue ?? null;
              if (!text) {
                const scale = Math.min(1, 960 / v.videoWidth);
                canvas.width = Math.round(v.videoWidth * scale);
                canvas.height = Math.round(v.videoHeight * scale);
                const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                text = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
              }
              if (text) {
                stopped = true;
                navigator.vibrate?.(60);
                found.current?.(text);
                return;
              }
            }
          } catch {
            /* keep trying */
          }
          timer = window.setTimeout(tick, 200);
        };
        void tick();
      } catch (e) {
        const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
        setError(denied
          ? t('Camera permission was blocked. Allow the camera for this site in your browser settings, or close this and upload a picture instead.', 'Naka-block ang camera. Payagan ang camera sa browser settings, o isara ito at mag-upload na lang ng litrato.')
          : t('No camera found. Close this and upload a picture instead.', 'Walang camera. Isara ito at mag-upload na lang ng litrato.'));
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [qr, t]);

  const toggleTorch = async () => {
    const tr = track.current;
    if (!tr || torch === null) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  /** Keeps only what is inside the frame (plus a small margin), at full camera resolution. */
  const shoot = () => {
    const v = video.current;
    const f = frame.current;
    if (!v || !f || !v.videoWidth) return;
    const vr = v.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    const scale = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight); // object-cover
    const offX = (vr.width - v.videoWidth * scale) / 2;
    const offY = (vr.height - v.videoHeight * scale) / 2;
    const pad = 0.05;
    let sx = (fr.left - vr.left - offX) / scale;
    let sy = (fr.top - vr.top - offY) / scale;
    let sw = fr.width / scale;
    let sh = fr.height / scale;
    sx -= sw * pad; sy -= sh * pad; sw *= 1 + 2 * pad; sh *= 1 + 2 * pad;
    sx = Math.max(0, sx); sy = Math.max(0, sy);
    sw = Math.min(v.videoWidth - sx, sw); sh = Math.min(v.videoHeight - sy, sh);
    const c = document.createElement('canvas');
    c.width = Math.round(sw);
    c.height = Math.round(sh);
    c.getContext('2d')!.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    navigator.vibrate?.(40);
    c.toBlob((b) => b && onPhoto?.(new File([b], `id-${mode}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.92);
  };

  const title = qr ? t('Scan the QR code', 'I-scan ang QR code') : mode === 'front' ? t('Front of your ID', 'Harap ng iyong ID') : t('Back of your ID', 'Likod ng iyong ID');
  const hint = qr
    ? t('Fit the QR code inside the square. It reads by itself.', 'Ilagay ang QR code sa loob ng kahon. Kusa itong babasahin.')
    : t('Fit the whole card inside the frame, then tap the button.', 'Ipasok ang buong card sa frame, saka i-tap ang button.');

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={title}>
      <div className="relative z-10 flex items-center gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label={t('Close', 'Isara')} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-xl">✕</button>
        <p className="flex-1 text-center text-base font-bold">{title}</p>
        {torch !== null ? (
          <button type="button" onClick={toggleTorch} aria-pressed={torch} aria-label={t('Flashlight', 'Flashlight')} className={`grid h-10 w-10 place-items-center rounded-full ${torch ? 'bg-[#f6c453] text-black' : 'bg-white/15'}`}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2h6v4l-2 3v13h-2V9L9 6z" /></svg>
          </button>
        ) : <span className="h-10 w-10" />}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {error ? (
          <div className="grid h-full place-items-center p-6">
            <p className="max-w-sm rounded-2xl bg-white p-5 text-center text-sm text-danger">{error}</p>
          </div>
        ) : (
          <>
            <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
              <div
                ref={frame}
                className={`relative shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] ${qr ? 'aspect-square w-[72vw] max-w-[320px] rounded-3xl' : 'aspect-[1.586] w-[88vw] max-w-[560px] rounded-2xl'}`}
              >
                {/* corner brackets */}
                {['left-0 top-0 border-l-4 border-t-4 rounded-tl-3xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-3xl', 'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-3xl', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-3xl'].map((c) => (
                  <span key={c} className={`absolute h-10 w-10 border-[#f6c453] ${c}`} />
                ))}
                {qr && ready && <span className="scan-line absolute inset-x-4 h-0.5 rounded-full bg-[#f6c453] shadow-[0_0_12px_#f6c453]" />}
                {!qr && (
                  <span className="absolute inset-0 grid place-items-center text-center text-xs font-semibold text-white/70">
                    {mode === 'front' ? t('Photo side', 'Bahagi na may litrato') : t('Back side', 'Likod')}
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="relative z-10 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-center">
        <p className="mx-auto max-w-sm text-sm text-white/90" aria-live="polite">{hint}</p>
        {!qr && !error && (
          <button type="button" onClick={shoot} disabled={!ready} aria-label={t('Take the picture', 'Kunan ang litrato')} className="mx-auto mt-4 grid h-[72px] w-[72px] place-items-center rounded-full border-4 border-white disabled:opacity-40">
            <span className="h-14 w-14 rounded-full bg-white" />
          </button>
        )}
        {qr && <p className="mt-2 text-xs text-white/60">{t('Tip: tap the light if the room is dark.', 'Tip: i-tap ang ilaw kung madilim.')}</p>}
      </div>
    </div>
  );
}

/** Small drawings that show what each option expects. */
function SampleArt({ kind }: { kind: 'qr' | 'camera' | 'upload' }) {
  const card = (x: number, y: number, back = false) => (
    <g>
      <rect x={x} y={y} width="96" height="61" rx="6" fill="#fff" stroke="#c9dad2" strokeWidth="1.5" />
      <rect x={x} y={y} width="96" height="12" rx="6" fill="#185f3e" />
      {back ? (
        <>
          <rect x={x + 8} y={y + 20} width="44" height="4" rx="2" fill="#dfeae5" />
          <rect x={x + 8} y={y + 29} width="36" height="4" rx="2" fill="#dfeae5" />
          <rect x={x + 8} y={y + 38} width="40" height="4" rx="2" fill="#dfeae5" />
          <g transform={`translate(${x + 60} ${y + 18})`}>
            <rect width="30" height="30" rx="2" fill="#fff" stroke="#143d2a" strokeWidth="1.2" />
            {[[3, 3], [19, 3], [3, 19]].map(([a, b]) => <rect key={`${a}${b}`} x={a} y={b} width="8" height="8" fill="#143d2a" />)}
            {[[14, 4], [15, 10], [21, 15], [14, 16], [18, 21], [24, 24], [13, 23], [25, 18]].map(([a, b]) => <rect key={`${a}-${b}`} x={a} y={b} width="3" height="3" fill="#143d2a" />)}
          </g>
        </>
      ) : (
        <>
          <rect x={x + 7} y={y + 18} width="22" height="28" rx="2" fill="#e8f1ed" />
          <circle cx={x + 18} cy={y + 28} r="5" fill="#9ebeaf" />
          <path d={`M${x + 10} ${y + 44}a8 7 0 0 1 16 0`} fill="#9ebeaf" />
          <rect x={x + 36} y={y + 20} width="50" height="5" rx="2.5" fill="#143d2a" />
          <rect x={x + 36} y={y + 30} width="40" height="4" rx="2" fill="#dfeae5" />
          <rect x={x + 36} y={y + 38} width="46" height="4" rx="2" fill="#dfeae5" />
          <rect x={x + 36} y={y + 46} width="30" height="4" rx="2" fill="#dfeae5" />
        </>
      )}
    </g>
  );
  const corners = (x: number, y: number, w: number, h: number) => (
    <path d={`M${x} ${y + 10}v-10h10M${x + w - 10} ${y}h10v10M${x} ${y + h - 10}v10h10M${x + w - 10} ${y + h}h10v-10`} fill="none" stroke="#b99a64" strokeWidth="3" strokeLinecap="round" />
  );
  return (
    <svg viewBox="0 0 220 90" className="h-auto w-full max-w-[260px]" role="img" aria-label="Sample">
      {kind === 'qr' && (
        <>
          {card(20, 14, true)}
          {corners(74, 26, 42, 42)}
          <text x="140" y="38" fontSize="9" fill="#32604b" fontWeight="700">QR code</text>
          <text x="140" y="50" fontSize="8" fill="#6a8b7c">usually on</text>
          <text x="140" y="60" fontSize="8" fill="#6a8b7c">the back</text>
        </>
      )}
      {kind === 'camera' && (
        <>
          {card(14, 16)}
          {corners(8, 10, 108, 73)}
          {card(124, 16, true)}
          <text x="62" y="9" fontSize="8" textAnchor="middle" fill="#6a8b7c">1 · front</text>
          <text x="172" y="9" fontSize="8" textAnchor="middle" fill="#6a8b7c">2 · back</text>
        </>
      )}
      {kind === 'upload' && (
        <>
          <rect x="18" y="8" width="88" height="76" rx="8" fill="#f1f5f3" stroke="#c9dad2" />
          {card(22, 16)}
          <path d="M150 62V30m0 0-12 12m12-12 12 12" stroke="#185f3e" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="128" y="68" width="44" height="6" rx="3" fill="#185f3e" />
        </>
      )}
    </svg>
  );
}

function Guide({ tips }: { tips: string[] }) {
  return (
    <ul className="space-y-1.5 text-xs text-ink">
      {tips.map((tip) => (
        <li key={tip} className="flex gap-2">
          <span aria-hidden className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-ok-soft text-[0.6rem] font-bold text-ok">✓</span>
          <span>{tip}</span>
        </li>
      ))}
    </ul>
  );
}

function ScanCard({ onFill }: { onFill: (f: ScannedFields, kind: IdKind) => void }) {
  const { t } = useLang();
  const [type, setType] = useState('national_id');
  const [method, setMethod] = useState<'qr' | 'camera' | 'upload'>('qr');
  const [camera, setCamera] = useState<CameraMode | null>(null);
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [step, setStep] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ found: [string, string][]; skipped: string[]; via: 'qr' | 'text' } | null>(null);
  const [error, setError] = useState('');
  const idType = ID_TYPES.find((x) => x.key === type) ?? ID_TYPES[0]!;

  const LABELS: Record<keyof ScannedFields, string> = {
    last_name: t('Last name', 'Apelyido'), first_name: t('First name', 'Pangalan'), middle_name: t('Middle name', 'Gitnang pangalan'), suffix: 'Suffix',
    birthdate: t('Date of birth', 'Kapanganakan'), sex: t('Sex', 'Kasarian'), civil_status: 'Civil status', address: t('Address', 'Tirahan'),
    blood_type: t('Blood type', 'Blood type'), weight: t('Weight', 'Timbang'), height: t('Height', 'Taas'), tin: 'TIN',
  };

  const reset = () => { setError(''); setResult(null); };

  const apply = (res: ScanOutcome) => {
    if (res.linkOnly) {
      setError(t('This QR code only has a web link, not your details. Use "Scan the ID" or "Upload pictures" instead.', 'Link lang ang laman ng QR code, wala ang iyong detalye. Gamitin ang "I-scan ang ID" o "Mag-upload".'));
      return;
    }
    const keys = (Object.keys(res.fields) as (keyof ScannedFields)[]).filter((k) => res.fields[k]);
    if (!keys.length) {
      setError(res.usedQr
        ? t('The QR code was read, but it has no details we can use. Use "Scan the ID" instead, or type them in.', 'Nabasa ang QR code pero walang magagamit na detalye. Gamitin ang "I-scan ang ID", o i-type.')
        : t('We could not read the details. Try again in brighter light with the card filling the frame, or type them in.', 'Hindi mabasa ang detalye. Subukan muli sa mas maliwanag na lugar at punuin ng card ang frame, o i-type na lang.'));
      return;
    }
    onFill(res.fields, idType.kind);
    setResult({ found: keys.map((k) => [LABELS[k], String(res.fields[k])]), skipped: res.skipped, via: res.usedQr ? 'qr' : 'text' });
  };

  const onQrText = useCallback((text: string) => {
    setCamera(null);
    reset();
    apply(readQrText(text));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, t]);

  const qrFromPicture = async (file: File | undefined) => {
    if (!file) return;
    reset();
    setBusy(true);
    setStep(t('Looking for a QR code…', 'Hinahanap ang QR code…'));
    try {
      const text = await readQr(file);
      if (!text) setError(t('No QR code found in that picture. Take it closer and straight, or use the scanner.', 'Walang nakitang QR code. Kunan nang mas malapit at tuwid, o gamitin ang scanner.'));
      else apply(readQrText(text));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setStep('');
    }
  };

  const readText = async (files: File[]) => {
    reset();
    if (!files.length) return setError(t('Add a picture of the front of your ID first.', 'Maglagay muna ng litrato ng harap ng iyong ID.'));
    setBusy(true);
    try {
      apply(await scanId(files, (msg, pct) => setStep(pct !== undefined ? `${t(msg, msg)} ${pct}%` : t(msg, msg))));
    } catch (e) {
      setError(t('The reader could not start. Check your internet and try again, or type your details.', 'Hindi nagsimula ang reader. Tingnan ang internet at subukan muli, o i-type ang detalye.') + ` (${errorMessage(e)})`);
    } finally {
      setBusy(false);
      setStep('');
    }
  };

  const onPhoto = (file: File) => {
    if (camera === 'front') {
      setFront(file);
      setCamera(null);
    } else if (camera === 'back') {
      setBack(file);
      setCamera(null);
    }
  };

  /** A captured or chosen picture, with a button to replace it. */
  const slot = (label: string, file: File | null, take: () => void, choose?: (f: File | null) => void, optional = false) => (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-white p-2.5">
      <span className="grid aspect-[1.586] w-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed border-[#c3d6cd] bg-canvas text-[0.65rem] font-bold text-muted">
        {file ? <img src={URL.createObjectURL(file)} alt="" className="h-full w-full object-cover" /> : label.split(' ')[0]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{label}{optional && <span className="font-normal text-muted"> ({t('optional', 'opsyonal')})</span>}</span>
        <span className="block text-xs text-muted">{file ? t('Ready', 'Handa na') : t('Not added yet', 'Wala pa')}</span>
      </span>
      {choose ? (
        <label className="btn-secondary min-h-9 shrink-0 cursor-pointer px-3 text-xs">
          {file ? t('Change', 'Palitan') : t('Choose', 'Pumili')}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
      ) : (
        <button type="button" className={`${file ? 'btn-secondary' : 'btn-primary'} min-h-9 shrink-0 px-3 text-xs`} onClick={take}>{file ? t('Retake', 'Ulitin') : t('Scan', 'I-scan')}</button>
      )}
    </div>
  );

  const methods = [
    { key: 'qr' as const, title: t('Scan QR code', 'I-scan ang QR'), sub: idType.qr ? t('Fastest for your ID', 'Pinakamabilis sa ID mo') : t('If your ID has one', 'Kung mayroon ang ID'), icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2M14 18h2v2M18 18h2v2' },
    { key: 'camera' as const, title: t('Scan the ID', 'I-scan ang ID'), sub: t('Front and back, with the camera', 'Harap at likod, gamit ang camera'), icon: 'M3 8h3l2-3h8l2 3h3v11H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
    { key: 'upload' as const, title: t('Upload pictures', 'Mag-upload'), sub: t('From your gallery', 'Mula sa gallery'), icon: 'M12 16V4m0 0-5 5m5-5 5 5M4 16v4h16v-4' },
  ];

  return (
    <section className="card border-l-4 border-l-[#b99a64]">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-extrabold text-brand">1</span>
        <div>
          <h2 className="font-bold">{t('Fill it in faster with any valid ID', 'Punan nang mabilis gamit ang kahit anong valid ID')}</h2>
          <p className="text-xs text-muted">{t('Your ID is read on this phone and never uploaded. Only the details the Resident ID needs are copied. You can also skip this and type.', 'Binabasa ang ID sa phone na ito at hindi ina-upload. Ang kailangan lang ng Resident ID ang kokopyahin. Puwede ring laktawan ito at mag-type.')}</p>
        </div>
      </div>

      <div className="mb-4 max-w-sm">
        <label htmlFor="scan-type" className="field-label">{t('Which ID will you use?', 'Anong ID ang gagamitin mo?')}</label>
        <select id="scan-type" className="field-input" value={type} onChange={(e) => { setType(e.target.value); reset(); }}>
          {ID_TYPES.map((x) => <option key={x.key} value={x.key}>{x.en}</option>)}
        </select>
      </div>

      <div role="radiogroup" aria-label={t('How to read your ID', 'Paano babasahin ang ID')} className="grid grid-cols-3 gap-2">
        {methods.map((m) => {
          const on = method === m.key;
          return (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => { setMethod(m.key); reset(); }}
              className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-2.5 text-center transition sm:flex-row sm:text-left ${on ? 'border-brand bg-brand-soft' : 'border-line bg-white hover:border-[#c3d6cd]'}`}
            >
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-brand text-white' : 'bg-canvas text-brand'}`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={m.icon} /></svg>
              </span>
              <span className="min-w-0">
                <span className="block text-[0.78rem] font-bold leading-tight sm:text-sm">{m.title}</span>
                <span className="hidden text-xs text-muted sm:block">{m.sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 rounded-xl bg-canvas p-4">
        {method === 'qr' && (
          <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
            <div className="space-y-3">
              <p className="text-sm font-bold">
                {t('Scan the QR code on your ID', 'I-scan ang QR code ng iyong ID')}
                {idType.qr && <span className="ml-2 rounded-full bg-ok-soft px-2 py-0.5 text-[0.68rem] font-bold text-ok">{t('fastest', 'pinakamabilis')}</span>}
              </p>
              {!idType.qr && <p className="text-xs text-warn">{t('Not every ID has a QR code with your details. If yours has none, use "Scan the ID".', 'Hindi lahat ng ID ay may QR code na may detalye. Kung wala, gamitin ang "I-scan ang ID".')}</p>}
              <Guide tips={[
                t('Find the QR code. It is usually on the back of the card.', 'Hanapin ang QR code. Karaniwang nasa likod ng card.'),
                t('Hold the phone 15 to 20 cm away, straight above the code.', 'Hawakan ang phone 15 hanggang 20 cm ang layo, tuwid sa code.'),
                t('Use good light with no glare. It reads by itself.', 'Gumamit ng maliwanag na ilaw na walang silaw. Kusa itong babasahin.'),
              ]} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => { reset(); setCamera('qr'); }}>{t('Open QR scanner', 'Buksan ang QR scanner')}</button>
                <label className={`btn-secondary cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                  {t('Upload a QR picture', 'Mag-upload ng QR')}
                  <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void qrFromPicture(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
            </div>
            <div className="order-first justify-self-center md:order-none"><SampleArt kind="qr" /></div>
          </div>
        )}

        {method === 'camera' && (
          <div className="grid gap-4 md:grid-cols-[1fr_auto]">
            <div className="space-y-3">
              <p className="text-sm font-bold">{t('Scan the front, then the back', 'I-scan ang harap, saka ang likod')}</p>
              <Guide tips={[
                t('Lay the card flat on a dark table.', 'Ilapag nang patag ang card sa madilim na mesa.'),
                t('Fit the whole card inside the frame, then tap the round button.', 'Ipasok ang buong card sa frame, saka i-tap ang bilog na button.'),
                t('No glare, no fingers over the text. The back is optional.', 'Walang silaw at walang daliri sa sulat. Opsyonal ang likod.'),
              ]} />
              <div className="grid gap-2">
                {slot(t('Front of ID', 'Harap ng ID'), front, () => { reset(); setCamera('front'); })}
                {slot(t('Back of ID', 'Likod ng ID'), back, () => { reset(); setCamera('back'); }, undefined, true)}
              </div>
              <button type="button" className="btn-primary w-full sm:w-auto" disabled={busy || !front} onClick={() => readText([front, back].filter((f): f is File => !!f))}>
                {busy ? t('Reading…', 'Binabasa…') : t('Read my ID and fill the form', 'Basahin ang ID at punan ang form')}
              </button>
            </div>
            <div className="order-first justify-self-center md:order-none md:pt-6"><SampleArt kind="camera" /></div>
          </div>
        )}

        {method === 'upload' && (
          <div className="grid gap-4 md:grid-cols-[1fr_auto]">
            <div className="space-y-3">
              <p className="text-sm font-bold">{t('Upload pictures of your ID', 'Mag-upload ng litrato ng iyong ID')}</p>
              <Guide tips={[
                t('Choose clear, straight pictures where the text is sharp.', 'Pumili ng malinaw at tuwid na litrato na matalas ang sulat.'),
                t('The card should fill most of the picture. Crop it if needed.', 'Dapat halos punuin ng card ang litrato. I-crop kung kailangan.'),
                t('Screenshots of an ePhilID also work. The back is optional.', 'Puwede rin ang screenshot ng ePhilID. Opsyonal ang likod.'),
              ]} />
              <div className="grid gap-2">
                {slot(t('Front of ID', 'Harap ng ID'), front, () => undefined, setFront)}
                {slot(t('Back of ID', 'Likod ng ID'), back, () => undefined, setBack, true)}
              </div>
              <button type="button" className="btn-primary w-full sm:w-auto" disabled={busy || !front} onClick={() => readText([front, back].filter((f): f is File => !!f))}>
                {busy ? t('Reading…', 'Binabasa…') : t('Read my ID and fill the form', 'Basahin ang ID at punan ang form')}
              </button>
            </div>
            <div className="order-first justify-self-center md:order-none md:pt-6"><SampleArt kind="upload" /></div>
          </div>
        )}
      </div>

      {camera && (
        <ScannerCamera
          mode={camera}
          onQr={onQrText}
          onPhoto={onPhoto}
          onClose={() => setCamera(null)}
        />
      )}

      {step && <p className="mt-3 text-xs text-muted" aria-live="polite">{step}</p>}
      {result && (
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <Alert tone="ok" title={result.via === 'qr' ? t('Filled in from the QR code', 'Napunan mula sa QR code') : t('Filled in from your ID', 'Napunan mula sa iyong ID')}>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
              {result.found.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className="font-semibold">{v}</dd></Fragment>)}
            </dl>
            <p className="mt-2 text-xs">{result.via === 'qr' ? t('Please check them below.', 'Pakisuri sa ibaba.') : t('Please check each one below. The reader can mistake letters.', 'Pakisuri ang bawat isa sa ibaba. Puwedeng magkamali ang reader sa mga letra.')}</p>
          </Alert>
          {result.skipped.length > 0 && (
            <div className="rounded-xl border border-line p-3 text-xs text-muted md:max-w-64">
              <p className="mb-1 font-bold text-ink">{t('Not copied (not needed for the Resident ID)', 'Hindi kinopya (hindi kailangan sa Resident ID)')}</p>
              <p>{result.skipped.join(', ')}</p>
            </div>
          )}
        </div>
      )}
      {error && <div className="mt-3"><Alert tone="warn">{error}</Alert></div>}
    </section>
  );
}
