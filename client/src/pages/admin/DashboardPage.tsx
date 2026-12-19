import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Icon } from '../../components/Layout';
import { useOfficeGroups } from '../../lib/officeTools';
import { badgeText, useBadges } from '../../lib/badges';
import { useLang } from '../../lib/i18n';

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
  const badges = useBadges();
  const { me } = useAuth();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Counts>('/admin/dashboard').then(setCounts).catch((e) => setError(errorMessage(e)));
  }, []);

  const groups = useOfficeGroups();
  const { t } = useLang();
  const waiting = groups.flatMap((g) => g.tools).filter((x, i, all) => (badges[x.to] ?? 0) > 0 && all.findIndex((y) => y.to === x.to) === i);

  const todo = counts
    ? ([
        [t('Requests to process', 'Hiling na ipoproseso'), counts.pending_requests, '/admin/requests'],
        [t('Open resident reports', 'Bukas na ulat ng residente'), counts.open_resident_reports, '/admin/resident-reports'],
        [t('Unanswered messages', 'Hindi pa nasasagot na mensahe'), counts.open_messages, '/admin/inbox'],
        [t('Confidential requests', 'Kumpidensyal na hiling'), counts.open_protection, '/admin/protection'],
        [t('Pending verifications', 'Naghihintay ng beripikasyon'), counts.pending_verifications, '/admin/verifications'],
        [t('Address proofs to check', 'Patunay ng tirahan na susuriin'), counts.reverify_submitted, '/admin/reverify'],
        [t('Job posts to check', 'Post ng trabaho na susuriin'), counts.jobs_pending, '/admin/community?tab=jobs'],
        [t('Flagged content', 'Inireport na nilalaman'), counts.open_reports, '/admin/reports'],
      ] as [string, number | undefined, string][])
    : [];
  const overview = counts
    ? ([
        [t('Verified residents', 'Verified na residente'), counts.verified_residents],
        [t('New sign-ups this week', 'Bagong nag-sign up ngayong linggo'), counts.new_signups_this_week],
        [t('Waiting for resubmission', 'Naghihintay ng muling pagpasa'), counts.rejected_awaiting_resubmission],
        [t('Suspended accounts', 'Naka-suspend na account'), counts.suspended_accounts],
        [t('Posts this week', 'Post ngayong linggo'), counts.posts_this_week],
        [t('Officials listed', 'Nakalistang opisyal'), counts.officials_listed],
      ] as [string, number | undefined][])
    : [];

  return (
    <div className="space-y-8">
      <PageHeader title={t('Dashboard', 'Pangunahing pahina')} subtitle={me?.profile?.full_name ? t(`Signed in as ${me.profile.full_name}`, `Naka-sign in bilang ${me.profile.full_name}`) : undefined} />
      {waiting.length > 0 && (
        <section aria-labelledby="attention" className="rounded-2xl border border-[#e4d3ad] bg-[#faf4e6] p-4">
          <h2 id="attention" className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-[#7a5b1e]">
            {t('Needs your attention', 'Kailangan ng iyong aksyon')} · {waiting.reduce((n, x) => n + (badges[x.to] ?? 0), 0)}
          </h2>
          <div className="flex flex-wrap gap-2.5">
            {waiting.map((x) => (
              <Link key={x.to} to={x.to} className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold shadow-sm hover:bg-brand-soft">
                <Icon name={x.icon} className="h-[18px] w-[18px] text-brand" />
                {x.label}
                <span className="min-w-6 rounded-full bg-[#7a1f2b] px-1.5 text-center text-xs font-bold leading-6 text-white">{badgeText(badges[x.to]!)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {!counts && !error && <Spinner />}
      {counts && (
        <section aria-labelledby="todo">
          <h2 id="todo" className="mb-3 text-lg font-bold">{t('Needs action', 'Kailangang aksyunan')}</h2>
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
        const tools = g.tools;
        return (
          <section key={g.key} id={`group-${g.key}`} aria-label={g.title} className="scroll-mt-24">
            <h2 className="text-lg font-bold">{g.title}</h2>
            <p className="mb-3 text-sm text-muted">{g.sub}</p>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
              {tools.map((tool) => (
                <Link key={tool.to} to={tool.to} className="card relative flex flex-col items-start gap-2 p-3 hover:bg-brand-soft sm:flex-row sm:items-center sm:gap-3 sm:p-4">
                  {(badges[tool.to] ?? 0) > 0 && <span className="absolute right-2 top-2 min-w-5 rounded-full bg-danger px-1.5 text-center text-[0.7rem] font-bold leading-5 text-white" aria-label={`${badges[tool.to]} waiting`}>{badgeText(badges[tool.to]!)}</span>}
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
