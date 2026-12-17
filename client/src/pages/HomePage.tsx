import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import type { ActiveAlerts } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { Alert, PageHeader } from '../components/ui';
import { formatDate } from '../lib/age';
import { FeedView } from '../components/FeedView';
import { ReverifyPrompt } from '../components/LightExtras';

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
  useEffect(() => {
    if (!me?.profile) return;
    void api('/me/feed-seen', { method: 'POST' })
      .then(() => window.dispatchEvent(new Event('brgy:notifications-changed')))
      .catch(() => undefined);
  }, [me?.profile]);
  const s = bootstrap?.settings;
  const place = [s?.municipality, s?.province].filter(Boolean).join(', ');

  return (
    <div className="space-y-6">
      <PageHeader title={s?.barangay_name ?? 'Barangay'} subtitle={place || undefined} />
      <CheckinPrompt />
      <ReverifyPrompt />
      {session ? (
        <StatusPanel />
      ) : (
        <div className="card">
          <h2 className="text-lg font-semibold">Para sa kabarangay</h2>
          <p className="mt-1 text-muted">
            Read announcements, see who your officials are, and join the Kabarangay chat once your account is verified.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link to="/signup" className="btn-primary">Create an account</Link>
            <Link to="/login" className="btn-secondary">Log in</Link>
          </div>
        </div>
      )}

      <FeedView />

      <section aria-labelledby="office" className="grid gap-4 sm:grid-cols-2">
        <div className="card">
          <h2 id="office" className="text-lg font-semibold">Barangay hall</h2>
          {s?.office_hours && <p className="mt-1">{s.office_hours}</p>}
          {s?.office_hotline && (
            <p className="mt-1">
              Hotline: <a href={`tel:${s.office_hotline.replace(/[^0-9+]/g, '')}`} className="font-semibold text-brand underline">{s.office_hotline}</a>
            </p>
          )}
        </div>
        {me?.profile?.status === 'verified' && (
          <Link to="/services" className="card block hover:bg-brand-soft">
            <h2 className="text-lg font-semibold">Services</h2>
            <p className="mt-1 text-muted">Request a clearance or certificate, report a problem, register for programs.</p>
          </Link>
        )}
        <Link to="/community" className="card block hover:bg-brand-soft">
          <h2 className="text-lg font-semibold">Community</h2>
          <p className="mt-1 text-muted">Events, health center, polls, projects, ordinances and more.</p>
        </Link>
        <Link to="/officials" className="card block hover:bg-brand-soft">
          <h2 className="text-lg font-semibold">Officials directory</h2>
          <p className="mt-1 text-muted">Barangay officials, SK, Tanod and Health Center staff.</p>
        </Link>
      </section>
    </div>
  );
}
