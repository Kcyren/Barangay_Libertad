import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useLang, LanguageToggle } from '../lib/i18n';
import { NotificationBell } from './NotificationBell';
import { EmergencyBanner } from './EmergencyBanner';
import { OfflineBanner } from './OfflineBanner';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-lg px-3 text-[0.95rem] font-medium whitespace-nowrap transition ${
    isActive ? 'bg-brand-soft text-brand' : 'text-ink/80 hover:bg-brand-soft hover:text-ink'
  }`;

// Simple line icons for the phone tab bar.
const icon = {
  home: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-6h3v6h5V10" />,
  services: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
  community: <><path d="M4 20V10l8-6 8 6v10" /><path d="M9 20v-5h6v5" /></>,
  transparency: <path d="M5 20V10M10 20V4M15 20v-7M20 20v-11" />,
  chats: <path d="M5 5h14v10H9l-4 4z" />,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
};

function Tab({ to, label, children, end }: { to: string; label: string; children: ReactNode; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold ${isActive ? 'text-brand' : 'text-muted'}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
      <span>{label}</span>
    </NavLink>
  );
}

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** "Install app" button when the browser allows it (Android Chrome, desktop Chrome and Edge). */
export function InstallButton({ className = 'btn-secondary hidden sm:inline-flex' }: { className?: string }) {
  const { t } = useLang();
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    const onInstalled = () => setEvt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  if (!evt) return null;
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await evt.prompt();
        await evt.userChoice;
        setEvt(null);
      }}
    >
      {t('Install app', 'I-install ang app')}
    </button>
  );
}

export function Layout() {
  const { session, me, isAdmin, signOut, bootstrap } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const s = bootstrap?.settings;
  const name = s?.barangay_name ?? 'Barangay';
  const place = [s?.municipality, s?.province].filter(Boolean).join(', ');
  const verified = me?.profile?.status === 'verified';

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">
        {t('Skip to content', 'Lumaktaw sa nilalaman')}
      </a>
      <div aria-hidden className="flag-strip h-1.5" />
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
          <NavLink to="/" className="flex min-w-0 items-center gap-3">
            <img src="/favicon.svg" alt="" width={40} height={40} className="h-10 w-10 shrink-0" />
            <span className="min-w-0 leading-tight">
              <span className="block text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted">{t('Barangay portal', 'Portal ng barangay')}</span>
              <span className="block truncate text-lg font-bold text-ink">{name}</span>
            </span>
          </NavLink>
          <div className="flex items-center gap-2">
            <InstallButton />
            <LanguageToggle className="hidden sm:inline-flex" />
            <NavLink to="/search" className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-surface hover:bg-brand-soft" aria-label={t('Search', 'Maghanap')}>
              <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" strokeLinecap="round" /></svg>
            </NavLink>
            <NotificationBell />
            {session ? (
              <button
                className="btn-secondary hidden md:inline-flex"
                onClick={async () => {
                  await signOut();
                  navigate('/login');
                }}
              >
                {t('Log out', 'Mag-log out')}
              </button>
            ) : (
              <NavLink to="/login" className="btn-primary hidden sm:inline-flex">
                {t('Log in', 'Mag-log in')}
              </NavLink>
            )}
          </div>
        </div>
        <nav aria-label="Main" className="mx-auto hidden max-w-6xl gap-1 overflow-x-auto px-3 pb-2 md:flex">
          <NavLink to="/" end className={linkClass}>Home</NavLink>
          <NavLink to="/services" className={linkClass}>{t('Services', 'Mga Serbisyo')}</NavLink>
          <NavLink to="/transparency" className={linkClass}>Transparency</NavLink>
          <NavLink to="/community" className={linkClass}>{t('Community', 'Komunidad')}</NavLink>
          <NavLink to="/officials" className={linkClass}>{t('Officials', 'Mga Opisyal')}</NavLink>
          {verified && <NavLink to="/chats" className={linkClass}>Chats</NavLink>}
          {me?.profile && <NavLink to="/settings" className={linkClass}>Settings</NavLink>}
          {!isAdmin && (me?.memberOffices.length ?? 0) > 0 && <NavLink to="/admin/inbox" className={linkClass}>Inbox</NavLink>}
          {isAdmin && <NavLink to="/admin" className={linkClass}>Admin</NavLink>}
        </nav>
      </header>
      <OfflineBanner />
      <EmergencyBanner />
      {!session && (
        <div className="border-b border-line bg-brand-soft">
          <p className="mx-auto max-w-6xl px-4 py-2 text-sm">
            {t('You are browsing as a guest. ', 'Nagba-browse ka bilang bisita. ')}
            <NavLink to="/signup" className="font-semibold text-brand underline">{t('Create an account', 'Gumawa ng account')}</NavLink>
            {t(' only when you want to request a document, send a report or join the chats.', ' kapag gusto mo nang humiling ng dokumento, mag-report, o sumali sa chats.')}
          </p>
        </div>
      )}
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:pb-10">
        <Outlet />
      </main>
      <footer className="hidden border-t border-line bg-surface md:block">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm md:grid-cols-4">
          <div>
            <p className="font-bold">{name}</p>
            {place && <p className="text-muted">{place}</p>}
            {s?.office_hours && <p className="mt-2 text-muted">{s.office_hours}</p>}
            {s?.office_hotline && <p className="text-muted">Hotline: {s.office_hotline}</p>}
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{t('Services', 'Mga Serbisyo')}</p>
            <ul className="space-y-1">
              <li><NavLink to="/services" className="hover:underline">{t('Request a document', 'Humiling ng dokumento')}</NavLink></li>
              <li><NavLink to="/services#fees" className="hover:underline">{t('Fees: paid and free', 'Mga bayarin at libre')}</NavLink></li>
              <li><NavLink to="/help" className="hover:underline">{t('Get help now', 'Humingi ng tulong')}</NavLink></li>
            </ul>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Transparency</p>
            <ul className="space-y-1">
              <li><NavLink to="/transparency" className="hover:underline">{t('Where the money goes', 'Saan napupunta ang pera')}</NavLink></li>
              <li><NavLink to="/community/projects" className="hover:underline">{t('Projects', 'Mga proyekto')}</NavLink></li>
              <li><NavLink to="/community/ordinances" className="hover:underline">{t('Ordinances', 'Mga ordinansa')}</NavLink></li>
            </ul>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{t('About', 'Tungkol')}</p>
            <ul className="space-y-1">
              <li><NavLink to="/officials" className="hover:underline">{t('Officials directory', 'Mga opisyal')}</NavLink></li>
              <li><NavLink to="/privacy" className="hover:underline">{t('Privacy notice', 'Abiso sa privacy')}</NavLink></li>
              <li><NavLink to="/rules" className="hover:underline">{t('Community rules', 'Mga patakaran')}</NavLink></li>
            </ul>
          </div>
        </div>
      </footer>

      {/* Phone tab bar, like a native app. */}
      <nav aria-label={t('Main', 'Pangunahin')} className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] md:hidden print:hidden">
        <Tab to="/" end label="Home">{icon.home}</Tab>
        <Tab to="/services" label={t('Services', 'Serbisyo')}>{icon.services}</Tab>
        <Tab to="/transparency" label={t('Funds', 'Pondo')}>{icon.transparency}</Tab>
        {verified ? <Tab to="/chats" label="Chats">{icon.chats}</Tab> : <Tab to="/community" label={t('Community', 'Komunidad')}>{icon.community}</Tab>}
        <Tab to="/account" label={session ? t('Account', 'Account') : t('More', 'Iba pa')}>{icon.account}</Tab>
      </nav>
    </div>
  );
}
