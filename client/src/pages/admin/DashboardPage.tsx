import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Icon } from '../../components/Layout';

type Counts = Partial<Record<
  | 'officials_listed'
  | 'pending_verifications'
  | 'verified_residents'
  | 'new_signups_this_week'
  | 'rejected_awaiting_resubmission'
  | 'suspended_accounts'
  | 'open_reports'
  | 'posts_this_week'
  | 'pending_requests'
  | 'open_resident_reports'
  | 'open_messages'
  | 'open_protection'
  | 'reverify_submitted'
  | 'jobs_pending',
  number
>>;

export function DashboardPage() {
  const { hasRole, me } = useAuth();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Counts>('/admin/dashboard').then(setCounts).catch((e) => setError(errorMessage(e)));
  }, []);

  const manages = (me?.managedOffices.length ?? 0) > 0;
  const brgy = hasRole('barangay_admin');
  const sup = hasRole('super_admin');
  type Tool = { to: string; label: string; sub: string; icon: string } | false;
  const groups: { title: string; sub: string; tools: Tool[] }[] = [
    {
      title: 'Residents and records',
      sub: 'Who lives in the barangay, and their IDs',
      tools: [
        brgy && { to: '/admin/verifications', label: 'Verify residents', sub: 'Check new sign-ups', icon: 'shield' },
        brgy && { to: '/admin/resident-ids', label: 'Resident IDs', sub: 'Approve, print and release', icon: 'file' },
        { to: '/admin/population', label: 'Population', sub: 'Counts and residents list', icon: 'chart' },
        brgy && { to: '/admin/users', label: 'Accounts', sub: 'Suspend or reinstate', icon: 'users' },
        brgy && { to: '/admin/households', label: 'Households', sub: 'Families and members', icon: 'home' },
        brgy && { to: '/admin/purok-leaders', label: 'Purok leaders', sub: 'Leaders per purok', icon: 'users' },
        brgy && { to: '/admin/reverify', label: 'Address re-verification', sub: 'Proofs of address', icon: 'home' },
        hasRole('barangay_admin', 'health_admin') && { to: '/admin/pets', label: 'Pets', sub: 'Registered pets and vaccines', icon: 'heart' },
      ],
    },
    {
      title: 'Requests and services',
      sub: 'What residents ask the office for',
      tools: [
        manages && { to: '/admin/requests', label: 'Document requests', sub: 'Clearances, certificates', icon: 'file' },
        manages && { to: '/admin/resident-reports', label: 'Resident reports', sub: 'Concerns and complaints', icon: 'flag' },
        { to: '/admin/desk', label: 'Assisted desk', sub: 'Help walk-in residents', icon: 'users' },
        brgy && { to: '/admin/request-types', label: 'Request types and fees', sub: 'What can be requested', icon: 'settings' },
        brgy && { to: '/admin/pickup-slots', label: 'Pickup slots', sub: 'Claiming schedule', icon: 'grid' },
        brgy && { to: '/admin/feedback', label: 'Service feedback', sub: 'Ratings from residents', icon: 'heart' },
      ],
    },
    {
      title: 'Programs and money',
      sub: 'Assistance, distributions and funds',
      tools: [
        manages && { to: '/admin/distributions', label: 'Programs and distributions', sub: 'Relief and activities', icon: 'gift' },
        brgy && { to: '/admin/programs', label: '4Ps and assistance programs', sub: 'Beneficiary lists', icon: 'gift' },
        brgy && { to: '/admin/funds', label: 'Payments and funds', sub: 'Transparency board entries', icon: 'chart' },
        manages && { to: '/admin/stats', label: 'Monthly summary', sub: 'Numbers for reports', icon: 'chart' },
      ],
    },
    {
      title: 'Posts and messages',
      sub: 'Talking with the community',
      tools: [
        manages && { to: '/admin/posts/new', label: 'New post', sub: 'Announcement or event', icon: 'news' },
        manages && { to: '/admin/posts', label: 'Posts', sub: 'Edit or remove posts', icon: 'news' },
        { to: '/admin/inbox', label: 'Messages from residents', sub: 'Reply to residents', icon: 'inbox' },
        manages && { to: '/admin/community', label: 'Community tools', sub: 'Polls, jobs, volunteers', icon: 'leaf' },
        manages && { to: '/admin/officials', label: 'Officials directory', sub: 'Who is in each office', icon: 'users' },
        { to: '/admin/reports', label: 'Flagged content', sub: 'Posts residents reported', icon: 'flag' },
      ],
    },
    {
      title: 'Safety',
      sub: 'Emergencies and protection',
      tools: [
        brgy && { to: '/admin/alerts', label: 'Emergency alert', sub: 'Warn everyone, start check-in', icon: 'flag' },
        !!me?.roles.includes('vawc_desk') && { to: '/admin/protection', label: 'Confidential desk', sub: 'VAWC and protection cases', icon: 'shield' },
      ],
    },
    {
      title: 'System',
      sub: 'For the System Administrator',
      tools: [
        sup && { to: '/admin/team', label: 'Team and roles', sub: 'Who can do what', icon: 'users' },
        sup && { to: '/admin/settings', label: 'Barangay settings', sub: 'Name, address, officials', icon: 'settings' },
        sup && { to: '/admin/features', label: 'Optional modules', sub: 'Turn features on or off', icon: 'grid' },
        sup && { to: '/admin/audit', label: 'Audit log', sub: 'Who did what, and when', icon: 'file' },
        brgy && { to: '/admin/exports', label: 'Backups', sub: 'Download the records', icon: 'inbox' },
      ],
    },
  ];

  const todo = counts
    ? ([
        ['Requests to process', counts.pending_requests, '/admin/requests'],
        ['Open resident reports', counts.open_resident_reports, '/admin/resident-reports'],
        ['Unanswered messages', counts.open_messages, '/admin/inbox'],
        ['Confidential requests', counts.open_protection, '/admin/protection'],
        ['Pending verifications', counts.pending_verifications, '/admin/verifications'],
        ['Address proofs to check', counts.reverify_submitted, '/admin/reverify'],
        ['Job posts to check', counts.jobs_pending, '/admin/community?tab=jobs'],
        ['Flagged content', counts.open_reports, '/admin/reports'],
      ] as [string, number | undefined, string][])
    : [];
  const overview = counts
    ? ([
        ['Verified residents', counts.verified_residents],
        ['New sign-ups this week', counts.new_signups_this_week],
        ['Waiting for resubmission', counts.rejected_awaiting_resubmission],
        ['Suspended accounts', counts.suspended_accounts],
        ['Posts this week', counts.posts_this_week],
        ['Officials listed', counts.officials_listed],
      ] as [string, number | undefined][])
    : [];

  return (
    <div className="space-y-8">
      <PageHeader title="Office dashboard" subtitle={me?.profile?.full_name ? `Signed in as ${me.profile.full_name}` : undefined} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!counts && !error && <Spinner />}
      {counts && (
        <section aria-labelledby="todo">
          <h2 id="todo" className="mb-3 text-lg font-bold">Needs action</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {todo.filter(([, v]) => v !== undefined).map(([label, value, to]) => (
              <Link key={label} to={to} className={`card block p-3 sm:p-5 hover:bg-brand-soft ${value! > 0 ? 'border-l-4 border-l-warn' : ''}`}>
                <p className="text-xs font-semibold leading-tight text-muted sm:text-sm">{label}</p>
                <p className={`mt-1 text-2xl font-bold sm:text-3xl ${value! > 0 ? 'text-warn' : 'text-muted'}`}>{value!.toLocaleString()}</p>
              </Link>
            ))}
          </div>
          {overview.some(([, v]) => v !== undefined) && (
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
              {overview.filter(([, v]) => v !== undefined).map(([label, value]) => (
                <div key={label} className="flex items-baseline gap-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-bold">{value!.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {groups.map((g) => {
        const tools = g.tools.filter(Boolean) as Exclude<Tool, false>[];
        if (!tools.length) return null;
        return (
          <section key={g.title} aria-label={g.title}>
            <h2 className="text-lg font-bold">{g.title}</h2>
            <p className="mb-3 text-sm text-muted">{g.sub}</p>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
              {tools.map((tool) => (
                <Link key={tool.to} to={tool.to} className="card flex flex-col items-start gap-2 p-3 hover:bg-brand-soft sm:flex-row sm:items-center sm:gap-3 sm:p-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Icon name={tool.icon} className="h-5 w-5" /></span>
                  <span className="min-w-0 w-full">
                    <strong className="block text-[0.8rem] leading-tight sm:truncate sm:text-sm">{tool.label}</strong>
                    <small className="mt-0.5 block text-[0.7rem] leading-snug text-muted sm:truncate sm:text-xs">{tool.sub}</small>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
