import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Counts = Partial<Record<
  | 'officials_listed'
  | 'pending_verifications'
  | 'verified_residents'
  | 'new_signups_this_week'
  | 'rejected_awaiting_resubmission'
  | 'suspended_accounts'
  | 'open_reports'
  | 'posts_this_week',
  number
>>;

function Stat({ label, value, to, highlight }: { label: string; value?: number; to?: string; highlight?: boolean }) {
  if (value === undefined) return null;
  const body = (
    <>
      <p className="text-sm font-semibold text-muted">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${highlight && value > 0 ? 'text-warn' : ''}`}>{value.toLocaleString()}</p>
    </>
  );
  return to ? (
    <Link to={to} className="card block hover:bg-brand-soft">{body}</Link>
  ) : (
    <div className="card">{body}</div>
  );
}

export function DashboardPage() {
  const { hasRole, me } = useAuth();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Counts>('/admin/dashboard').then(setCounts).catch((e) => setError(errorMessage(e)));
  }, []);

  const links = [
    (me?.managedOffices.length ?? 0) > 0 && { to: '/admin/posts/new', label: 'New post' },
    (me?.managedOffices.length ?? 0) > 0 && { to: '/admin/posts', label: 'Posts' },
    hasRole('barangay_admin') && { to: '/admin/verifications', label: 'Verify residents' },
    hasRole('barangay_admin') && { to: '/admin/users', label: 'Accounts' },
    hasRole('barangay_admin') && { to: '/admin/programs', label: '4Ps and assistance programs' },
    (me?.managedOffices.length ?? 0) > 0 && { to: '/admin/officials', label: 'Officials directory' },
    hasRole('barangay_admin') && { to: '/admin/alerts', label: '⚠️ Emergency alert' },
    { to: '/admin/reports', label: 'Reports' },
    hasRole('super_admin') && { to: '/admin/audit', label: 'Audit log' },
    hasRole('super_admin') && { to: '/admin/settings', label: 'Barangay settings' },
  ].filter(Boolean) as { to: string; label: string }[];

  return (
    <div className="space-y-6">
      <PageHeader title="Admin dashboard" />
      {error && <Alert tone="danger">{error}</Alert>}
      {!counts && !error && <Spinner />}
      {counts && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label="Pending verifications" value={counts.pending_verifications} to="/admin/verifications" highlight />
          <Stat label="Verified residents" value={counts.verified_residents} />
          <Stat label="New sign-ups this week" value={counts.new_signups_this_week} />
          <Stat label="Rejected, waiting for resubmission" value={counts.rejected_awaiting_resubmission} />
          <Stat label="Suspended accounts" value={counts.suspended_accounts} />
          <Stat label="Open reports" value={counts.open_reports} to="/admin/reports" highlight />
          <Stat label="Posts this week" value={counts.posts_this_week} />
          <Stat label="Officials listed" value={counts.officials_listed} />
        </div>
      )}
      <nav aria-label="Admin tools" className="flex flex-wrap gap-3">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="btn-secondary">{l.label}</Link>
        ))}
      </nav>
    </div>
  );
}
