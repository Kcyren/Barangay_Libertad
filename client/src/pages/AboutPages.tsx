import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useLang } from '../lib/i18n';
import { PageHeader } from '../components/ui';
import { FeedView } from '../components/FeedView';
import { Icon } from '../components/Layout';

export function AnnouncementsPage() {
  const { t } = useLang();
  return (
    <div>
      <PageHeader title={t('Community announcements', 'Mga anunsyo ng komunidad')} subtitle={t('Updates from the Barangay, SK, Tanod and Health Center offices.', 'Mga balita mula sa Barangay, SK, Tanod at Health Center.')} />
      <div className="card">
        <FeedView />
      </div>
    </div>
  );
}

export function AboutPage() {
  const { bootstrap } = useAuth();
  const { t } = useLang();
  const s = bootstrap?.settings;
  const name = s?.barangay_name ?? 'Barangay Libertad';
  const place = [s?.municipality, s?.province].filter(Boolean).join(', ');
  const hotlines = s?.hotlines ?? [];
  return (
    <div>
      <PageHeader title={t('About', 'Tungkol sa amin')} subtitle={t('Who we are and how to reach us.', 'Sino kami at paano kami makontak.')} />
      <section className="mb-6 rounded-3xl border-l-4 border-gold bg-gradient-to-br from-[#154d33] to-[#0f3d28] p-6 text-white sm:p-8">
        <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.16em] text-[#d5bd8f]">{place || t('Community portal', 'Community portal')}</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">{name}</h2>
        <p className="mt-2 max-w-2xl text-[0.9rem] leading-relaxed text-[#c2d9ce]">
          {t(
            'This portal brings announcements, services and public records of the barangay online, so every resident can be informed and served, even without visiting the hall.',
            'Inilalapit ng portal na ito ang mga anunsyo, serbisyo at pampublikong rekord ng barangay, para maabot at mapagsilbihan ang bawat residente kahit hindi pumunta sa hall.',
          )}
        </p>
      </section>
      <div className="grid gap-4 md:grid-cols-3">
        <section className="card">
          <span className="ico"><Icon name="home" /></span>
          <h3 className="mt-3 text-sm font-bold">{t('Barangay hall', 'Barangay hall')}</h3>
          {s?.punong_barangay_name && <p className="mt-1 text-muted">{t('Punong Barangay', 'Punong Barangay')}: {s.punong_barangay_name}</p>}
          {s?.office_hours && <p className="mt-1 text-muted">{s.office_hours}</p>}
          {s?.office_hotline && <p className="mt-1 text-muted">Hotline: <a className="font-semibold text-brand underline" href={`tel:${s.office_hotline.replace(/[^0-9+]/g, '')}`}>{s.office_hotline}</a></p>}
        </section>
        <section className="card">
          <span className="ico ico-gold"><Icon name="grid" /></span>
          <h3 className="mt-3 text-sm font-bold">{t('Open to everyone', 'Bukas sa lahat')}</h3>
          <p className="mt-1 text-muted">{t('Announcements, the officials directory, services and fees, and the transparency board need no account.', 'Hindi kailangan ng account para sa anunsyo, directory, serbisyo at bayarin, at transparency board.')}</p>
          <Link to="/transparency" className="mt-2 inline-flex items-center gap-2 font-bold text-[#246848]">{t('View transparency board', 'Tingnan ang transparency board')} <Icon name="arrow" className="h-[15px] w-[15px]" /></Link>
        </section>
        <section className="card">
          <span className="ico ico-blue"><Icon name="shield" /></span>
          <h3 className="mt-3 text-sm font-bold">{t('For verified residents', 'Para sa beripikadong residente')}</h3>
          <p className="mt-1 text-muted">{t('Document requests, reports, programs and community chats are for verified residents, to keep personal information safe (RA 10173).', 'Para sa beripikadong residente ang hiling ng dokumento, ulat, programa at chats, para protektado ang personal na impormasyon (RA 10173).')}</p>
          <Link to="/privacy" className="mt-2 inline-flex items-center gap-2 font-bold text-[#246848]">{t('Privacy notice', 'Abiso sa privacy')} <Icon name="arrow" className="h-[15px] w-[15px]" /></Link>
        </section>
      </div>
      {hotlines.length > 0 && (
        <section className="card mt-4">
          <h3 className="mb-2 text-sm font-bold">{t('Emergency hotlines', 'Mga emergency hotline')}</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {hotlines.map((h) => (
              <li key={h.name + h.number}>
                <a className="flex min-h-11 items-center justify-between rounded-lg border border-line px-3 hover:bg-brand-soft" href={`tel:${h.number.replace(/[^0-9+]/g, '')}`}>
                  <span>{h.name}</span><span className="font-bold">{h.number}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
