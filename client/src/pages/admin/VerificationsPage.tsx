import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLang } from '../../lib/i18n';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { MessageButton } from '../../components/OfficeMessages';
import { SeniorBadge } from '../../components/AgeTitle';

interface Pending {
  id: string;
  id_type: string;
  id_photo_url: string | null;
  created_at: string;
  profile: {
    id: string;
    full_name: string;
    birthdate: string;
    age: number;
    sex: string | null;
    address: string;
    phone: string | null;
    email: string;
    guardian_name: string | null;
    purok: string | null;
    last_name?: string | null;
    first_name?: string | null;
    middle_name?: string | null;
    suffix?: string | null;
    civil_status?: string | null;
    place_of_birth?: string | null;
    resident_since?: number | null;
  } | null;
}

function RequestCard({ item, onDone }: { item: Pending; onDone: (msg: string) => void }) {
  const { t } = useLang();
  const [mode, setMode] = useState<'fix' | 'decline' | null>(null);
  const [reason, setReason] = useState('');
  const [fix, setFix] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const p = item.profile;
  if (!p) return null;

  async function act(kind: 'approve' | 'fix' | 'decline') {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/verifications/${item.id}/${kind === 'approve' ? 'approve' : 'reject'}`, {
        method: 'POST',
        json: kind === 'fix' ? { reason, fields: fix.length ? fix : undefined } : kind === 'decline' ? { reason, decline: true } : {},
      });
      onDone(
        kind === 'approve'
          ? t(`${p!.full_name} is now verified.`, `Verified na si ${p!.full_name}.`)
          : kind === 'fix'
            ? t(`${p!.full_name} was asked to fix their details.`, `Pinaayos kay ${p!.full_name} ang kanyang detalye.`)
            : t(`${p!.full_name} was declined and told to visit the barangay hall.`, `Tinanggihan si ${p!.full_name} at pinapunta sa barangay hall.`),
      );
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const row = (en: string, fil: string, value: ReactNode) => (
    <>
      <dt className="font-semibold text-muted">{t(en, fil)}</dt>
      <dd>{value}</dd>
    </>
  );

  return (
    <li className="card">
      <div className="grid gap-5 md:grid-cols-[1fr_18rem]">
        <div>
          <h2 className="text-lg font-semibold">{p.full_name}</h2>
          <dl className="mt-2 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
            {row('Birthdate', 'Kaarawan', <>{formatDate(p.birthdate)} ({t(`${p.age} years old`, `${p.age} taong gulang`)})<SeniorBadge age={p.age} /></>)}
            {p.last_name && row('Name parts', 'Bahagi ng pangalan', <>{t('Last', 'Apelyido')}: {p.last_name} · {t('First', 'Pangalan')}: {p.first_name} · {t('Middle', 'Gitna')}: {p.middle_name ?? '—'}{p.suffix ? ` · ${p.suffix}` : ''}</>)}
            {row('Sex', 'Kasarian', p.sex === 'male' ? t('Male', 'Lalaki') : p.sex === 'female' ? t('Female', 'Babae') : (p.sex ?? '—'))}
            {row('Civil status', 'Katayuang sibil', <span className="capitalize">{p.civil_status?.replace('_', '-') ?? '—'}</span>)}
            {row('Place of birth', 'Lugar ng kapanganakan', p.place_of_birth ?? '—')}
            {row('Resident since', 'Nakatira mula', p.resident_since ?? '—')}
            {row('Purok', 'Purok', p.purok ?? '—')}
            {row('Address', 'Tirahan', p.address)}
            {row('Phone', 'Telepono', p.phone ?? '—')}
            {row('Email', 'Email', <span className="break-all">{p.email}</span>)}
            {p.guardian_name && row('Guardian', 'Tagapag-alaga', t(`${p.guardian_name} (minor: guardian agreed)`, `${p.guardian_name} (menor de edad: pumayag ang tagapag-alaga)`))}
            {row('ID type', 'Uri ng ID', item.id_type)}
            {row('Sent', 'Ipinadala', formatDate(item.created_at))}
          </dl>
        </div>
        <div>
          {item.id_photo_url ? (
            <a href={item.id_photo_url} target="_blank" rel="noreferrer" title={t('Open full size', 'Buksan nang buo')}>
              <img src={item.id_photo_url} alt={t(`ID photo of ${p.full_name}`, `Larawan ng ID ni ${p.full_name}`)} className="w-full rounded-lg border border-line" />
            </a>
          ) : (
            <p className="text-sm text-muted">{t('No ID photo.', 'Walang larawan ng ID.')}</p>
          )}
          <p className="mt-1 text-xs text-muted">{t('Private link, works for 10 minutes. The photo is deleted after your decision.', 'Pribadong link, gumagana nang 10 minuto. Buburahin ang larawan pagkatapos ng iyong desisyon.')}</p>
        </div>
      </div>

      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}

      {mode ? (
        <div className="mt-4 space-y-3">
          {mode === 'fix' ? (
            <fieldset className="rounded-xl border border-line p-3">
              <legend className="px-1 text-sm font-semibold">{t('What must they fix? Only these open for editing', 'Ano ang dapat ayusin? Ito lang ang mabubuksan')}</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {([
                  ['id_photo', 'ID photo (blurry, cut off, wrong ID)', 'Larawan ng ID (malabo, putol, maling ID)'],
                  ['name', 'Name', 'Pangalan'],
                  ['birthdate', 'Birthdate', 'Kaarawan'],
                  ['sex', 'Sex', 'Kasarian'],
                  ['address', 'Purok and address', 'Purok at tirahan'],
                  ['phone', 'Phone number', 'Numero ng telepono'],
                  ['other', 'Civil status, place of birth, year moved in', 'Katayuang sibil, lugar ng kapanganakan, taon ng paglipat'],
                ] as const).map(([k, en, fil]) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={fix.includes(k)} onChange={(e) => setFix((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
                    {t(en, fil)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{t('Tick nothing to make them fill in everything again.', 'Walang lagyan ng tsek para punan nila ulit ang lahat.')}</p>
            </fieldset>
          ) : (
            <Alert tone="warn">
              {t(
                'Decline means this person is not approved, for example they do not live in the barangay. They will be told to visit the barangay hall. Use "Send back to fix" if they only need to correct something.',
                'Ang tanggihan ay hindi inaprubahan ang tao, halimbawa hindi siya nakatira sa barangay. Sasabihan siyang pumunta sa barangay hall. Gamitin ang "Ibalik para ayusin" kung may itatama lang.',
              )}
            </Alert>
          )}
          <label htmlFor={`reason-${item.id}`} className="field-label">{t('Reason the resident will see', 'Dahilan na makikita ng residente')}</label>
          <textarea
            id={`reason-${item.id}`}
            rows={3}
            className="field-input"
            placeholder={mode === 'fix'
              ? t('For example: The ID photo is blurry. Please upload a clear photo showing your name.', 'Halimbawa: Malabo ang larawan ng ID. Mag-upload ng malinaw na larawan na kita ang pangalan.')
              : t('For example: We could not find you in our records of Barangay Libertad residents.', 'Halimbawa: Hindi ka namin makita sa talaan ng mga residente ng Barangay Libertad.')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <button className="btn-danger" disabled={busy || reason.trim().length < 5} onClick={() => act(mode)}>
              {mode === 'fix' ? t('Send back to resident', 'Ibalik sa residente') : t('Decline', 'Tanggihan')}
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => setMode(null)}>{t('Cancel', 'Kanselahin')}</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-primary" disabled={busy} onClick={() => act('approve')}>{t('Approve', 'Aprubahan')}</button>
          <button className="btn-secondary" disabled={busy} onClick={() => setMode('fix')}>{t('Send back to fix…', 'Ibalik para ayusin…')}</button>
          <button className="btn-secondary text-danger" disabled={busy} onClick={() => setMode('decline')}>{t('Decline…', 'Tanggihan…')}</button>
          <MessageButton type="verification" id={item.id} />
        </div>
      )}
    </li>
  );
}

export function VerificationsPage() {
  const { t } = useLang();
  const [items, setItems] = useState<Pending[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api<Pending[]>('/admin/verifications').then(setItems).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('New sign-ups', 'Bagong nag-sign up')}
        subtitle={t('Check each person against the barangay records before you approve.', 'Suriin ang bawat tao sa talaan ng barangay bago aprubahan.')}
        actions={<button className="btn-secondary" onClick={load}>{t('Refresh', 'I-refresh')}</button>}
      />
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <p className="text-muted">{t('No one is waiting.', 'Walang naghihintay.')}</p>}
      <ul className="space-y-4">
        {items?.map((item) => (
          <RequestCard
            key={item.id}
            item={item}
            onDone={(msg) => {
              setNotice(msg);
              setItems((list) => list?.filter((i) => i.id !== item.id) ?? null);
            }}
          />
        ))}
      </ul>
    </div>
  );
}
