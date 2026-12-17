import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { Alert, PageHeader } from '../../components/ui';

const TILES = [
  { to: '/services/request', title: 'Request a document', text: 'Barangay clearance, certificates, permits and other services.' },
  { to: '/requests', title: 'My requests', text: 'Track status, see what to bring, and show your claim stub.' },
  { to: '/reports/new', title: 'Report a problem', text: 'Broken streetlight, garbage, noise, peace and order, blotter, suggestions.' },
  { to: '/reports', title: 'My reports', text: 'Follow what the barangay did about your reports.' },
  { to: '/programs', title: 'Programs and distributions', text: 'Register for programs you qualify for and get your claim code.' },
  { to: '/contact', title: 'Message an official', text: 'Ask the barangay a question. Not for emergencies.' },
];

export function ServicesPage() {
  const { me, bootstrap } = useAuth();
  const verified = me?.profile?.status === 'verified';
  const hotlines = bootstrap?.settings.hotlines ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Services" subtitle="Do it online, then visit the hall only when you need to pick something up." />
      {!verified && <Alert tone="warn">Services open once your account is verified.</Alert>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {TILES.map((t) => (
          <li key={t.to}>
            <Link to={t.to} className="card block h-full hover:bg-brand-soft">
              <p className="text-lg font-semibold">{t.title}</p>
              <p className="mt-1 text-sm text-muted">{t.text}</p>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/help" className="card block h-full border-danger/40 hover:bg-danger-soft">
            <p className="text-lg font-semibold text-danger">Get help now</p>
            <p className="mt-1 text-sm text-muted">Confidential help for violence at home. Only the assigned desk sees it.</p>
          </Link>
        </li>
      </ul>
      {hotlines.length > 0 && (
        <section className="card">
          <h2 className="text-lg font-semibold">Emergency hotlines</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {hotlines.map((h) => (
              <li key={h.name + h.number}>
                <a className="flex min-h-11 items-center justify-between rounded-lg border border-line px-3 hover:bg-brand-soft" href={`tel:${h.number.replace(/[^0-9+]/g, '')}`}>
                  <span>{h.name}</span>
                  <span className="font-bold">{h.number}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
