import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { ageOn } from '../lib/age';
import { fitPhoto } from '../lib/image';
import { supabase } from '../lib/supabase';
import { Alert, PageHeader, Spinner } from '../components/ui';
import { SeniorBadge } from '../components/AgeTitle';
import { useLang } from '../lib/i18n';

const ID_TYPES = [
  'PhilSys National ID (ePhilID)',
  "Driver's license",
  'Passport',
  'UMID',
  'SSS ID',
  'GSIS ID',
  'PRC ID',
  'Postal ID',
  "Voter's ID or certification",
  'PhilHealth ID',
  'TIN ID',
  'Pag-IBIG ID',
  'Senior Citizen ID',
  'PWD ID',
  'Solo Parent ID',
  '4Ps / DSWD ID',
  'OFW / OWWA ID',
  'NBI clearance',
  'Police clearance',
  'Barangay ID',
  'School ID',
  'Proof of residency (utility bill, lease, barangay certificate)',
  'Other valid ID',
];

export function OnboardingPage() {
  const { me, bootstrap, refresh } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const existing = me?.profile;
  // Sent back to fix only some parts: show just those; everything else is kept.
  const rawFix = existing?.status === 'rejected' ? ((existing as { fix_fields?: string[] | null }).fix_fields ?? []) : [];
  const declined = rawFix.includes('declined');
  const fix = rawFix.filter((k) => k !== 'declined');
  const only = fix.length > 0;
  const show = (k: string) => !only || fix.includes(k);

  const ex = existing as (typeof existing & { last_name?: string | null; first_name?: string | null; middle_name?: string | null; suffix?: string | null; civil_status?: string | null; place_of_birth?: string | null; resident_since?: number | null }) | null | undefined;
  const [lastName, setLastName] = useState(ex?.last_name ?? '');
  const [firstName, setFirstName] = useState(ex?.first_name ?? '');
  const [middleName, setMiddleName] = useState(ex?.middle_name ?? '');
  const [suffix, setSuffix] = useState(ex?.suffix ?? '');
  const [civilStatus, setCivilStatus] = useState(ex?.civil_status ?? '');
  const [placeOfBirth, setPlaceOfBirth] = useState(ex?.place_of_birth ?? '');
  const [residentSince, setResidentSince] = useState(ex?.resident_since ? String(ex.resident_since) : '');
  const [birthdate, setBirthdate] = useState(existing?.birthdate ?? '');
  const [sex, setSex] = useState<string>(existing?.sex ?? '');
  const [purokId, setPurokId] = useState(existing?.purok_id ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [idType, setIdType] = useState(me?.verification?.id_type ?? '');
  const [idFile, setIdFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [guardianName, setGuardianName] = useState(existing?.guardian_name ?? '');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Signed in with Google: start the name fields from the Google profile.
  useEffect(() => {
    if (ex?.first_name || ex?.last_name) return;
    void supabase.auth.getUser().then(({ data }) => {
      const m = data.user?.user_metadata as { given_name?: string; family_name?: string } | undefined;
      if (m?.given_name) setFirstName((v) => v || m.given_name!);
      if (m?.family_name) setLastName((v) => v || m.family_name!);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!idFile) return setPreview(null);
    const url = URL.createObjectURL(idFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [idFile]);

  if (!me || !bootstrap) return <Spinner />;
  if (existing && existing.status !== 'rejected') return <Navigate to="/" replace />;

  const { min_signup_age: minAge, minor_signup_age: minorAge } = bootstrap.settings;
  const age = birthdate ? ageOn(birthdate) : null;
  const lowest = minorAge ?? minAge;
  const tooYoung = age !== null && age < lowest;
  const isMinor = age !== null && !tooYoung && age < minAge;
  const today = new Date().toISOString().slice(0, 10);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!idFile && show('id_photo')) return setError('Please add a photo of your valid ID or proof of residency.');
    if (tooYoung) return setError(`You must be at least ${lowest} years old to sign up.`);
    setBusy(true);
    try {
      const photo = idFile ? await fitPhoto(idFile) : null;
      const form = new FormData();
      form.set('last_name', lastName);
      form.set('first_name', firstName);
      form.set('middle_name', middleName);
      form.set('suffix', suffix);
      form.set('civil_status', civilStatus);
      form.set('place_of_birth', placeOfBirth);
      form.set('resident_since', residentSince);
      form.set('birthdate', birthdate);
      form.set('sex', sex);
      form.set('purok_id', purokId);
      form.set('address', address);
      form.set('phone', phone);
      form.set('id_type', idType);
      // Already agreed the first time; fix-only mode does not ask again.
      form.set('privacy_consent', String(only || privacy));
      form.set('rules_consent', String(only || rules));
      if (isMinor) {
        form.set('guardian_name', guardianName);
        form.set('guardian_consent', String(guardianConsent));
      }
      if (photo) form.set('id_photo', photo, 'id.jpg');
      await api('/me/onboarding', { method: 'POST', form });
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={existing ? 'Update your details' : 'Complete your profile'}
        subtitle="A Barangay Admin checks these details against barangay records before your account is verified."
      />

      {existing?.status === 'rejected' && (
        <div className="mb-5">
          <Alert tone="danger" title={t('Your last submission was not approved', 'Hindi naaprubahan ang huli mong ipinadala')}>
            {existing.status_reason ?? 'Please check your details and upload a clearer ID photo.'}
            {declined && <p className="mt-2 font-semibold">{t('Please visit the barangay hall with a valid ID so we can check your details in person.', 'Pumunta po sa barangay hall na may dalang valid ID para personal naming masuri ang iyong detalye.')}</p>}
            {only && <p className="mt-2 font-semibold">{t('Fix only what is shown below. Everything else you sent stays.', 'Ayusin lang ang nasa ibaba. Mananatili ang iba mong ipinadala.')}</p>}
          </Alert>
        </div>
      )}

      <form onSubmit={submit} className="card space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}

        <fieldset className="space-y-4">
          <legend className="mb-2 text-lg font-semibold">{only ? 'Fix these details' : 'Your details'}</legend>
          {show('name') && <><p className="text-sm text-muted">Write your name exactly as it appears on your ID.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="last_name" className="field-label">Last name</label>
              <input id="last_name" required autoComplete="family-name" className="field-input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="first_name" className="field-label">First name</label>
              <input id="first_name" required autoComplete="given-name" className="field-input" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="middle_name" className="field-label">Middle name <span className="font-normal text-muted">(if any)</span></label>
              <input id="middle_name" autoComplete="additional-name" className="field-input" value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="suffix" className="field-label">Suffix <span className="font-normal text-muted">(if any)</span></label>
              <select id="suffix" className="field-input" value={suffix} onChange={(e) => setSuffix(e.target.value)}>
                <option value="">None</option>
                {['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
          </div></>}
          <div className="grid gap-4 sm:grid-cols-2">
            {show('birthdate') && <div>
              <label htmlFor="birthdate" className="field-label">Birthdate</label>
              <input id="birthdate" type="date" required max={today} className="field-input" value={birthdate} onChange={(e) => setBirthdate(e.target.value)} />
              {age !== null && age >= 0 && (
                <p className="mt-1 text-sm" aria-live="polite">
                  Age: <strong>{age}</strong>
                  <SeniorBadge age={age} />
                </p>
              )}
            </div>}
            {show('sex') && <div>
              <label htmlFor="sex" className="field-label">Sex</label>
              <select id="sex" required className="field-input" value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="">Choose…</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>}
          </div>
          {show('other') && <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="civil_status" className="field-label">Civil status</label>
              <select id="civil_status" required className="field-input" value={civilStatus} onChange={(e) => setCivilStatus(e.target.value)}>
                <option value="">Choose…</option>
                <option value="single">Single</option>
                <option value="married">Married</option>
                <option value="live_in">Live-in</option>
                <option value="widowed">Widowed</option>
                <option value="separated">Separated</option>
                <option value="annulled">Annulled</option>
              </select>
            </div>
            <div>
              <label htmlFor="place_of_birth" className="field-label">Place of birth <span className="font-normal text-muted">(optional)</span></label>
              <input id="place_of_birth" className="field-input" placeholder="Town or city, province" value={placeOfBirth} onChange={(e) => setPlaceOfBirth(e.target.value)} />
            </div>
          </div>}
          {tooYoung && <Alert tone="warn">Residents must be at least {lowest} years old to sign up.</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            {show('address') && <div>
              <label htmlFor="purok" className="field-label">Purok</label>
              <select id="purok" required className="field-input" value={purokId} onChange={(e) => setPurokId(e.target.value)}>
                <option value="">Choose…</option>
                {bootstrap.puroks.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>}
            {show('phone') && <div>
              <label htmlFor="phone" className="field-label">Phone number (optional)</label>
              <input id="phone" type="tel" autoComplete="tel" inputMode="tel" className="field-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>}
          </div>
          {show('address') && <div>
            <label htmlFor="address" className="field-label">Home address (house no., street, landmark)</label>
            <input id="address" required autoComplete="street-address" className="field-input" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>}
          {show('other') && <div className="sm:w-1/2">
            <label htmlFor="resident_since" className="field-label">Living in the barangay since (year)</label>
            <input id="resident_since" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} placeholder="e.g. 2015" className="field-input" value={residentSince} onChange={(e) => setResidentSince(e.target.value)} />
            <p className="mt-1 text-xs text-muted">Used on certificates of residency.</p>
          </div>}
        </fieldset>

        {isMinor && (
          <fieldset className="space-y-3 rounded-lg border border-line p-4">
            <legend className="px-1 font-semibold">Parent or guardian consent</legend>
            <p className="text-sm text-muted">Residents under {minAge} need a parent's or guardian's consent to sign up.</p>
            <div>
              <label htmlFor="guardian" className="field-label">Parent or guardian's full name</label>
              <input id="guardian" required className="field-input" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
            </div>
            <label className="flex min-h-11 items-start gap-3">
              <input type="checkbox" required className="mt-1 h-5 w-5" checked={guardianConsent} onChange={(e) => setGuardianConsent(e.target.checked)} />
              <span>My parent or guardian knows about and agrees to this account.</span>
            </label>
          </fieldset>
        )}

        {show('id_photo') && <fieldset className="space-y-4">
          <legend className="mb-2 text-lg font-semibold">Valid ID or proof of residency</legend>
          <div>
            <label htmlFor="id_type" className="field-label">Type of ID</label>
            <select id="id_type" required className="field-input" value={idType} onChange={(e) => setIdType(e.target.value)}>
              <option value="">Choose…</option>
              {ID_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="id_photo" className="field-label">Photo of the ID</label>
            <input
              id="id_photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              className="field-input file:mr-3 file:rounded file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:font-semibold"
              onChange={(e) => setIdFile(e.target.files?.[0] ?? null)}
            />
            <p className="mt-1 text-sm text-muted">
              Make sure your name and photo are readable. Only the Barangay Admin sees it, and it is deleted once your account is reviewed.
            </p>
            {preview && <img src={preview} alt="Preview of your ID photo" className="mt-3 max-h-56 rounded-lg border border-line" />}
          </div>
        </fieldset>}

        {!only && <fieldset className="space-y-3">
          <legend className="mb-2 text-lg font-semibold">Consent</legend>
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" required className="mt-1 h-5 w-5" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
            <span>
              I have read the <Link to="/privacy" target="_blank" className="text-brand underline">privacy notice</Link> and agree that
              the barangay collects and uses my details to verify that I live here, as allowed by the Data Privacy Act of 2012 (RA 10173).
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" required className="mt-1 h-5 w-5" checked={rules} onChange={(e) => setRules(e.target.checked)} />
            <span>
              I agree to follow the <Link to="/rules" target="_blank" className="text-brand underline">community rules</Link>.
            </span>
          </label>
        </fieldset>}

        <button className="btn-primary w-full sm:w-auto" disabled={busy || tooYoung}>
          {busy ? 'Sending…' : existing ? 'Send again for review' : 'Send for verification'}
        </button>
      </form>
    </div>
  );
}
