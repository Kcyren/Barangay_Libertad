import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { Official, OfficeRef } from '../lib/types';
import { Alert, Avatar, PageHeader, Spinner } from '../components/ui';
import { Icon } from '../components/Layout';

type Office = OfficeRef & { description: string | null; hotline: string | null; office_hours: string | null; officials: Official[] };
type Person = Official & { office: Office };

/** Who handles what. Matched to the officials list by position title. */
const CONTACTS: { key: string; match: RegExp; en: string; fil: string; forEn: string[]; forFil: string[] }[] = [
  {
    key: 'pb', match: /punong|captain|chairman|kapitan/i, en: 'Punong Barangay', fil: 'Punong Barangay',
    forEn: ['Big concerns about the barangay', 'Complaints about an official or a service', 'Final approval of clearances and certificates'],
    forFil: ['Malalaking usapin sa barangay', 'Reklamo tungkol sa opisyal o serbisyo', 'Huling pag-apruba ng clearance at sertipiko'],
  },
  {
    key: 'sec', match: /secretary|kalihim/i, en: 'Barangay Secretary', fil: 'Kalihim ng Barangay',
    forEn: ['Barangay clearance, certificates and indigency', 'Resident ID and sign-up problems', 'Changing your address or family records'],
    forFil: ['Barangay clearance, sertipiko at indigency', 'Problema sa Resident ID at pag-sign up', 'Pagpalit ng tirahan o talaan ng pamilya'],
  },
  {
    key: 'tre', match: /treasurer|ingat/i, en: 'Barangay Treasurer', fil: 'Ingat-yaman ng Barangay',
    forEn: ['Fees and payments', 'Official receipts (OR)', 'Questions about barangay funds'],
    forFil: ['Bayarin at pagbabayad', 'Opisyal na resibo (OR)', 'Tanong tungkol sa pondo ng barangay'],
  },
  {
    key: 'health', match: /health|midwife|nurse|bhw|kalusugan/i, en: 'Health Center', fil: 'Health Center',
    forEn: ['Medicines and check-ups', 'Vaccines for children', 'Prenatal care and family planning'],
    forFil: ['Gamot at check-up', 'Bakuna ng mga bata', 'Pangangalaga sa buntis at family planning'],
  },
  {
    key: 'tanod', match: /tanod|peace|security/i, en: 'Chief Tanod', fil: 'Punong Tanod',
    forEn: ['Noise, fights and safety problems', 'Escort or patrol requests', 'Help during typhoons and floods'],
    forFil: ['Ingay, away at problema sa kaligtasan', 'Hiling na escort o patrol', 'Tulong tuwing bagyo at baha'],
  },
  {
    key: 'sk', match: /\bsk\b|kabataan|youth/i, en: 'SK Chairperson', fil: 'SK Chairperson',
    forEn: ['Youth programs and sports', 'Scholarships', 'Youth events'],
    forFil: ['Programa ng kabataan at palakasan', 'Scholarship', 'Event ng kabataan'],
  },
  {
    key: 'vawc', match: /vawc|women|desk/i, en: 'VAWC Desk', fil: 'VAWC Desk',
    forEn: ['Violence against women and children', 'Child protection', 'Everything you share is kept private'],
    forFil: ['Karahasan sa kababaihan at bata', 'Proteksyon ng bata', 'Pribado ang lahat ng iyong sasabihin'],
  },
];

