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
    { to: '/services/request', label: t('Request a document', 'Humiling ng dokumento'), icon: '📄' },
    { to: '/reports/new', label: t('Report a problem', 'Mag-report'), icon: '📣' },
    { to: '/transparency', label: t('Barangay funds', 'Pondo ng barangay'), icon: '📊' },
    { to: '/services#fees', label: t('Fees', 'Bayarin'), icon: '🏷️' },
    { to: '/officials', label: t('Officials', 'Mga opisyal'), icon: '👥' },
    { to: '/community/events', label: t('Events', 'Mga kaganapan'), icon: '📅' },
    { to: '/community/projects', label: t('Projects', 'Mga proyekto'), icon: '🏗️' },
    { to: '/help', label: t('Get help', 'Tulong'), icon: '🆘' },
  ];

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-brand px-5 py-7 text-on-brand sm:px-8 sm:py-10">
        <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10" />
        <div aria-hidden className="absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-white/5" />
        <p className="relative text-xs font-semibold uppercase tracking-[0.2em] opacity-80">{place || t('Barangay portal', 'Portal ng barangay')}</p>
        <h1 className="relative mt-2 text-3xl font-bold leading-tight sm:text-4xl">
          {first ? t(`Magandang araw, ${first}!`, `Magandang araw, ${first}!`) : (s?.barangay_name ?? 'Barangay')}
        </h1>
        <p className="relative mt-2 max-w-xl opacity-90">
          {t('Announcements, services, and where the barangay money goes, all in one place.', 'Mga anunsyo, serbisyo, at kung saan napupunta ang pera ng barangay, nasa iisang lugar.')}
        </p>
        {!session && (
          <div className="relative mt-5 flex flex-wrap gap-2">
            <Link to="/signup" className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 font-semibold text-brand">{t('Create an account', 'Gumawa ng account')}</Link>
            <Link to="/login" className="inline-flex min-h-11 items-center rounded-lg border border-white/50 px-4 font-semibold">{t('Log in', 'Mag-log in')}</Link>
          </div>
        )}
      </section>

      <CheckinPrompt />
      <ReverifyPrompt />
      {session && <StatusPanel />}

      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-3 text-lg font-semibold">{t('What would you like to do?', 'Ano ang gusto mong gawin?')}</h2>
        <ul className="grid grid-cols-4 gap-2 sm:gap-3 lg:grid-cols-8">
          {actions.map((a) => (
            <li key={a.to}>
              <Link to={a.to} className="flex h-full flex-col items-center gap-1.5 rounded-xl border border-line bg-surface p-2 text-center text-xs font-medium hover:bg-brand-soft sm:p-3 sm:text-sm">
                <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-2xl">{a.icon}</span>
                <span className="leading-tight">{a.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="news">
        <h2 id="news" className="mb-3 text-lg font-semibold">{t('Latest announcements', 'Pinakabagong anunsyo')}</h2>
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
