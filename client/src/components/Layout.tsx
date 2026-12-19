import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useLang, LanguageToggle } from '../lib/i18n';
import { NotificationBell } from './NotificationBell';
import { EmergencyBanner } from './EmergencyBanner';
import { OfflineBanner } from './OfflineBanner';
import { useOfficeGroups } from '../lib/officeTools';
import { badgeText, useBadges } from '../lib/badges';
import { inAppBrowser, platform, promptInstall, useInstall } from '../lib/install';

// Line icons from the Barangay Libertad UI design.
const paths: Record<string, ReactNode> = {
  home: <><path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 21v-7h6v7" /></>,
  news: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 8h10M7 12h10M7 16h6" /></>,
  users: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M17 13a5 5 0 0 1 4 5v2" /></>,
  chat: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5A9 9 0 0 1 8 19l-5 2 1.5-5A8.5 8.5 0 1 1 21 11.5z" />,
  file: <path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6" />,
  flag: <path d="M5 21V4m0 1c5-4 9 4 14 0v10c-5 4-9-4-14 0" />,
  gift: <><rect x="4" y="10" width="16" height="11" rx="1" /><path d="M3 7h18v4H3zM12 7v14M12 7C5-1 3 6 8 7m4 0c7-8 9-1 4 0" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  chart: <path d="M5 20V10M10 20V4M15 20v-7M20 20v-11" />,
  shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z" /><path d="m9 12 2 2 4-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1l1.6-1.2-1.6-2.7-1.9.7a8 8 0 0 0-1.7-1L15 4H9l-.3 2.8a8 8 0 0 0-1.7 1l-1.9-.7-1.6 2.7L5.1 11a7 7 0 0 0 0 2l-1.6 1.2 1.6 2.7 1.9-.7a8 8 0 0 0 1.7 1L9 20h6l.3-2.8a8 8 0 0 0 1.7-1l1.9.7 1.6-2.7L18.9 13a7 7 0 0 0 .1-1z" /></>,
  leaf: <path d="M4 20c7 0 14-5 16-16C9 4 4 11 4 20zm0 0 9-9" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  inbox: <path d="M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z" />,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" />,
};

export function Icon({ name, className = 'h-[18px] w-[18px]' }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {paths[name] ?? paths.home}
    </svg>
  );
}

