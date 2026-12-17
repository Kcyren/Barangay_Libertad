import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import type { Official, OfficeRef } from '../lib/types';
import { Alert, Avatar, PageHeader, Spinner } from '../components/ui';

type Office = OfficeRef & {
  description: string | null;
  hotline: string | null;
  office_hours: string | null;
  officials: Official[];
};

export function OfficialsPage() {
  const { me } = useAuth();
  const verified = me?.profile?.status === 'verified';
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [active, setActive] = useState<string>('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ offices: Office[] }>('/officials')
      .then((d) => {
        setOffices(d.offices);
        setActive(d.offices[0]?.slug ?? '');
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!offices) return <Spinner />;
  const office = offices.find((o) => o.slug === active);

  return (
    <div>
      <PageHeader title="Officials directory" subtitle="Know who to approach. Message an official here, or contact the office through its hotline or office hours." />
      <div role="tablist" aria-label="Groups" className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {offices.map((o) => (
          <button
            key={o.id}
            role="tab"
            id={`tab-${o.slug}`}
            aria-selected={o.slug === active}
            aria-controls={`panel-${o.slug}`}
            className={o.slug === active ? 'btn-primary whitespace-nowrap' : 'btn-secondary whitespace-nowrap'}
            onClick={() => setActive(o.slug)}
          >
            {o.name}
          </button>
        ))}
      </div>

      {office && (
        <section role="tabpanel" id={`panel-${office.slug}`} aria-labelledby={`tab-${office.slug}`}>
          {(office.hotline || office.office_hours) && (
            <div className="mb-4 rounded-lg bg-brand-soft px-4 py-3 text-sm">
              {office.office_hours && <p><span className="font-semibold">Office hours:</span> {office.office_hours}</p>}
              {office.hotline && (
                <p>
                  <span className="font-semibold">Office hotline:</span>{' '}
                  <a className="underline" href={`tel:${office.hotline.replace(/[^0-9+]/g, '')}`}>{office.hotline}</a>
                </p>
              )}
            </div>
          )}
          {verified && (
            <p className="mb-4"><Link to={`/contact?office=${office.id}`} className="btn-secondary">Message the {office.name} office</Link></p>
          )}
          {office.officials.length === 0 ? (
            <p className="text-muted">No officials listed yet.</p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {office.officials.map((p) => (
                <li key={p.id} className="card flex items-center gap-4">
                  <Avatar src={p.photo_url} alt={`Photo of ${p.display_name}`} size={72} />
                  <div className="min-w-0">
                    <p className="font-semibold">{p.display_name}</p>
                    <p className="text-brand">{p.position_title}</p>
                    {p.committee && <p className="text-sm text-muted">{p.committee}</p>}
                    {verified && p.can_contact && (
                      <Link to={`/contact?position=${p.id}&to=${encodeURIComponent(p.display_name)}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand underline">Contact</Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
