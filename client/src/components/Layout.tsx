import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useLang, LanguageToggle } from '../lib/i18n';
import { NotificationBell } from './NotificationBell';
import { EmergencyBanner } from './EmergencyBanner';
import { OfflineBanner } from './OfflineBanner';
import { useOfficeGroups, type OfficeTool } from '../lib/officeTools';
import { badgeText, useBadges } from '../lib/badges';
import { ROLE_LABELS, ROLE_LABELS_FIL } from '../lib/types';
import { useScrollReveal } from '../lib/scrollReveal';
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
  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-[0.9rem] font-medium transition duration-150 ${
    isActive ? 'bg-[#f3f5f4] text-[#11442c] shadow-[inset_3px_0_#b99a64]' : 'text-[#eef4f0] hover:bg-[#1f4a35] hover:text-white'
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
  const tools = useOfficeGroups().flatMap((g) => g.tools).sort((a, b) => b.to.length - a.to.length);
  const names: [string, string][] = [
    ...tools.map((x): [string, string] => [x.to, x.label]),
    ['/admin', t('Dashboard', 'Pangunahing pahina')],
    ['/services', t('Services', 'Mga serbisyo')],
    ['/requests', t('Document requests', 'Mga hiling na dokumento')],
    ['/reports', t('Resident reports', 'Mga ulat ng residente')],
    ['/programs', t('Programs & distributions', 'Mga programa at ayuda')],
    ['/contact', t('My messages', 'Aking mga mensahe')],
    ['/transparency', t('Transparency board', 'Bukas na talaan ng pondo')],
    ['/community', t('Community', 'Komunidad')],
    ['/officials', t('Officials directory', 'Talaan ng mga opisyal')],
    ['/chats', t('Community chats', 'Mga chat')],
    ['/appointments', t('Appointments', 'Mga appointment')],
    ['/community/lost-found', t('Lost and found', 'Nawala at napulot')],
    ['/community/minutes', t('Session minutes', 'Katitikan ng sesyon')],
    ['/posts', t('Announcements', 'Mga anunsyo')],
    ['/announcements', t('Announcements', 'Mga anunsyo')],
    ['/about', t('About', 'Tungkol sa amin')],
    ['/settings', t('My account', 'Aking account')],
    ['/account', t('Account', 'Account')],
    ['/notifications', t('Notifications', 'Mga abiso')],
    ['/search', t('Search', 'Maghanap')],
    ['/help-center', t('Help center', 'Sentro ng tulong')],
    ['/help', t('Get help', 'Humingi ng tulong')],
  ];
  if (pathname === '/') return t('Home', 'Simula');
  return names.find(([p]) => pathname.startsWith(p))?.[1] ?? '';
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { session, me, isAdmin, isOffice, bootstrap, signOut } = useAuth();
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const s = bootstrap?.settings;
  const heading = (label: string) => <p className="mx-3 mb-2 mt-6 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-[#d9b25f]">{label}</p>;
  const link = (to: string, icon: string, label: string, end = false) => (
    <NavLink key={to} to={to} end={end} className={sideLink} onClick={onNavigate}>
      <Icon name={icon} className="h-[17px] w-[17px]" />
      <span>{label}</span>
    </NavLink>
  );
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-[#21553d] px-1.5 pb-6">
        <img src="/favicon.svg" alt="" width="44" height="44" className="h-11 w-11 shrink-0 rounded-full bg-white shadow-[0_0_0_2px_#a28759]" />
        <span className="min-w-0">
          <strong className="block truncate font-[family-name:var(--font-display)] text-[0.9rem] tracking-tight text-white">{s?.barangay_name ?? 'Barangay Libertad'}</strong>
          <small className="block truncate text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#a6beb3]">{[s?.municipality, s?.province].filter(Boolean).join(', ') || 'Community portal'}</small>
        </span>
      </div>
      {isOffice ? (
        <>
          {/* Office logins are not residents: their work first, then the public pages. No resident-only services. */}
          <nav aria-label={t('Office work', 'Trabaho sa opisina')} className="mt-5 grid gap-0.5">
            {link('/admin', 'grid', t('Dashboard', 'Pangunahing pahina'), true)}
            <OfficeGroupsNav onNavigate={onNavigate} />
            {heading(t('My account', 'Aking account'))}
            {link('/settings', 'user', t('My account', 'Aking account'))}
          </nav>
          {heading(t('Public pages', 'Pampublikong pahina'))}
          <nav aria-label={t('Public pages', 'Pampublikong pahina')} className="grid gap-0.5">
            {link('/', 'home', t('Home', 'Simula'), true)}
            {link('/announcements', 'news', t('Announcements', 'Mga anunsyo'))}
            {link('/help-center', 'chat', t('Help center', 'Sentro ng tulong'))}
            {link('/officials', 'users', t('Officials directory', 'Talaan ng mga opisyal'))}
            {link('/transparency', 'grid', t('Transparency board', 'Bukas na talaan ng pondo'))}
            {link('/community', 'leaf', t('Community', 'Komunidad'))}
            {link('/health/medicines', 'heart', t('Medicines', 'Mga gamot'))}
            {link('/about', 'shield', t('About', 'Tungkol sa amin'))}
          </nav>
        </>
      ) : (
        <>
          {heading(t('Community', 'Komunidad'))}
          <nav aria-label={t('Community', 'Komunidad')} className="grid gap-0.5">
            {link('/', 'home', t('Home', 'Simula'), true)}
            {link('/announcements', 'news', t('Announcements', 'Mga anunsyo'))}
            {link('/help-center', 'chat', t('Help center', 'Sentro ng tulong'))}
            {link('/officials', 'users', t('Officials directory', 'Talaan ng mga opisyal'))}
            {link('/chats', 'chat', t('Community chats', 'Mga chat'))}
            {link('/services', 'file', t('Document requests', 'Mga hiling na dokumento'))}
            {link('/reports', 'flag', t('Resident reports', 'Mga ulat ng residente'))}
            {link('/programs', 'gift', t('Programs & distributions', 'Mga programa at ayuda'))}
            {link('/contact', 'chat', t('My messages', 'Aking mga mensahe'))}
            {link('/appointments', 'grid', t('Appointments', 'Mga appointment'))}
            {link('/community/lost-found', 'flag', t('Lost and found', 'Nawala at napulot'))}
            {link('/transparency', 'grid', t('Transparency board', 'Bukas na talaan ng pondo'))}
            {link('/community', 'leaf', t('Community', 'Komunidad'))}
            {link('/health/medicines', 'heart', t('Medicines', 'Mga gamot'))}
            {link('/about', 'shield', t('About', 'Tungkol sa amin'))}
          </nav>
          {heading(isAdmin ? t('Office work', 'Trabaho sa opisina') : t('My account', 'Aking account'))}
          <nav aria-label={t('Office work', 'Trabaho sa opisina')} className="grid gap-0.5">
            {isAdmin && link('/admin', 'grid', t('Dashboard', 'Pangunahing pahina'), true)}
            {isAdmin && <OfficeGroupsNav onNavigate={onNavigate} />}
            {!isAdmin && (me?.memberOffices.length ?? 0) > 0 && link('/admin/inbox', 'inbox', t('Messages', 'Mga mensahe'))}
            {me?.profile && link('/settings', 'user', t('My account', 'Aking account'))}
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
        {me?.profile && (
          <div className="mb-3 flex items-center gap-2.5 border-t border-[#21553d] pt-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#d9b25f] text-sm font-bold text-[#0f3d28]">
              {(me.profile.full_name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')}
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-[0.82rem] text-white">{me.profile.full_name}</strong>
              <small className="block truncate text-[0.7rem] text-[#d9b25f]">
                {me.roles.length > 0 ? me.roles.map((r) => (lang === 'fil' ? ROLE_LABELS_FIL : ROLE_LABELS)[r] ?? r).join(' · ') : t('Resident', 'Residente')}
              </small>
            </span>
            <button type="button" title={t('Log out', 'Mag-log out')} aria-label={t('Log out', 'Mag-log out')} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#cfe0d8] hover:bg-white/10 hover:text-white" onClick={async () => { await signOut(); onNavigate(); navigate('/'); }}>
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
            </button>
          </div>
        )}
        {!me?.profile && <div className="rounded-xl border border-[#30644c] bg-[#174b33] p-3.5 text-[0.72rem] leading-relaxed text-[#cfe0d8]">
          <strong className="mb-0.5 block text-[0.78rem] text-white">{t('Public service, made accessible', 'Serbisyong publiko, abot-kamay')}</strong>
          {t('Information and services for every resident.', 'Impormasyon at serbisyo para sa bawat residente.')}
        </div>}
        <p className="flex items-center gap-2 px-1 pt-4 text-[0.72rem] text-[#a4c5b6]"><Icon name="shield" className="h-4 w-4" /> {t('Privacy-minded by design', 'Inuuna ang privacy')}</p>
      </div>
    </>
  );
}

function MobileTab({ to, icon, label, end }: { to: string; icon: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `grid min-h-16 flex-1 place-content-center justify-items-center gap-0.5 text-[0.62rem] font-semibold ${isActive ? 'text-[#185f3e]' : 'text-[#7b9a8c]'}`}>
      <Icon name={icon} className="h-5 w-5" />
      <span>{label}</span>
    </NavLink>
  );
}


type MenuItem = { to: string; label: string; icon: string; sub?: string };
type MenuDef = { key: string; label: string; icon: string; items: MenuItem[] };

/** Desktop menu across the top: plain links as pills, groups as drop-down menus with waiting counts. Phones use the side menu instead. */
function TopNav() {
  const { me, isAdmin, isOffice } = useAuth();
  const { t } = useLang();
  const { pathname } = useLocation();
  const groups = useOfficeGroups();
  const badges = useBadges();
  const [openKey, setOpenKey] = useState<string | null>(null);
  // A menu near the right edge opens toward the left so it never runs off the screen.
  const [alignRight, setAlignRight] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => setOpenKey(null), [pathname]);
  useEffect(() => {
    if (!openKey) return;
    const onDown = (e: MouseEvent) => { if (!navRef.current?.contains(e.target as Node)) setOpenKey(null); };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenKey(null);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [openKey]);

  const count = (to: string) => badges[to] ?? 0;
  const pill = (active: boolean) =>
    `nav-pill flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 text-[0.85rem] font-semibold ${active ? 'bg-brand text-white shadow-[0_6px_16px_-8px_rgba(16,52,36,0.6)]' : 'text-ink hover:bg-brand-soft hover:text-brand'}`;
  const ic = 'hidden h-[17px] w-[17px] 2xl:block';
  const badge = (n: number, onDark = false) =>
    n > 0 ? <span className={`min-w-5 rounded-full px-1.5 text-center text-[0.68rem] font-bold leading-5 ${onDark ? 'bg-[#d9b25f] text-[#0f2a1e]' : 'bg-danger text-white'}`}>{badgeText(n)}</span> : null;
  const link = (to: string, icon: string, label: string, end = false) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => pill(isActive)}>
      {({ isActive }) => (<><Icon name={icon} className={ic} />{label}{badge(count(to), isActive)}</>)}
    </NavLink>
  );
  const menu = (m: MenuDef) => {
    const isOpen = openKey === m.key;
    const active = m.items.some((x) => pathname === x.to || pathname.startsWith(x.to + '/'));
    const total = m.items.reduce((n, x) => n + count(x.to), 0);
    return (
      <div key={m.key} className="relative shrink-0">
        <button type="button" aria-expanded={isOpen} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAlignRight(r.left > window.innerWidth / 2); setOpenKey(isOpen ? null : m.key); }} className={pill(active)}>
          <Icon name={m.icon} className={ic} />
          {m.label}
          {badge(total, active)}
          <svg viewBox="0 0 24 24" className={`h-4 w-4 transition ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {isOpen && (
          <div role="menu" className={`menu-pop absolute top-full ${alignRight ? 'right-0 origin-top-right' : 'left-0'} z-40 mt-2 w-[min(22rem,90vw)] rounded-2xl border border-line bg-surface p-2 shadow-[0_18px_40px_-12px_rgba(16,52,36,0.35)]`}>
            {m.items.map((x) => (
              <NavLink key={x.to} to={x.to} end role="menuitem" className={({ isActive }) => `flex items-start gap-3 rounded-xl px-3 py-2.5 transition ${isActive ? 'bg-brand-soft' : 'hover:bg-canvas'}`}>
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><Icon name={x.icon} className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">{x.label}{badge(count(x.to))}</span>
                  {x.sub && <span className="block text-xs leading-snug text-muted">{x.sub}</span>}
                </span>
              </NavLink>
            ))}
          </div>
        )}
      </div>
    );
  };

  const officeMenus: MenuDef[] = groups.map((g) => ({ key: g.key, label: g.title, icon: g.icon, items: g.tools }));
  // With many items the bar is spread edge to edge; with only a few they stay together, so every account looks tidy.
  const spread = (isOffice ? officeMenus.length + 2 : 11 + (isAdmin ? officeMenus.length + 1 : 0)) >= 9;
  const publicMore: MenuDef = {
    key: 'more',
    label: t('More', 'Iba pa'),
    icon: 'grid',
    items: [
      { to: '/transparency', icon: 'grid', label: t('Transparency board', 'Bukas na talaan ng pondo'), sub: t('Barangay money in and out', 'Pumasok at lumabas na pera ng barangay') },
      { to: '/community', icon: 'leaf', label: t('Community', 'Komunidad'), sub: t('Events, polls, jobs and volunteers', 'Event, botohan, trabaho at boluntaryo') },
      { to: '/health/medicines', icon: 'heart', label: t('Medicines', 'Mga gamot'), sub: t('What the health center has', 'Mayroon sa health center') },
      { to: '/about', icon: 'shield', label: t('About', 'Tungkol sa amin'), sub: t('The barangay and this website', 'Ang barangay at ang website na ito') },
      { to: '/help', icon: 'flag', label: t('Get help now', 'Humingi ng tulong'), sub: t('Emergency numbers', 'Numero sa emerhensiya') },
    ],
  };

  return (
    <nav ref={navRef} aria-label={t('Main menu', 'Pangunahing menu')} className="hidden border-t border-[#e3ece8] lg:block">
      <div className={`nav-row mx-auto flex max-w-[1600px] flex-wrap items-center gap-0.5 px-6 py-2 lg:px-9 ${spread ? 'justify-between' : 'gap-1.5 [&>:last-child]:ml-auto'}`}>
        {isOffice ? (
          <>
            {link('/admin', 'grid', t('Dashboard', 'Pangunahing pahina'), true)}
            {officeMenus.map(menu)}
            {menu({ ...publicMore, key: 'site', label: t('Website', 'Website'), items: [{ to: '/', icon: 'home', label: t('Home', 'Simula') }, { to: '/announcements', icon: 'news', label: t('Announcements', 'Mga anunsyo') }, { to: '/officials', icon: 'users', label: t('Officials directory', 'Talaan ng mga opisyal') }, ...publicMore.items] })}
          </>
        ) : (
          <>
            {link('/', 'home', t('Home', 'Simula'), true)}
            {link('/announcements', 'news', t('Announcements', 'Mga anunsyo'))}
            {link('/officials', 'users', t('Officials', 'Mga opisyal'))}
            {link('/services', 'file', t('Documents', 'Dokumento'))}
            {link('/reports', 'flag', t('Reports', 'Ulat'))}
            {link('/programs', 'gift', t('Programs', 'Programa'))}
            {link('/transparency', 'grid', t('Transparency', 'Transparency'))}
            {link('/community', 'leaf', t('Community', 'Komunidad'))}
            {link('/health/medicines', 'heart', t('Medicines', 'Mga gamot'))}
            {me?.profile ? (
              menu({ ...publicMore, items: [...([{ to: '/chats', icon: 'chat', label: t('Community chats', 'Mga chat'), sub: t('Group chats for your purok and groups', 'Mga group chat ng purok at grupo') }, { to: '/contact', icon: 'inbox', label: t('My messages', 'Aking mga mensahe'), sub: t('Messages with the barangay office', 'Mensahe sa opisina ng barangay') }, { to: '/appointments', icon: 'grid', label: t('Appointments', 'Mga appointment'), sub: t('Book a time at the health center or an office', 'Mag-book ng oras sa health center o opisina') }, { to: '/community/lost-found', icon: 'flag', label: t('Lost and found', 'Nawala at napulot'), sub: t('Lost items, pets and IDs', 'Nawalang gamit, alaga at ID') }] as typeof publicMore.items)
, ...publicMore.items.filter((x) => !['/transparency', '/community', '/health/medicines'].includes(x.to))] })
            ) : (
              <NavLink to="/help" className={({ isActive }) => `nav-pill flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-[0.85rem] font-semibold ${isActive ? 'border-danger bg-danger text-white' : 'border-danger/30 text-danger hover:bg-danger-soft'}`}><Icon name="flag" className="h-[17px] w-[17px]" />{t('Get help now', 'Humingi ng tulong')}</NavLink>
            )}
            {isAdmin && (
              <>
                <span aria-hidden className="mx-1 h-6 w-px bg-line" />
                {link('/admin', 'grid', t('Office', 'Opisina'), true)}
                {officeMenus.map(menu)}
              </>
            )}
          </>
        )}
      </div>
    </nav>
  );
}

export function Layout() {
  const { session, me, isAdmin, isOffice, signOut, bootstrap } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useScrollReveal(pathname);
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

      {open && <div className="fixed inset-0 z-40 bg-[rgba(11,34,28,0.45)] lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <aside
        aria-label={t('Navigation', 'Nabigasyon')}
        className={`fixed inset-y-0 left-0 z-50 flex w-[244px] flex-col sidebar-scroll overflow-y-auto overscroll-contain border-r border-[#21553d] bg-navy px-[14px] py-7 text-white transition-transform lg:hidden print:hidden ${open ? 'translate-x-0 shadow-2xl' : '-translate-x-[105%]'}`}
      >
        <button type="button" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg bg-[#1f513a] text-xl text-white" onClick={() => setOpen(false)} aria-label={t('Close navigation', 'Isara')}>×</button>
        <Sidebar onNavigate={() => setOpen(false)} />
      </aside>

      <div>
        <div className="bg-[#0a2117] text-[0.72rem] text-[#d6e6dc] print:hidden">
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
        <header className="sticky top-0 z-30 border-b border-[#e3ece8] bg-white/95 shadow-[0_1px_0_rgba(16,52,36,0.04),0_8px_24px_-12px_rgba(16,52,36,0.18)] backdrop-blur-md print:hidden">
          <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-3 px-4 md:h-[70px] md:px-6 lg:px-9">
          <button type="button" className="grid h-10 w-10 place-items-center rounded-full border border-[#dfeae5] bg-surface text-[#32604b] shadow-sm transition hover:-translate-y-px hover:border-[#c9dad2] hover:shadow lg:hidden" onClick={() => setOpen(true)} aria-label={t('Open navigation', 'Buksan ang menu')} aria-expanded={open}>
            <Icon name="menu" />
          </button>
          <NavLink to="/" className="hidden min-w-0 flex-1 items-center gap-3 lg:flex">
            <img src="/favicon.svg" alt="" width="44" height="44" className="h-11 w-11 shrink-0 rounded-full bg-white shadow-[0_0_0_2px_#b99a64]" />
            <span className="min-w-0">
              <strong className="block truncate font-[family-name:var(--font-display)] text-base text-ink">{name}</strong>
              <small className="block truncate text-[0.68rem] font-bold uppercase tracking-[0.12em] text-muted">{place || t('Community portal', 'Portal ng komunidad')}</small>
            </span>
          </NavLink>
          <p className="flex-1 truncate font-[family-name:var(--font-display)] font-bold lg:hidden">{crumb || name}</p>
          <div className="flex items-center gap-2">
            <InstallButton className="btn-secondary hidden lg:inline-flex" />
            <LanguageToggle className="hidden sm:inline-flex" />
            <NavLink to="/search" className="grid h-10 w-10 place-items-center rounded-full border border-[#dfeae5] bg-surface text-[#32604b] shadow-sm transition hover:-translate-y-px hover:border-[#c9dad2] hover:shadow hover:bg-brand-soft" aria-label={t('Search', 'Maghanap')}>
              <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" strokeLinecap="round" /></svg>
            </NavLink>
            <NavLink to="/help-center" title={t('Help center', 'Sentro ng tulong')} className="grid h-10 w-10 place-items-center rounded-full border border-[#dfeae5] bg-surface text-[15px] font-extrabold text-[#32604b] shadow-sm transition hover:-translate-y-px hover:border-[#c9dad2] hover:shadow hover:bg-brand-soft" aria-label={t('Help center', 'Sentro ng tulong')}>?</NavLink>
            <NotificationBell />
            {session ? (
              <div className="hidden items-center gap-2 md:flex">
                <NavLink to={me?.profile ? '/settings' : '/onboarding'} className="flex items-center gap-2 text-left">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#e3eee9] to-[#cfe3da] text-xs font-extrabold text-[#165839] ring-2 ring-white shadow-sm">{initials || <Icon name="user" className="h-4 w-4" />}</span>
                  <span className="hidden leading-tight lg:block">
                    <span className="block max-w-36 truncate text-sm font-semibold text-[#143d2a]">{me?.profile?.full_name ?? me?.user.email}</span>
                    <small className="block text-[0.65rem] text-[#6a8b7c]">{isOffice ? t('Office account', 'Account ng opisina') : isAdmin ? t('Official', 'Opisyal') : verified ? t('Verified resident', 'Beripikadong residente') : t('Pending verification', 'Hinihintay ang beripikasyon')}</small>
                  </span>
                </NavLink>
                <button className="btn-secondary min-h-10 rounded-full px-4" onClick={async () => { await signOut(); navigate('/login'); }}>{t('Log out', 'Mag-log out')}</button>
              </div>
            ) : (
              <>
                <NavLink to="/login" className="btn-secondary hidden min-h-10 rounded-full px-4 sm:inline-flex">{t('Sign in / Register', 'Mag-sign in / Magparehistro')}</NavLink>
                <NavLink to="/login" className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#e3eee9] to-[#cfe3da] text-[#165839] ring-2 ring-white shadow-sm sm:hidden" aria-label={t('Sign in', 'Mag-sign in')}><Icon name="user" className="h-[18px] w-[18px]" /></NavLink>
              </>
            )}
          </div>
          </div>
          <TopNav />
        </header>

        <OfflineBanner />
        <InstallBanner />
        <EmergencyBanner />
        {!session && (
          <div className="mx-auto max-w-[1600px] px-4 pt-5 md:px-6 lg:px-9 print:hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-[#dbe7e1] border-l-4 border-l-[#b99a64] bg-gradient-to-r from-[#f6faf8] to-white px-4 py-3.5 shadow-[0_2px_10px_rgba(16,52,36,0.04)] sm:px-5">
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

        <footer className="mt-10 bg-footer text-[#c2d9ce] print:hidden">
          <div className="mx-auto grid max-w-[1600px] gap-8 px-5 py-9 pb-24 sm:grid-cols-2 md:pb-8 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr] lg:px-9">
            <div>
              <div className="mb-3.5 flex items-center gap-3">
                <span className="grid h-[38px] w-[38px] place-items-center rounded-[13px] border border-[#a28759] text-[#d5bd8f]"><Icon name="home" className="h-5 w-5" /></span>
                <span>
                  <strong className="block font-[family-name:var(--font-display)] text-[0.9rem] text-white">{name}</strong>
                  {place && <small className="block text-[0.7rem] uppercase tracking-[0.1em] text-[#c9dcd1]">{place}</small>}
                </span>
              </div>
              <p className="text-[0.85rem] leading-relaxed text-[#d6e6dc]">
                {t('Public information is open to everyone; resident services are for verified accounts.', 'Bukas sa lahat ang pampublikong impormasyon; para sa mga beripikadong account ang mga serbisyo ng residente.')}
              </p>
              {s?.office_hours && <p className="mt-2 text-[0.85rem] text-[#d6e6dc]">{s.office_hours}</p>}
              {s?.office_hotline && <p className="text-[0.85rem] text-[#d6e6dc]">Hotline: {s.office_hotline}</p>}
            </div>
            {[
              { h: 'Portal', items: [['/', t('Home', 'Simula')], ['/officials', t('Officials directory', 'Talaan ng mga opisyal')], ['/transparency', t('Transparency board', 'Badyet at mga rekord')], ['/community', t('Community', 'Komunidad')], ['/about', t('About the barangay', 'Tungkol sa barangay')]] },
              { h: t('Services', 'Mga serbisyo'), items: [['/services', t('Document requests', 'Mga hiling na dokumento')], ['/reports/new', t('Resident reports', 'Mga ulat ng residente')], ['/programs', t('Programs & distributions', 'Mga programa at ayuda')], ['/services#fees', t('Fees: paid and free', 'Bayarin at libre')]] },
              { h: t('Help & privacy', 'Tulong at privacy'), items: [['/help-center', t('Help center', 'Sentro ng tulong')], ['/help', t('Get help now', 'Humingi ng tulong')], ['/privacy', t('Privacy notice (RA 10173)', 'Abiso sa privacy (RA 10173)')], ['/rules', t('Community rules', 'Mga patakaran')]] },
            ].map((col) => (
              <div key={col.h}>
                <h3 className="mb-3 text-[0.72rem] font-bold uppercase tracking-[0.14em] text-[#d9b25f]">{col.h}</h3>
                <ul className="space-y-2 text-[0.9rem] text-[#eef4f0]">
                  {col.items.map(([to, label]) => <li key={to}><NavLink to={to} className="hover:text-white">{label}</NavLink></li>)}
                </ul>
              </div>
            ))}
          </div>
          <div className="border-t border-[#22533c]">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 pb-20 text-[0.75rem] text-[#c9dcd1] md:pb-4 lg:px-9">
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

/** Office tools in the sidebar, like the dashboard: a "To do" list of tools with work waiting, then each group under a small heading. Short names only. */
function OfficeGroupsNav({ onNavigate }: { onNavigate: () => void }) {
  const groups = useOfficeGroups();
  const badges = useBadges();
  const { t } = useLang();
  const count = (to: string) => badges[to] ?? 0;
  const waiting = groups.flatMap((g) => g.tools).filter((x, i, all) => count(x.to) > 0 && all.findIndex((y) => y.to === x.to) === i);
  const item = (x: OfficeTool, keyPrefix: string) => (
    <NavLink key={keyPrefix + x.to} to={x.to} end title={x.sub} onClick={onNavigate} className={sideLink}>
      <Icon name={x.icon} className="h-[17px] w-[17px]" />
      <span className="flex-1">{x.label}</span>
      {count(x.to) > 0 && <span className="min-w-5 rounded-full bg-[#d9b25f] px-1.5 text-center text-[0.68rem] font-bold leading-5 text-[#0f3d28]" aria-label={t(`${count(x.to)} waiting`, `${count(x.to)} naghihintay`)}>{badgeText(count(x.to))}</span>}
    </NavLink>
  );
  const heading = (label: string) => <p className="mx-3 mb-1 mt-4 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-[#d9b25f]">{label}</p>;
  return (
    <>
      {waiting.length > 0 && (
        <>
          {heading(t('To do', 'Gagawin'))}
          {waiting.map((x) => item(x, 'todo'))}
        </>
      )}
      {groups.map((g) => (
        <div key={g.key} className="grid gap-0.5">
          {heading(g.title)}
          {g.tools.map((x) => item(x, ''))}
        </div>
      ))}
    </>
  );
}