const sideLink = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-10 items-center gap-3 rounded-xl px-3 text-[0.82rem] font-semibold transition duration-150 ${
    isActive ? 'bg-[#f3f5f4] text-[#122f43] shadow-[inset_3px_0_#b99a64]' : 'text-[#c5d1d8] hover:bg-[#203c50] hover:text-white'
  }`;


/** "Install app" button when the browser allows it (Android Chrome, desktop Chrome and Edge). */
export function InstallButton({ className = 'btn-secondary' }: { className?: string }) {
  const { t } = useLang();
  const { installed } = useInstall();
  const [help, setHelp] = useState(false);
  if (installed) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={async () => {
          if (!(await promptInstall())) setHelp(true);
        }}
      >
        {t('Install app', 'I-install ang app')}
      </button>
      {help && <InstallHelp onClose={() => setHelp(false)} />}
    </>
  );
}

/** Shown when the browser gives no install prompt: how to add the site to the home screen by hand. */
function InstallHelp({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const p = platform();
  const steps: string[] = inAppBrowser()
    ? [
        t('This page is open inside Facebook or Messenger, which cannot install apps.', 'Nakabukas ito sa loob ng Facebook o Messenger, na hindi makakapag-install ng app.'),
        t('Tap the ⋯ menu and choose "Open in browser" (Chrome or Safari).', 'I-tap ang ⋯ menu at piliin ang "Open in browser" (Chrome o Safari).'),
        t('Then tap Install app again.', 'Pagkatapos, i-tap muli ang Install app.'),
      ]
    : p === 'ios'
      ? [
          t('Open this website in Safari.', 'Buksan ang website na ito sa Safari.'),
          t('Tap the Share button (the square with an arrow pointing up).', 'I-tap ang Share (ang kahon na may arrow pataas).'),
          t('Scroll down and tap "Add to Home Screen", then "Add".', 'Mag-scroll pababa at i-tap ang "Add to Home Screen", saka "Add".'),
        ]
      : p === 'android'
        ? [
            t('Open this website in Chrome.', 'Buksan ang website na ito sa Chrome.'),
            t('Tap the ⋮ menu at the top right.', 'I-tap ang ⋮ menu sa kanang itaas.'),
            t('Tap "Install app" or "Add to Home screen", then "Install".', 'I-tap ang "Install app" o "Add to Home screen", saka "Install".'),
          ]
        : [
            t('Use Chrome or Microsoft Edge.', 'Gumamit ng Chrome o Microsoft Edge.'),
            t('Click the install icon at the right end of the address bar (a screen with a down arrow).', 'I-click ang install icon sa dulo ng address bar (screen na may arrow pababa).'),
            t('Or open the ⋮ menu, then "Cast, save and share", then "Install page as app".', 'O buksan ang ⋮ menu, "Cast, save and share", saka "Install page as app".'),
          ];
  return (
    <div className="fixed inset-0 z-[80] grid place-items-end bg-black/50 p-3 sm:place-items-center" role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-surface p-5 text-left text-ink shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <img src="/icon-192.png" alt="" className="h-12 w-12 rounded-xl" />
          <div>
            <h2 id="install-title" className="text-lg font-bold">{t('Install Barangay Libertad', 'I-install ang Barangay Libertad')}</h2>
            <p className="text-xs text-muted">{t('Opens like an app, from your home screen.', 'Bubukas na parang app, mula sa home screen.')}</p>
          </div>
        </div>
        <ol className="mt-4 space-y-2.5 text-sm">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-white">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <button type="button" className="btn-primary mt-5 w-full" onClick={onClose}>{t('OK', 'Sige')}</button>
      </div>
    </div>
  );
}

/** Page name for the top bar breadcrumb, by path prefix (longest first). */
function useCrumb() {
  const { t } = useLang();
  const { pathname } = useLocation();
  const names: [string, string][] = [
    ['/admin/funds', t('Payments and funds', 'Bayarin at pondo')],
    ['/admin/team', t('Team and roles', 'Team at mga tungkulin')],
    ['/admin/population', t('Population', 'Populasyon')],
    ['/admin', t('Office workspace', 'Workspace ng opisina')],
    ['/services', t('Services', 'Mga serbisyo')],
    ['/requests', t('Document requests', 'Mga hiling na dokumento')],
    ['/reports', t('Resident reports', 'Mga ulat ng residente')],
    ['/programs', t('Programs & distributions', 'Mga programa at ayuda')],
    ['/contact', t('My messages', 'Aking mga mensahe')],
    ['/transparency', t('Transparency board', 'Transparency board')],
    ['/community', t('Community', 'Komunidad')],
    ['/officials', t('Officials directory', 'Talaan ng mga opisyal')],
    ['/chats', t('Community chats', 'Mga chat')],
    ['/posts', t('Announcements', 'Mga anunsyo')],
    ['/announcements', t('Announcements', 'Mga anunsyo')],
    ['/about', t('About', 'Tungkol sa amin')],
    ['/settings', 'Settings'],
    ['/account', t('Account', 'Account')],
    ['/notifications', t('Notifications', 'Mga abiso')],
    ['/search', t('Search', 'Maghanap')],
    ['/help', t('Get help', 'Humingi ng tulong')],
  ];
  if (pathname === '/') return 'Home';
  return names.find(([p]) => pathname.startsWith(p))?.[1] ?? '';
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { session, me, isAdmin, isOffice, bootstrap, signOut } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const s = bootstrap?.settings;
  const heading = (label: string) => <p className="mx-3 mb-2 mt-6 text-[0.62rem] font-bold uppercase tracking-[0.16em] text-[#899cab]">{label}</p>;
  const link = (to: string, icon: string, label: string, end = false) => (
    <NavLink key={to} to={to} end={end} className={sideLink} onClick={onNavigate}>
      <Icon name={icon} className="h-[17px] w-[17px]" />
      <span>{label}</span>
    </NavLink>
  );
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-[#223e54] px-1.5 pb-6">
        <img src="/favicon.svg" alt="" width="44" height="44" className="h-11 w-11 shrink-0 rounded-full bg-white shadow-[0_0_0_2px_#a28759]" />
        <span className="min-w-0">
          <strong className="block truncate font-[family-name:var(--font-display)] text-[0.9rem] tracking-tight text-white">{s?.barangay_name ?? 'Barangay Libertad'}</strong>
          <small className="block truncate text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#a7b6bd]">{[s?.municipality, s?.province].filter(Boolean).join(', ') || 'Community portal'}</small>
        </span>
      </div>
      {isOffice ? (
        <>
          {/* Office logins are not residents: their work first, then the public pages. No resident-only services. */}
          {heading(t('Office workspace', 'Opisina'))}
          <nav aria-label={t('Office workspace', 'Opisina')} className="grid gap-0.5">
            {link('/admin', 'grid', t('Office dashboard', 'Dashboard ng opisina'), true)}
            <OfficeGroupsNav onNavigate={onNavigate} />
            {link('/settings', 'settings', t('Account settings', 'Setting ng account'))}
          </nav>
          {heading(t('Public pages', 'Pampublikong pahina'))}
          <nav aria-label={t('Public pages', 'Pampublikong pahina')} className="grid gap-0.5">
            {link('/', 'home', 'Home', true)}
            {link('/announcements', 'news', t('Announcements', 'Mga anunsyo'))}
            {link('/officials', 'users', t('Officials directory', 'Talaan ng mga opisyal'))}
            {link('/transparency', 'grid', t('Transparency board', 'Transparency board'))}
            {link('/community', 'leaf', t('Community', 'Komunidad'))}
            {link('/about', 'shield', t('About', 'Tungkol sa amin'))}
          </nav>
        </>
      ) : (
        <>
          {heading(t('Community', 'Komunidad'))}
          <nav aria-label={t('Community', 'Komunidad')} className="grid gap-0.5">
            {link('/', 'home', 'Home', true)}
            {link('/announcements', 'news', t('Announcements', 'Mga anunsyo'))}
            {link('/officials', 'users', t('Officials directory', 'Talaan ng mga opisyal'))}
            {link('/chats', 'chat', t('Community chats', 'Mga chat'))}
            {link('/services', 'file', t('Document requests', 'Mga hiling na dokumento'))}
            {link('/reports', 'flag', t('Resident reports', 'Mga ulat ng residente'))}
            {link('/programs', 'gift', t('Programs & distributions', 'Mga programa at ayuda'))}
            {link('/contact', 'chat', t('My messages', 'Aking mga mensahe'))}
            {link('/transparency', 'grid', t('Transparency board', 'Transparency board'))}
            {link('/community', 'leaf', t('Community', 'Komunidad'))}
            {link('/about', 'shield', t('About', 'Tungkol sa amin'))}
          </nav>
          {heading('Workspace')}
          <nav aria-label="Workspace" className="grid gap-0.5">
            {isAdmin && link('/admin', 'grid', t('Office dashboard', 'Dashboard ng opisina'), true)}
            {isAdmin && <OfficeGroupsNav onNavigate={onNavigate} />}
            {!isAdmin && (me?.memberOffices.length ?? 0) > 0 && link('/admin/inbox', 'inbox', 'Inbox')}
            {me?.profile && link('/settings', 'settings', 'Settings')}
            {link('/help', 'heart', t('Get help now', 'Humingi ng tulong'))}
          </nav>
        </>
      )}
      <div className="mt-4 grid gap-2 md:hidden">
        <LanguageToggle className="w-full justify-center" />
        {session ? (
          <button type="button" className="btn-secondary w-full" onClick={async () => { await signOut(); onNavigate(); navigate('/'); }}>{t('Log out', 'Mag-log out')}</button>
        ) : (
          <NavLink to="/login" className="btn-primary w-full" onClick={onNavigate}>{t('Log in', 'Mag-log in')}</NavLink>
        )}
        <InstallButton className="btn-secondary w-full" />
      </div>
      <div className="mt-auto pt-4">
        <div className="rounded-xl border border-[#315063] bg-[#18364a] p-3.5 text-[0.72rem] leading-relaxed text-[#cfdae0]">
          <strong className="mb-0.5 block text-[0.78rem] text-white">{t('Public service, made accessible', 'Serbisyong publiko, abot-kamay')}</strong>
          {t('Information and services for every resident.', 'Impormasyon at serbisyo para sa bawat residente.')}
        </div>
        <p className="flex items-center gap-2 px-1 pt-4 text-[0.72rem] text-[#a5b9c4]"><Icon name="shield" className="h-4 w-4" /> {t('Privacy-minded by design', 'Inuuna ang privacy')}</p>
      </div>
    </>
  );
}

function MobileTab({ to, icon, label, end }: { to: string; icon: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `grid min-h-16 flex-1 place-content-center justify-items-center gap-0.5 text-[0.62rem] font-semibold ${isActive ? 'text-[#1a455d]' : 'text-[#7c8f99]'}`}>
      <Icon name={icon} className="h-5 w-5" />
      <span>{label}</span>
    </NavLink>
  );
}

export function Layout() {
  const { session, me, isAdmin, isOffice, signOut, bootstrap } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const crumb = useCrumb();
  const [open, setOpen] = useState(false);
  const s = bootstrap?.settings;
  const name = s?.barangay_name ?? 'Barangay Libertad';
  const place = [s?.municipality, s?.province].filter(Boolean).join(', ');
  const verified = me?.profile?.status === 'verified';
  const initials = (me?.profile?.full_name ?? '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-surface focus:p-2">
        {t('Skip to content', 'Lumaktaw sa nilalaman')}
      </a>

      {open && <div className="fixed inset-0 z-40 bg-[rgba(11,34,28,0.45)] md:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <aside
        aria-label={t('Navigation', 'Nabigasyon')}
        className={`fixed inset-y-0 left-0 z-50 flex w-[244px] flex-col sidebar-scroll overflow-y-auto overscroll-contain border-r border-[#223e54] bg-navy px-[14px] py-7 text-white transition-transform md:translate-x-0 lg:w-[244px] md:w-[210px] print:hidden ${open ? 'translate-x-0 shadow-2xl' : '-translate-x-[105%]'}`}
      >
        <button type="button" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg bg-[#203c50] text-xl text-white md:hidden" onClick={() => setOpen(false)} aria-label={t('Close navigation', 'Isara')}>×</button>
        <Sidebar onNavigate={() => setOpen(false)} />
      </aside>

      <div className="md:ml-[210px] lg:ml-[244px] print:ml-0">
        <div className="bg-[#0b1d2e] text-[0.7rem] text-[#b9c7cf] print:hidden">
          <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-1.5 md:px-6 lg:px-9">
            <svg aria-hidden viewBox="0 0 18 12" className="h-3 w-[18px] shrink-0 rounded-[2px] ring-1 ring-white/20"><rect width="18" height="6" fill="#0038a8" /><rect y="6" width="18" height="6" fill="#ce1126" /><path d="M0 0 10.4 6 0 12z" fill="#fff" /><circle cx="3.6" cy="6" r="1.3" fill="#fcd116" /></svg>
            <span className="truncate"><b className="font-semibold text-white">{t('Republic of the Philippines', 'Republika ng Pilipinas')}</b><span className="hidden sm:inline"> · {t('Official website of', 'Opisyal na website ng')} {name}</span></span>
            <span className="ml-auto hidden items-center gap-4 lg:flex">
              {s?.office_hours && <span>{t('Office hours', 'Oras ng opisina')}: {s.office_hours}</span>}
              {s?.office_hotline && <span>{t('Hotline', 'Hotline')}: <b className="text-white">{s.office_hotline}</b></span>}
              <a href="https://www.gov.ph" target="_blank" rel="noreferrer" className="hover:text-white">GOV.PH</a>
            </span>
          </div>
        </div>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[#e3e9ec] bg-white/90 px-4 shadow-[0_1px_0_rgba(16,38,60,0.04),0_8px_24px_-12px_rgba(16,38,60,0.18)] backdrop-blur-md md:h-[73px] md:px-6 lg:px-9 print:hidden">
          <button type="button" className="grid h-10 w-10 place-items-center rounded-full border border-[#dfe6ea] bg-surface text-[#33505f] shadow-sm transition hover:-translate-y-px hover:border-[#c9d4da] hover:shadow md:hidden" onClick={() => setOpen(true)} aria-label={t('Open navigation', 'Buksan ang menu')} aria-expanded={open}>
            <Icon name="menu" />
          </button>
          <p className="hidden flex-1 truncate text-xs text-[#6b7f8a] md:block">
            {t('Community portal', 'Community portal')} &nbsp;/&nbsp; <b className="font-semibold text-[#284655]">{crumb}</b>
          </p>
          <p className="flex-1 truncate font-[family-name:var(--font-display)] font-bold md:hidden">{crumb || name}</p>
          <div className="flex items-center gap-2">
            <InstallButton className="btn-secondary hidden lg:inline-flex" />
            <LanguageToggle className="hidden sm:inline-flex" />
            <NavLink to="/search" className="grid h-10 w-10 place-items-center rounded-full border border-[#dfe6ea] bg-surface text-[#33505f] shadow-sm transition hover:-translate-y-px hover:border-[#c9d4da] hover:shadow hover:bg-brand-soft" aria-label={t('Search', 'Maghanap')}>
              <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" strokeLinecap="round" /></svg>
            </NavLink>
            <NotificationBell />
            {session ? (
              <div className="hidden items-center gap-2 md:flex">
                <NavLink to={me?.profile ? '/settings' : '/onboarding'} className="flex items-center gap-2 text-left">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#e3e9ee] to-[#cfdbe3] text-xs font-extrabold text-[#183c56] ring-2 ring-white shadow-sm">{initials || <Icon name="user" className="h-4 w-4" />}</span>
                  <span className="hidden leading-tight lg:block">
                    <span className="block max-w-36 truncate text-sm font-semibold text-[#152a3c]">{me?.profile?.full_name ?? me?.user.email}</span>
                    <small className="block text-[0.65rem] text-[#6b7f8a]">{isOffice ? t('Office account', 'Account ng opisina') : isAdmin ? t('Official', 'Opisyal') : verified ? t('Verified resident', 'Beripikadong residente') : t('Pending verification', 'Hinihintay ang beripikasyon')}</small>
                  </span>
                </NavLink>
                <button className="btn-secondary min-h-10 rounded-full px-4" onClick={async () => { await signOut(); navigate('/login'); }}>{t('Log out', 'Mag-log out')}</button>
              </div>
            ) : (
              <>
                <NavLink to="/login" className="btn-secondary hidden min-h-10 rounded-full px-4 sm:inline-flex">{t('Sign in / Register', 'Mag-sign in / Magparehistro')}</NavLink>
                <NavLink to="/login" className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#e3e9ee] to-[#cfdbe3] text-[#183c56] ring-2 ring-white shadow-sm sm:hidden" aria-label={t('Sign in', 'Mag-sign in')}><Icon name="user" className="h-[18px] w-[18px]" /></NavLink>
              </>
            )}
          </div>
        </header>

        <OfflineBanner />
        <InstallBanner />
        <EmergencyBanner />
        {!session && (
          <div className="mx-auto max-w-[1600px] px-4 pt-5 md:px-6 lg:px-9 print:hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-[#dbe3e7] border-l-4 border-l-[#b99a64] bg-gradient-to-r from-[#f6f9fa] to-white px-4 py-3.5 shadow-[0_2px_10px_rgba(13,35,52,0.04)] sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#f3ecdf] text-[#896a32]"><Icon name="shield" className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[0.88rem] font-bold text-ink">{t('Public access · No login required', 'Bukas sa publiko · Hindi kailangang mag-login')}</p>
                <p className="mt-0.5 text-[0.78rem] text-muted">{t('Browse public announcements, officials and transparency records. Sign in and verify to use resident services.', 'Tingnan ang mga anunsyo, opisyal at rekord ng transparency. Mag-sign in at magpa-verify para sa mga serbisyo.')}</p>
              </div>
              <NavLink to="/login" className="btn-secondary min-h-10 w-full rounded-full px-5 sm:w-auto">{t('Sign in / Register', 'Mag-sign in / Magparehistro')}</NavLink>
            </div>
          </div>
        )}

        <main id="main" className="mx-auto w-full min-w-0 max-w-[1600px] overflow-x-clip px-4 pb-28 pt-6 md:px-6 md:pb-16 md:pt-8 lg:px-9">
          <div key={pathname} className="page-in"><Outlet /></div>
        </main>

        <footer className="mt-10 bg-footer text-[#c3d2d8] print:hidden">
          <div className="mx-auto grid max-w-[1600px] gap-8 px-5 py-9 pb-24 sm:grid-cols-2 md:pb-8 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr] lg:px-9">
            <div>
              <div className="mb-3.5 flex items-center gap-3">
                <span className="grid h-[38px] w-[38px] place-items-center rounded-[13px] border border-[#a28759] text-[#d5bd8f]"><Icon name="home" className="h-5 w-5" /></span>
                <span>
                  <strong className="block font-[family-name:var(--font-display)] text-[0.9rem] text-white">{name}</strong>
                  {place && <small className="block text-[0.65rem] uppercase tracking-[0.1em] text-[#8fa3ad]">{place}</small>}
                </span>
              </div>
              <p className="text-[0.78rem] leading-relaxed text-[#9db0b9]">
                {t('Public information is open to everyone; resident services are for verified accounts.', 'Bukas sa lahat ang pampublikong impormasyon; para sa mga beripikadong account ang mga serbisyo ng residente.')}
              </p>
              {s?.office_hours && <p className="mt-2 text-[0.78rem] text-[#9db0b9]">{s.office_hours}</p>}
              {s?.office_hotline && <p className="text-[0.78rem] text-[#9db0b9]">Hotline: {s.office_hotline}</p>}
            </div>
            {[
              { h: 'Portal', items: [['/', 'Home'], ['/officials', t('Officials directory', 'Talaan ng mga opisyal')], ['/transparency', t('Transparency board', 'Badyet at mga rekord')], ['/community', t('Community', 'Komunidad')]] },
              { h: t('Services', 'Mga serbisyo'), items: [['/services', t('Document requests', 'Mga hiling na dokumento')], ['/reports/new', t('Resident reports', 'Mga ulat ng residente')], ['/programs', t('Programs & distributions', 'Mga programa at ayuda')], ['/services#fees', t('Fees: paid and free', 'Bayarin at libre')]] },
              { h: t('Help & privacy', 'Tulong at privacy'), items: [['/help', t('Get help now', 'Humingi ng tulong')], ['/privacy', t('Privacy notice (RA 10173)', 'Abiso sa privacy (RA 10173)')], ['/rules', t('Community rules', 'Mga patakaran')]] },
            ].map((col) => (
              <div key={col.h}>
                <h3 className="mb-3 text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#93a7b0]">{col.h}</h3>
                <ul className="space-y-1.5 text-[0.8rem]">
                  {col.items.map(([to, label]) => <li key={to}><NavLink to={to} className="hover:text-white">{label}</NavLink></li>)}
                </ul>
              </div>
            ))}
          </div>
          <div className="border-t border-[#234052]">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 pb-20 text-[0.68rem] text-[#8ba0aa] md:pb-4 lg:px-9">
              <p>© {new Date().getFullYear()} {name}. {t('All rights reserved.', 'Nakalaan ang lahat ng karapatan.')}</p>
              <p>{t('Republic of the Philippines', 'Republika ng Pilipinas')}</p>
              <nav aria-label={t('Government links', 'Mga link ng gobyerno')} className="flex flex-wrap gap-x-4 gap-y-1 md:ml-auto">
                <a href="https://www.gov.ph" target="_blank" rel="noreferrer" className="hover:text-white">GOV.PH</a>
                <a href="https://www.officialgazette.gov.ph" target="_blank" rel="noreferrer" className="hover:text-white">Official Gazette</a>
                <a href="https://www.foi.gov.ph" target="_blank" rel="noreferrer" className="hover:text-white">Freedom of Information</a>
                <a href="https://privacy.gov.ph" target="_blank" rel="noreferrer" className="hover:text-white">{t('Data Privacy Act (RA 10173)', 'Data Privacy Act (RA 10173)')}</a>
              </nav>
            </div>
          </div>
        </footer>
      </div>

      <nav aria-label={t('Quick navigation', 'Mabilis na nabigasyon')} className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        <MobileTab to="/" end icon="home" label="Home" />
        <MobileTab to="/announcements" icon="news" label={t('Updates', 'Balita')} />
        {isOffice ? (
          <>
            <MobileTab to="/admin" icon="grid" label={t('Dashboard', 'Dashboard')} />
            <MobileTab to="/admin/population" icon="chart" label={t('Population', 'Populasyon')} />
          </>
        ) : (
          <>
            <MobileTab to="/services" icon="file" label={t('Services', 'Serbisyo')} />
            <MobileTab to="/chats" icon="chat" label="Chats" />
          </>
        )}
        <MobileTab to="/officials" icon="users" label={t('Officials', 'Opisyal')} />
      </nav>
    </div>
  );
}

/** Phones: a slim, dismissible prompt to install the app (the header has no room for the button). */
function InstallBanner() {
  const { t } = useLang();
  const { installed } = useInstall();
  const [hidden, setHidden] = useState(() => localStorage.getItem('brgy-install-dismissed') === '1');
  if (installed || hidden) return null;
  return (
    <div className="flex items-center gap-3 border-b border-line bg-brand-soft px-4 py-2.5 md:hidden print:hidden">
      <img src="/icon-192.png" alt="" className="h-9 w-9 shrink-0 rounded-lg" />
      <p className="min-w-0 flex-1 text-xs leading-snug">
        <strong className="block text-sm">{t('Get the app', 'Kunin ang app')}</strong>
        {t('Install it on your phone, free.', 'I-install sa iyong phone, libre.')}
      </p>
      <InstallButton className="btn-primary min-h-9 shrink-0 px-3 text-xs" />
      <button
        type="button"
        aria-label={t('Close', 'Isara')}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-white"
        onClick={() => { localStorage.setItem('brgy-install-dismissed', '1'); setHidden(true); }}
      >
        ✕
      </button>
    </div>
  );
}

/** Office tools in the sidebar, in the same groups as the dashboard. Each group folds; the one holding the open page starts open. */
function OfficeGroupsNav({ onNavigate }: { onNavigate: () => void }) {
  const groups = useOfficeGroups();
  const badges = useBadges();
  const { pathname } = useLocation();
  const current = groups.find((g) => g.tools.some((x) => pathname === x.to || pathname.startsWith(x.to + '/')))?.key ?? null;
  const [open, setOpen] = useState<Set<string>>(() => new Set(current ? [current] : []));
  useEffect(() => {
    if (current) setOpen((o) => (o.has(current) ? o : new Set(o).add(current)));
  }, [current]);
  return (
    <div className="grid gap-0.5">
      {groups.map((g) => {
        const isOpen = open.has(g.key);
        return (
          <div key={g.key}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
              className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[0.86rem] font-semibold transition hover:bg-white/5 ${current === g.key ? 'text-white' : 'text-[#cfdae0]'}`}
            >
              <Icon name={g.icon} className="h-[17px] w-[17px]" />
              <span className="flex-1">{g.title}</span>
              {!isOpen && (() => { const n = g.tools.reduce((sum, x) => sum + (badges[x.to] ?? 0), 0); return n > 0 ? <span className="min-w-5 rounded-full bg-danger px-1.5 text-center text-[0.68rem] font-bold leading-5 text-white" aria-label={`${n} waiting`}>{badgeText(n)}</span> : null; })()}
              <svg viewBox="0 0 24 24" className={`h-4 w-4 transition ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {isOpen && (
              <div className="mb-1 ml-[1.15rem] grid gap-0.5 border-l border-[#315063] pl-2.5">
                {g.tools.map((x) => (
                  <NavLink
                    key={x.to}
                    to={x.to}
                    end
                    onClick={onNavigate}
                    className={({ isActive }) => `block rounded-lg px-2.5 py-1.5 text-[0.8rem] transition ${isActive ? 'bg-white font-semibold text-[#10263c]' : 'text-[#b6c5cd] hover:bg-white/5 hover:text-white'}`}
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex items-center justify-between gap-2">
                          <span>{x.label}</span>
                          {(badges[x.to] ?? 0) > 0 && <span className="min-w-5 rounded-full bg-danger px-1.5 text-center text-[0.68rem] font-bold leading-5 text-white" aria-label={`${badges[x.to]} waiting`}>{badgeText(badges[x.to]!)}</span>}
                        </span>
                        <span className={`block text-[0.68rem] font-normal leading-snug ${isActive ? 'text-[#4b6475]' : 'text-[#7f97a6]'}`}>{x.sub}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
