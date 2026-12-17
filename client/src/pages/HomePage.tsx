import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import type { ActiveAlerts } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { Alert } from '../components/ui';
import { formatDate } from '../lib/age';
import { FeedView } from '../components/FeedView';
import { ReverifyPrompt } from '../components/LightExtras';
import { useLang } from '../lib/i18n';
import { Icon } from '../components/Layout';

function StatusPanel() {
  const { me } = useAuth();
  const profile = me?.profile;
  if (!profile) return null;
  switch (profile.status) {
    case 'pending':
      return (
        <Alert tone="warn" title="Your account is waiting for verification">
          You sent your details on {formatDate(me?.verification?.created_at)}. A Barangay Admin will check them against barangay
          records. Until then you can read public announcements and the officials directory.
        </Alert>
      );
    case 'rejected':
      return (
        <Alert tone="danger" title="Your details need fixing">
          <p>{profile.status_reason}</p>
          <Link to="/onboarding" className="btn-primary mt-3">Update and send again</Link>
        </Alert>
      );
    case 'suspended':
      return (
        <Alert tone="danger" title="This account is suspended">
          {profile.status_reason ?? ''} Please visit the barangay hall for help.
        </Alert>
      );
    default:
      return (
        <Alert tone="ok" title={`Welcome, ${profile.full_name.split(' ')[0]}!`}>
          Your account is verified{profile.verified_at ? ` since ${formatDate(profile.verified_at)}` : ''}.
        </Alert>
      );
  }
}

/** Big prompt on the home page while a calamity check-in is open. */
function CheckinPrompt() {
  const { me } = useAuth();
  const [data, setData] = useState<ActiveAlerts | null>(null);
  useEffect(() => {
    const onAlerts = (e: Event) => setData((e as CustomEvent<ActiveAlerts>).detail);
    window.addEventListener('brgy:alerts', onAlerts);
    api<ActiveAlerts>('/alerts/active').then(setData).catch(() => undefined);
    return () => window.removeEventListener('brgy:alerts', onAlerts);
  }, []);
  const c = data?.calamity;
  if (!c || me?.profile?.status !== 'verified') return null;
  return (
    <div className="card border-2 border-danger">
      <p className="text-lg font-bold">{c.title}</p>
      {c.my_checkin ? (
        <p className="mt-1">You checked in as <strong>{c.my_checkin.status === 'safe' ? 'safe' : 'needing help'}</strong>. <Link to="/checkin" className="text-brand underline">Update</Link></p>
      ) : (
        <>
          <p className="mt-1">Let the barangay know how you are.</p>
          <Link to="/checkin" className="btn-danger mt-3">Check in now</Link>
        </>
      )}
    </div>
  );
}