export function HelpCenterPage() {
  const { t } = useLang();
  const { me, session } = useAuth();
  const verified = me?.profile?.status === 'verified';
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    api<{ offices: Office[] }>('/officials').then((d) => setOffices(d.offices)).catch((e) => setError(errorMessage(e)));
  }, []);

  const people = useMemo(() => (offices ?? []).flatMap((o) => o.officials.map((p): Person => ({ ...p, office: o }))), [offices]);
  const contacts = CONTACTS.map((c) => ({ ...c, person: people.find((p) => c.match.test(p.position_title)) ?? null }));

  const tasks: { to: string; icon: string; en: string; fil: string; words: string }[] = [
    { to: '/services', icon: 'file', en: 'Get a clearance or certificate', fil: 'Kumuha ng clearance o sertipiko', words: 'clearance certificate indigency residency document papel' },
    { to: '/services/resident-id', icon: 'user', en: 'Get a Resident ID', fil: 'Kumuha ng Resident ID', words: 'id card resident' },
    { to: '/reports', icon: 'flag', en: 'Report a problem', fil: 'Mag-report ng problema', words: 'report problem ilaw basura noise ingay blotter complaint reklamo' },
    { to: '/health/medicines', icon: 'heart', en: 'Medicines at the health center', fil: 'Gamot sa health center', words: 'medicine gamot health doctor check-up' },
    { to: '/programs', icon: 'gift', en: 'Aid and programs', fil: 'Ayuda at programa', words: 'aid ayuda relief program 4ps scholarship' },
    { to: '/transparency', icon: 'grid', en: 'Barangay funds and budget', fil: 'Pondo at badyet ng barangay', words: 'funds budget pondo money transparency' },
    { to: '/announcements', icon: 'news', en: 'News and announcements', fil: 'Balita at anunsyo', words: 'news announcement balita event' },
    { to: '/help', icon: 'shield', en: 'Emergency: get help now', fil: 'Emerhensiya: humingi ng tulong', words: 'emergency fire sunog baha flood ambulance police' },
  ];
  const faqs: [string, string, string, string][] = [
    ['How do I get a barangay clearance?', 'Paano kumuha ng barangay clearance?',
      'Log in, go to Document requests, choose Barangay Clearance and fill in the form. You will get a message when it is ready to claim. Bring a valid ID.',
      'Mag-log in, pumunta sa Hiling na dokumento, piliin ang Barangay Clearance at punan ang form. Makakatanggap ka ng mensahe kapag puwede nang kunin. Magdala ng valid ID.'],
    ['I do not have an account. What can I do?', 'Wala akong account. Ano ang puwede kong gawin?',
      'You can read news, see officials and funds, and apply for a Resident ID without an account. To request documents, sign up and wait for the barangay to check your details.',
      'Puwede kang magbasa ng balita, makita ang opisyal at pondo, at mag-apply ng Resident ID nang walang account. Para humiling ng dokumento, mag-sign up at hintaying suriin ng barangay ang iyong detalye.'],
    ['I forgot my password.', 'Nakalimutan ko ang password.',
      'On the Log in page tap "Forgot password". If you applied for an ID without an email, visit the barangay hall and the Secretary can give you a new password.',
      'Sa pahina ng Log in, pindutin ang "Forgot password". Kung nag-apply ka ng ID nang walang email, pumunta sa barangay hall at bibigyan ka ng bagong password ng Kalihim.'],
    ['How long does a request take?', 'Gaano katagal ang isang hiling?',
      'Most papers are ready in 1 to 2 working days. You can see the status anytime under Document requests.',
      'Karamihan ng papeles ay handa sa loob ng 1 hanggang 2 araw ng trabaho. Makikita mo ang status anumang oras sa Hiling na dokumento.'],
    ['Is my information safe?', 'Ligtas ba ang aking impormasyon?',
      'Yes. Only the barangay office can see your personal details, and we follow the Data Privacy Act of 2012 (RA 10173).',
      'Oo. Ang opisina lang ng barangay ang makakakita ng iyong personal na detalye, at sinusunod namin ang Data Privacy Act of 2012 (RA 10173).'],
  ];
  const needle = q.trim().toLowerCase();
  const shownTasks = needle ? tasks.filter((x) => `${x.en} ${x.fil} ${x.words}`.toLowerCase().includes(needle)) : tasks;
  const shownFaqs = needle ? faqs.filter((f) => f.join(' ').toLowerCase().includes(needle)) : faqs;
  const shownContacts = needle ? contacts.filter((c) => [c.en, c.fil, ...c.forEn, ...c.forFil, c.person?.display_name ?? ''].join(' ').toLowerCase().includes(needle)) : contacts;

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('Help center', 'Sentro ng tulong')}
        subtitle={t('Find what you need, see who to talk to, and message them.', 'Hanapin ang kailangan mo, alamin kung sino ang lalapitan, at padalhan sila ng mensahe.')}
      />

      <div className="relative">
        <input
          type="search"
          className="field-input min-h-12 pl-11 text-base"
          placeholder={t('What do you need help with? e.g. clearance, medicine, noise', 'Saan ka kailangang tulungan? hal. clearance, gamot, ingay')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('Search help', 'Maghanap ng tulong')}
        />
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      </div>

      {shownTasks.length > 0 && (
        <section aria-labelledby="h-tasks">
          <h2 id="h-tasks" className="mb-3 text-lg font-bold">{t('What do you want to do?', 'Ano ang gusto mong gawin?')}</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {shownTasks.map((x) => (
              <Link key={x.to} to={x.to} className="card flex items-center gap-3 p-4 hover:bg-brand-soft">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Icon name={x.icon} className="h-5 w-5" /></span>
                <strong className="text-sm leading-snug">{t(x.en, x.fil)}</strong>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="h-who">
        <h2 id="h-who" className="text-lg font-bold">{t('Who to contact', 'Sino ang lalapitan')}</h2>
        <p className="mb-3 text-sm text-muted">{t('Tap a person to see what they handle, how to reach them, and to send a message.', 'Pindutin ang tao para makita ang kanyang trabaho, paano siya makokontak, at para magpadala ng mensahe.')}</p>
        {error && <Alert tone="danger">{error}</Alert>}
        {!offices && !error && <Spinner />}
        {offices && (
          <ul className="grid gap-3 md:grid-cols-2">
            {shownContacts.map((c) => {
              const p = c.person;
              const isOpen = open === c.key;
              const hotline = p?.office.hotline;
              return (
                <li key={c.key} className={`card p-0 ${isOpen ? 'ring-2 ring-[#d9b25f]' : ''}`}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.key)} className="flex w-full items-center gap-4 p-4 text-left">
                    <Avatar src={p?.photo_url ?? null} alt="" size={56} />
                    <span className="min-w-0 flex-1">
                      <strong className="block text-base">{p?.display_name ?? t('Not listed yet', 'Wala pang nakalista')}</strong>
                      <span className="block text-sm font-semibold text-brand">{t(c.en, c.fil)}</span>
                      <span className="block truncate text-sm text-muted">{t(c.forEn[0]!, c.forFil[0]!)}</span>
                    </span>
                    <svg viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 text-muted transition ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  {isOpen && (
                    <div className="space-y-3 border-t border-line px-4 pb-4 pt-3 text-sm">
                      <div>
                        <p className="font-bold">{t('Contact them for:', 'Lapitan sila para sa:')}</p>
                        <ul className="mt-1 space-y-1">
                          {c.forEn.map((en, i) => <li key={en} className="flex gap-2"><span aria-hidden className="text-ok">✓</span>{t(en, c.forFil[i]!)}</li>)}
                        </ul>
                      </div>
                      {p && (p.office.office_hours || hotline) && (
                        <dl className="grid grid-cols-[7rem_1fr] gap-y-1 rounded-xl bg-canvas p-3">
                          {p.office.office_hours && <><dt className="font-semibold text-muted">{t('Office hours', 'Oras ng opisina')}</dt><dd>{p.office.office_hours}</dd></>}
                          {hotline && <><dt className="font-semibold text-muted">{t('Phone', 'Telepono')}</dt><dd><a className="font-semibold text-brand underline" href={`tel:${hotline.replace(/[^0-9+]/g, '')}`}>{hotline}</a></dd></>}
                        </dl>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {p && p.can_contact && verified && (
                          <Link to={`/contact?position=${p.id}&to=${encodeURIComponent(p.display_name)}`} className="btn-primary"><Icon name="chat" className="h-4 w-4" />{t('Send a message', 'Magpadala ng mensahe')}</Link>
                        )}
                        {p && !p.can_contact && verified && (
                          <Link to={`/contact?office=${p.office.id}`} className="btn-primary"><Icon name="chat" className="h-4 w-4" />{t(`Message the ${p.office.name} office`, `Padalhan ng mensahe ang opisina ng ${p.office.name}`)}</Link>
                        )}
                        {!session && <Link to="/login" className="btn-primary">{t('Log in to send a message', 'Mag-log in para magpadala ng mensahe')}</Link>}
                        {session && !verified && <p className="text-muted">{t('You can send messages once your account is verified.', 'Makakapagpadala ka ng mensahe kapag verified na ang account mo.')}</p>}
                        {hotline && <a href={`tel:${hotline.replace(/[^0-9+]/g, '')}`} className="btn-secondary">{t('Call', 'Tumawag')}</a>}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-sm"><Link to="/officials" className="font-semibold text-brand underline">{t('See all officials', 'Tingnan ang lahat ng opisyal')}</Link></p>
      </section>

      {shownFaqs.length > 0 && (
        <section aria-labelledby="h-faq">
          <h2 id="h-faq" className="mb-3 text-lg font-bold">{t('Common questions', 'Mga karaniwang tanong')}</h2>
          <div className="space-y-2">
            {shownFaqs.map(([qEn, qFil, aEn, aFil]) => (
              <details key={qEn} className="card group p-0">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold">
                  {t(qEn, qFil)}
                  <span aria-hidden className="text-muted transition group-open:rotate-45">+</span>
                </summary>
                <p className="border-t border-line px-4 py-3 text-sm leading-relaxed">{t(aEn, aFil)}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl bg-navy p-5 text-white">
        <h2 className="text-lg font-bold">{t('Still need help?', 'Kailangan pa ng tulong?')}</h2>
        <p className="mt-1 text-sm text-[#e6efe9]">{t('Visit the barangay hall, or send the office a message and we will reply.', 'Pumunta sa barangay hall, o padalhan ng mensahe ang opisina at sasagutin ka namin.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={verified ? '/contact?new=1' : '/login'} className="btn-secondary">{t('Message the barangay', 'Padalhan ng mensahe ang barangay')}</Link>
          <Link to="/help" className="btn-danger">{t('Emergency', 'Emerhensiya')}</Link>
        </div>
      </section>
    </div>
  );
}
