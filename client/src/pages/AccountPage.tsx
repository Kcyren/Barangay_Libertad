import { Link, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { LanguageToggle, useLang } from '../lib/i18n';
import { InstallButton } from '../components/Layout';

/** Phone "Account / More" tab: everything that does not fit in the tab bar. */
export function AccountPage() {
  const { session, me, isAdmin, signOut } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const verified = me?.profile?.status === 'verified';
  const links: [string, string][] = [
    ...(isAdmin ? ([['/admin', 'Admin']] as [string, string][]) : []),
    ...(!isAdmin && (me?.memberOffices.length ?? 0) > 0 ? ([['/admin/inbox', 'Inbox']] as [string, string][]) : []),
    ...(me?.profile ? ([['/settings', t('Settings and my details', 'Settings at aking detalye')]] as [string, string][]) : []),
    ...(verified ? ([['/requests', t('My requests', 'Aking mga hiling')], ['/reports', t('My reports', 'Aking mga report')], ['/notifications', t('Notifications', 'Mga abiso')]] as [string, string][]) : []),
    ['/community', t('Community', 'Komunidad')],
    ['/officials', t('Officials directory', 'Mga opisyal')],
    ['/community/projects', t('Projects', 'Mga proyekto')],
    ['/community/ordinances', t('Ordinances', 'Mga ordinansa')],
    ['/help', t('Get help now', 'Humingi ng tulong')],
    ['/privacy', t('Privacy notice', 'Abiso sa privacy')],
    ['/rules', t('Community rules', 'Mga patakaran')],
  ];
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="card">
        {session ? (
          <>
            <p className="text-sm text-muted">{t('Logged in as', 'Naka-log in bilang')}</p>
            <p className="text-lg font-semibold">{me?.profile?.full_name ?? me?.user.email ?? ''}</p>
          </>
        ) : (
          <>
            <p className="text-lg font-semibold">{t('Browsing as a guest', 'Bisita ka ngayon')}</p>
            <p className="mt-1 text-sm text-muted">{t('Log in to request documents, send reports and join the chats.', 'Mag-log in para humiling ng dokumento, mag-report at sumali sa chats.')}</p>
            <div className="mt-3 flex gap-2">
              <Link to="/login" className="btn-primary">{t('Log in', 'Mag-log in')}</Link>
              <Link to="/signup" className="btn-secondary">{t('Create an account', 'Gumawa ng account')}</Link>
            </div>
          </>
        )}
      </div>
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <span className="font-semibold">{t('Language', 'Wika')}</span>
        <LanguageToggle />
      </div>
      <InstallButton className="btn-secondary w-full" />
      <ul className="card divide-y divide-line p-0 sm:p-0">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="flex min-h-12 items-center justify-between px-4 hover:bg-brand-soft">
              <span>{label}</span>
              <span aria-hidden className="text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
      {session && (
        <button className="btn-secondary w-full" onClick={async () => { await signOut(); navigate('/'); }}>
          {t('Log out', 'Mag-log out')}
        </button>
      )}
    </div>
  );
}
