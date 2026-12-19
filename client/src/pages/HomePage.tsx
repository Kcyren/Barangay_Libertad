import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import type { ActiveAlerts } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { Alert, PageHeader } from '../components/ui';
import { formatDate } from '../lib/age';
import { FeedView } from '../components/FeedView';
import { ResidentIdCard, SAMPLE_CARD } from '../components/ResidentIdCard';
import { samplePhotoDataUrl } from './residentId/shared';
import { ReverifyPrompt } from '../components/LightExtras';
import { useLang } from '../lib/i18n';
import { MessagesFromOffice } from '../components/OfficeMessages';
import { Icon } from '../components/Layout';

function StatusPanel() {
  const { me, isOffice } = useAuth();
  const profile = me?.profile;
  if (isOffice && profile) {
    return (
      <Alert tone="ok" title={`Signed in as ${profile.full_name}`}>
        <p>This is an office account. Your work is in the Office dashboard.</p>
        <Link to="/admin" className="btn-primary mt-3">Open the Office dashboard</Link>
      </Alert>
    );
  }
  if (me && !profile) {
    return (
      <Alert tone="warn" title="Finish your profile to use resident services">
        <p>You are signed in, but the barangay doesn't have your details yet. You can still read the public pages.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/services/resident-id" className="btn-primary">Apply for a Resident ID</Link>
          <Link to="/onboarding" className="btn-secondary">Complete your profile</Link>
        </div>
        <p className="mt-2 text-xs">An approved Resident ID verifies your account as a barangay resident.</p>
      </Alert>
    );
  }
  if (!profile) return null;
  switch (profile.status) {
    case 'pending':
      return (
        <Alert tone="warn" title="Your account is waiting for verification">
          You sent your details on {formatDate(me?.verification?.created_at)}. A Barangay Admin will check them against barangay
          records. Until then you can read public announcements and the officials directory.
          <Link to="/services/resident-id" className="mt-2 block font-semibold underline">Apply for your Resident ID: once approved, your account is verified.</Link>
          {me?.verification?.id && <div className="mt-3"><MessagesFromOffice type="verification" id={me.verification.id} /></div>}
        </Alert>
      );
    case 'rejected':
      return (
        <Alert tone="danger" title="Your details need fixing">
          <p>{profile.status_reason}</p>
          {me?.verification?.id && <div className="mt-3"><MessagesFromOffice type="verification" id={me.verification.id} /></div>}
          <Link to="/onboarding" className="btn-primary mt-3">{(profile as { fix_fields?: string[] }).fix_fields?.length ? 'Fix the parts asked' : 'Update and send again'}</Link>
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

type UpcomingEvent = { id: string; title: string; starts_at: string; venue: string | null; category: string };

function SectionTitle({ title, sub, link, to }: { title: string; sub?: string; link?: string; to?: string }) {
  return (
    <div className="mb-3.5 flex items-center justify-between gap-2.5">
      <div>
        <h2 className="text-base font-bold tracking-tight">{title}</h2>
        {sub && <p className="mt-1 text-[0.72rem] text-muted">{sub}</p>}
      </div>
      {link && to && <Link to={to} className="text-[0.72rem] font-bold text-[#347155]">{link} →</Link>}
    </div>
  );
}

function UpcomingEvents() {
  const { t } = useLang();
  const [items, setItems] = useState<UpcomingEvent[] | null>(null);
  useEffect(() => {
    api<UpcomingEvent[]>('/events').then((r) => setItems(r.slice(0, 3))).catch(() => setItems([]));
  }, []);
  return (
    <section className="card">
      <SectionTitle title={t('Upcoming events', 'Mga paparating na aktibidad')} link={t('View all', 'Tingnan lahat')} to="/community/events" />
      {items === null && <p className="text-[0.75rem] text-muted">…</p>}
      {items?.length === 0 && <p className="text-[0.75rem] text-muted">{t('No upcoming events yet.', 'Wala pang paparating na aktibidad.')}</p>}
      {items?.map((e) => (
        <div key={e.id} className="flex items-baseline gap-3 border-b border-[#e6eeea] py-2.5 text-[0.75rem] text-[#587c6b] last:border-0">
          <span className="whitespace-nowrap text-[0.68rem] font-semibold uppercase text-[#7b9a8c]">
            {new Date(e.starts_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}
          </span>
          <div>
            <strong className="block text-[0.8rem] text-[#143d2a]">{e.title}</strong>
            {e.venue ?? e.category}
          </div>
        </div>
      ))}
    </section>
  );
}

export function HomePage() {
  const { session, me, isOffice } = useAuth();
  const { t } = useLang();
  useEffect(() => {
    if (!me?.profile) return;
    void api('/me/feed-seen', { method: 'POST' })
      .then(() => window.dispatchEvent(new Event('brgy:notifications-changed')))
      .catch(() => undefined);
  }, [me?.profile]);
  const first = isOffice ? null : me?.profile?.full_name.split(' ')[0];

  const quick = [
    { to: '/services', icon: 'file', tone: '', title: t('Request a document', 'Humiling ng dokumento'), sub: t('Clearances & more', 'Clearance at iba pa') },
    { to: '/reports/new', icon: 'flag', tone: 'ico-gold', title: t('Send a report', 'Magpadala ng ulat'), sub: t('Let the office know', 'Ipaalam sa opisina') },
    { to: '/officials', icon: 'users', tone: 'ico-blue', title: t('Meet your officials', 'Kilalanin ang mga opisyal'), sub: t('Find the right office', 'Hanapin ang tamang opisina') },
  ];

  return (
    <div>
      <PageHeader
        title={first ? `Magandang araw, ${first}!` : isOffice ? 'Magandang araw!' : 'Magandang araw, kabarangay!'}
        subtitle={t('Your community, connected in one place.', 'Ang inyong komunidad, nagdugtong sa iisang lugar.')}
        actions={<Link to="/services" className="btn-secondary">{t('Explore services', 'Tingnan ang mga serbisyo')} <Icon name="arrow" className="h-[15px] w-[15px]" /></Link>}
      />

      <section className="relative mb-6 flex min-h-[205px] items-center justify-between overflow-hidden rounded-3xl bg-gradient-to-br from-[#154d33] via-[#155135] to-[#0f3d28] px-6 py-8 text-white shadow-[inset_4px_0_#c4a776,0_18px_40px_-20px_rgba(16,52,36,0.55)] sm:px-9">
        <div aria-hidden className="absolute -top-20 right-[85px] h-80 w-80 rounded-full border border-[rgba(214,190,142,0.10)]" />
        <div aria-hidden className="absolute -top-10 right-[125px] h-60 w-60 rounded-full border border-[rgba(214,190,142,0.10)]" />
        <div className="relative z-10 max-w-[550px]">
          <p className="mb-2 text-[0.68rem] font-extrabold uppercase tracking-[0.16em] text-[#d6be8e]">{t('Together for Libertad', 'Sama-sama para sa Libertad')}</p>
          <h2 className="mb-2.5 text-2xl font-bold leading-tight tracking-tight">
            {t('A connected and', 'Isang konektado at')}<br />{t('informed community.', 'may-alam na komunidad.')}
          </h2>
          <p className="max-w-[490px] text-[0.85rem] leading-relaxed text-[#c7ded3]">
            {t('Find announcements, connect with your community, and access barangay services — all in one place.', 'Mga anunsyo, ugnayan sa komunidad, at serbisyo ng barangay — nasa iisang lugar.')}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/officials" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#e9dcc0] transition hover:-translate-y-px hover:bg-[#f1e6cf] px-4 text-sm font-bold text-[#1f4835]">
              {t('Get to know your officials', 'Kilalanin ang mga opisyal')} <Icon name="arrow" className="h-[15px] w-[15px]" />
            </Link>
            {!session && <Link to="/signup" className="inline-flex min-h-11 items-center rounded-xl border border-white/40 transition hover:bg-white/10 px-4 text-sm font-bold">{t('Create an account', 'Gumawa ng account')}</Link>}
          </div>
        </div>
        <div className="relative z-10 hidden items-center text-[#c7ded3] md:flex">
          <Icon name="home" className="h-28 w-28 opacity-65 [stroke-width:0.65]" />
          <span className="ml-4 border-l border-[#b99a64] px-3 py-2 text-[0.6rem] font-extrabold leading-snug tracking-[0.1em] text-[#d5c2a1]">PUBLIC<br />SERVICE<br />COMMUNITY<br />FIRST</span>
        </div>
      </section>

      <div className="space-y-4">
        {!isOffice && <CheckinPrompt />}
        {!isOffice && <ReverifyPrompt />}
        {session && <StatusPanel />}
      </div>

      <div className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          {!isOffice && <section>
            <SectionTitle title={t('How can we help?', 'Paano kami makakatulong?')} sub={t('A few helpful places to start', 'Ilang lugar para magsimula')} />
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {quick.map((q) => (
                <Link key={q.to} to={q.to} className="card block min-h-28 p-3 sm:p-4">
                  <span className={`ico ${q.tone}`}><Icon name={q.icon} /></span>
                  <strong className="mt-3 block font-[family-name:var(--font-display)] text-[0.78rem]">{q.title}</strong>
                  <small className="mt-1 block text-[0.68rem] text-muted">{q.sub}</small>
                </Link>
              ))}
            </div>
          </section>}
          {!isOffice && <ResidentIdPromo />}
          <section>
            <SectionTitle title={t('Community updates', 'Mga balita sa komunidad')} sub={t('The latest from your barangay', 'Pinakabago mula sa barangay')} />
            <div className="card">
              <FeedView hideTitle />
            </div>
          </section>
        </div>

        <aside className="grid min-w-0 content-start gap-5">
          <section className="card">
            <SectionTitle title={t('Your community', 'Ang inyong komunidad')} sub={t('A space for every kabarangay', 'Para sa bawat kabarangay')} />
            {[
              { icon: 'chat', tone: '', h: t('Stay in the conversation', 'Makibahagi sa usapan'), p: t('Connect with verified members in community chats.', 'Makipag-ugnayan sa mga beripikadong miyembro sa chats.') },
              { icon: 'gift', tone: 'ico-gold', h: t('Explore community programs', 'Tingnan ang mga programa'), p: t('See activities and distribution updates.', 'Mga aktibidad at balita sa distribusyon.') },
            ].map((r) => (
              <div key={r.h} className="flex items-start gap-3 border-b border-[#e6eeea] py-3 last:border-0">
                <span className={`ico ${r.tone}`}><Icon name={r.icon} /></span>
                <div>
                  <strong className="block text-[0.8rem]">{r.h}</strong>
                  <p className="mt-1 text-[0.7rem] leading-normal text-muted">{r.p}</p>
                </div>
              </div>
            ))}
            <Link to="/community" className="mt-1 inline-flex items-center gap-2 text-[0.8rem] font-bold text-[#246848]">{t('Explore community', 'Tingnan ang komunidad')} <Icon name="arrow" className="h-[15px] w-[15px]" /></Link>
          </section>

          <UpcomingEvents />

          <section className="card">
            <SectionTitle title={t('At a glance', 'Sa isang tingin')} sub={t('For residents of Libertad', 'Para sa mga residente ng Libertad')} />
            {[
              [t('Announcements', 'Mga anunsyo'), t('Updates from your barangay offices.', 'Balita mula sa mga opisina ng barangay.')],
              [t('Online requests', 'Online na hiling'), t('Apply online, pick up at the barangay hall.', 'Mag-apply online, kunin sa barangay hall.')],
              [t('Community support', 'Suporta sa komunidad'), t('Reach the right office through the directory.', 'Hanapin ang tamang opisina sa directory.')],
            ].map(([h, p]) => (
              <div key={h} className="flex items-start gap-3 border-b border-[#e6eeea] py-3 last:border-0">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#b99a64]" />
                <div>
                  <strong className="block text-[0.8rem]">{h}</strong>
                  <p className="mt-1 text-[0.7rem] text-muted">{p}</p>
                </div>
              </div>
            ))}
          </section>

          <section className="card">
            <SectionTitle title={t('Public transparency', 'Pampublikong transparency')} sub={t('See how community funds are used', 'Tingnan kung paano ginagamit ang pondo')} />
            <p className="text-[0.75rem] leading-relaxed text-muted">{t('Money in and out, fees, receipts and projects. Anyone can view and download.', 'Pumasok at lumabas na pera, bayarin, resibo at proyekto. Puwedeng tingnan at i-download ng kahit sino.')}</p>
            <Link to="/transparency" className="mt-2 inline-flex items-center gap-2 text-[0.8rem] font-bold text-[#246848]">{t('View transparency board', 'Tingnan ang transparency board')} <Icon name="arrow" className="h-[15px] w-[15px]" /></Link>
          </section>

          <div className="rounded-[11px] border border-[#f6e9ce] bg-[#fff9ec] p-4 text-[0.75rem] leading-relaxed text-[#7a5f2f]">
            <b className="mb-1 block text-[0.8rem] text-[#6c5a37]">{t('For emergencies', 'Para sa emergency')}</b>
            {t('Contact your local emergency services directly. Online reports are not monitored 24/7.', 'Tumawag agad sa emergency services. Hindi binabantayan nang 24/7 ang online na report.')}
            {' '}<Link to="/services" className="font-semibold underline">{t('See hotlines', 'Tingnan ang hotlines')}</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Home card that leads to the Resident ID request form. */
function ResidentIdPromo() {
  const { t } = useLang();
  const { bootstrap } = useAuth();
  const settings = {
    barangay_name: bootstrap?.settings.barangay_name ?? 'Barangay Libertad',
    municipality: bootstrap?.settings.municipality ?? null,
    province: bootstrap?.settings.province ?? null,
    punong_barangay_name: bootstrap?.settings.punong_barangay_name ?? null,
  };
  return (
    <Link to="/services/resident-id" className="card group flex items-center gap-4 overflow-hidden border-l-4 border-l-[#b99a64] p-4 sm:gap-6 sm:p-5">
      <div aria-hidden className="w-[74px] shrink-0 -rotate-6 overflow-hidden rounded-[8px] shadow-[0_10px_22px_-10px_rgba(16,52,36,0.55)] ring-1 ring-black/10 transition group-hover:rotate-0 sm:w-[92px]">
        <ResidentIdCard side="front" data={SAMPLE_CARD} settings={settings} images={{ photo: samplePhotoDataUrl() }} className="block h-auto w-full" title="" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="eyebrow mb-1">{t('New · Online application', 'Bago · Online na pag-apply')}</p>
        <h3 className="font-[family-name:var(--font-display)] text-base font-bold sm:text-lg">{t('Get your Barangay Resident ID', 'Kumuha ng Barangay Resident ID')}</h3>
        <p className="mt-1 text-[0.8rem] text-muted">{t('No account needed. Fill in the form or let your National ID / Voter\'s ID fill it in, add a white-background photo, and claim it at the hall.', 'Hindi kailangan ng account. Punan ang form o gamitin ang iyong National ID / Voter\'s ID, maglagay ng litratong puti ang background, at kunin sa hall.')}</p>
        <span className="btn-primary mt-3 inline-flex min-h-10 px-4 text-sm">{t('Apply now', 'Mag-apply na')} <Icon name="arrow" className="h-[15px] w-[15px]" /></span>
      </div>
    </Link>
  );
}