export function HomePage() {
  const { session, bootstrap, me } = useAuth();
  const { t } = useLang();
  useEffect(() => {
    if (!me?.profile) return;
    void api('/me/feed-seen', { method: 'POST' })
      .then(() => window.dispatchEvent(new Event('brgy:notifications-changed')))
      .catch(() => undefined);
  }, [me?.profile]);
  const s = bootstrap?.settings;
  const place = [s?.municipality, s?.province].filter(Boolean).join(', ');
  const first = me?.profile?.full_name.split(' ')[0];

  const actions = [
    { to: '/services/request', label: t('Request a document', 'Humiling ng dokumento'), desc: t('Clearance, certificates, permits', 'Clearance, sertipiko, permit'), icon: 'file', tone: '' },
    { to: '/reports/new', label: t('Report a problem', 'Mag-report'), desc: t('Streetlights, garbage, safety', 'Ilaw, basura, kaligtasan'), icon: 'flag', tone: 'ico-pink' },
    { to: '/transparency', label: t('Barangay funds', 'Pondo ng barangay'), desc: t('Money in and out', 'Pumasok at lumabas na pera'), icon: 'chart', tone: 'ico-gold' },
    { to: '/programs', label: t('Programs', 'Mga programa'), desc: t('Aid and distributions', 'Ayuda at distribusyon'), icon: 'gift', tone: 'ico-blue' },
    { to: '/officials', label: t('Officials', 'Mga opisyal'), desc: t('Who to contact', 'Sino ang kakausapin'), icon: 'users', tone: '' },
    { to: '/help', label: t('Get help', 'Tulong'), desc: t('Confidential help', 'Kumpidensyal na tulong'), icon: 'heart', tone: 'ico-pink' },
  ];

  return (
    <div className="space-y-6">
      <section className="relative flex min-h-[188px] items-center overflow-hidden rounded-2xl bg-hero px-6 py-7 text-white sm:px-8">
        <div aria-hidden className="absolute -top-20 right-[85px] h-80 w-80 rounded-full border border-[rgba(209,235,214,0.12)]" />
        <div aria-hidden className="absolute -top-10 right-[125px] h-60 w-60 rounded-full border border-[rgba(209,235,214,0.12)]" />
        <div className="relative z-10 max-w-xl">
        <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.16em] text-[#9ad6ad]">{place || t('Barangay portal', 'Portal ng barangay')}</p>
        <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:text-[1.65rem]">
          {first ? t(`Magandang araw, ${first}!`, `Magandang araw, ${first}!`) : (s?.barangay_name ?? 'Barangay Libertad')}
        </h1>
        <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-[#c0d6c9]">
          {t('Announcements, services, and where the barangay money goes, all in one place.', 'Mga anunsyo, serbisyo, at kung saan napupunta ang pera ng barangay, nasa iisang lugar.')}
        </p>
        {!session && (
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to="/signup" className="inline-flex min-h-11 items-center rounded-[9px] bg-[#f4d394] px-4 text-sm font-bold text-[#3a493b]">{t('Create an account', 'Gumawa ng account')}</Link>
            <Link to="/login" className="inline-flex min-h-11 items-center rounded-[9px] border border-white/40 px-4 text-sm font-bold">{t('Log in', 'Mag-log in')}</Link>
          </div>
        )}
        </div>
        <span className="absolute bottom-3 right-4 hidden rounded-full bg-[#f4d394] px-3 py-1.5 text-[0.62rem] font-extrabold tracking-wide text-[#345749] sm:block">{t('Serbisyong tapat', 'Serbisyong tapat')}</span>
      </section>

      <CheckinPrompt />
      <ReverifyPrompt />
      {session && <StatusPanel />}

      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-3 text-lg font-semibold">{t('What would you like to do?', 'Ano ang gusto mong gawin?')}</h2>
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
          {actions.map((a) => (
            <li key={a.to}>
              <Link to={a.to} className="card block h-full min-h-28 p-4 sm:p-4">
                <span className={`ico ${a.tone}`}><Icon name={a.icon} /></span>
                <strong className="mt-3 block font-[family-name:var(--font-display)] text-[0.82rem]">{a.label}</strong>
                <small className="mt-1 block text-[0.7rem] text-muted">{a.desc}</small>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t('Announcements', 'Mga anunsyo')} className="card">
        <FeedView />
      </section>

      <section aria-labelledby="office" className="grid gap-4 sm:grid-cols-2">
        <div className="card">
          <h2 id="office" className="text-lg font-semibold">{t('Barangay hall', 'Barangay hall')}</h2>
          {s?.office_hours && <p className="mt-1">{s.office_hours}</p>}
          {s?.office_hotline && (
            <p className="mt-1">
              Hotline: <a href={`tel:${s.office_hotline.replace(/[^0-9+]/g, '')}`} className="font-semibold text-brand underline">{s.office_hotline}</a>
            </p>
          )}
        </div>
        <Link to="/transparency" className="card block hover:bg-brand-soft">
          <h2 className="text-lg font-semibold">{t('Transparency board', 'Transparency board')}</h2>
          <p className="mt-1 text-muted">{t('See money in and out, fees, receipts and projects. Download or print.', 'Tingnan ang pumasok at lumabas na pera, bayarin, resibo at proyekto. I-download o i-print.')}</p>
        </Link>
      </section>
    </div>
  );
}
