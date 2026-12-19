import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { useLang } from '../lib/i18n';
import type { Official, OfficeRef } from '../lib/types';
import { Alert, Avatar, PageHeader, Spinner } from '../components/ui';

type Office = OfficeRef & {
  description: string | null;
  hotline: string | null;
  office_hours: string | null;
  officials: Official[];
};

type Level = 'head' | 'council' | 'staff' | 'member';

/** Where a person sits in the chart, read from their position title. */
function levelOf(title: string): Level {
  const x = title.toLowerCase();
  if (/kagawad|councilor|council member|konsehal/.test(x)) return 'council';
  if (/punong barangay|barangay captain|kapitan|chair|chief|head|in-charge|in charge|president|executive officer|pangulo|pinuno/.test(x)) return 'head';
  if (/secretary|treasurer|clerk|kalihim|ingat-yaman|bookkeeper|record/.test(x)) return 'staff';
  return 'member';
}

function split(list: Official[]) {
  const by: Record<Level, Official[]> = { head: [], council: [], staff: [], member: [] };
  for (const p of list) by[levelOf(p.position_title)].push(p);
  return by;
}

const ALL = '__all';

export function OfficialsPage() {
  const { me } = useAuth();
  const { t } = useLang();
  const verified = me?.profile?.status === 'verified';
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [active, setActive] = useState<string>(ALL);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ offices: Office[] }>('/officials')
      .then((d) => setOffices(d.offices))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!offices) return <Spinner />;
  const office = offices.find((o) => o.slug === active);

  const tab = (key: string, label: string) => (
    <button
      key={key}
      role="tab"
      id={`tab-${key}`}
      aria-selected={key === active}
      aria-controls={`panel-${key}`}
      className={key === active ? 'btn-primary whitespace-nowrap' : 'btn-secondary whitespace-nowrap'}
      onClick={() => setActive(key)}
    >
      {label}
    </button>
  );

  return (
    <div>
      <PageHeader
        title={t('Officials directory', 'Talaan ng mga opisyal')}
        subtitle={t('See who leads the barangay and who to approach. Tap a group to see its members, then message an official or call the office.', 'Tingnan kung sino ang namumuno sa barangay at kung sino ang lalapitan. Pindutin ang isang grupo para makita ang mga miyembro, saka magmensahe sa opisyal o tumawag sa opisina.')}
      />
      <div role="tablist" aria-label={t('Groups', 'Mga grupo')} className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {tab(ALL, t('Whole barangay', 'Buong barangay'))}
        {offices.map((o) => tab(o.slug, o.name))}
      </div>

      {active === ALL ? (
        <section role="tabpanel" id={`panel-${ALL}`} aria-labelledby={`tab-${ALL}`}>
          <WholeChart offices={offices} verified={verified} onOpen={setActive} />
        </section>
      ) : office ? (
        <section role="tabpanel" id={`panel-${office.slug}`} aria-labelledby={`tab-${office.slug}`}>
          {office.description && <p className="mb-3 text-muted">{office.description}</p>}
          {(office.hotline || office.office_hours) && (
            <div className="mb-4 rounded-lg bg-brand-soft px-4 py-3 text-sm">
              {office.office_hours && <p><span className="font-semibold">{t('Office hours', 'Oras ng opisina')}:</span> {office.office_hours}</p>}
              {office.hotline && (
                <p>
                  <span className="font-semibold">{t('Office hotline', 'Hotline ng opisina')}:</span>{' '}
                  <a className="underline" href={`tel:${office.hotline.replace(/[^0-9+]/g, '')}`}>{office.hotline}</a>
                </p>
              )}
            </div>
          )}
          {verified && (
            <p className="mb-4"><Link to={`/contact?office=${office.id}`} className="btn-secondary">{t(`Message the ${office.name} office`, `Magmensahe sa opisina ng ${office.name}`)}</Link></p>
          )}
          {office.officials.length === 0 ? (
            <p className="text-muted">{t('No officials listed yet.', 'Wala pang nakalistang opisyal.')}</p>
          ) : (
            <OfficeChart office={office} verified={verified} />
          )}
        </section>
      ) : null}
    </div>
  );
}

/** One office, top to bottom: its head, its council, its staff, then members. */
function OfficeChart({ office, verified }: { office: Office; verified: boolean }) {
  const { t } = useLang();
  const by = split(office.officials);
  const sk = office.slug === 'sk';
  const tiers: { key: Level; label: string; people: Official[] }[] = [
    { key: 'head', label: sk ? t('SK Chairperson', 'SK Chairperson') : t('Head of the group', 'Pinuno ng grupo'), people: by.head },
    { key: 'council', label: sk ? t('SK Kagawad', 'SK Kagawad') : t('Council members (Kagawad)', 'Mga Kagawad'), people: by.council },
    { key: 'staff', label: t('Secretary and Treasurer', 'Kalihim at Ingat-yaman'), people: by.staff },
    { key: 'member', label: t('Members', 'Mga miyembro'), people: by.member },
  ];
  return <Tiers tiers={tiers.filter((x) => x.people.length)} verified={verified} />;
}

/** The whole barangay: Punong Barangay, Sangguniang Barangay, staff, then each other office as a branch. */
function WholeChart({ offices, verified, onOpen }: { offices: Office[]; verified: boolean; onOpen: (slug: string) => void }) {
  const { t } = useLang();
  const main = offices.find((o) => o.slug === 'barangay') ?? offices[0];
  if (!main) return <p className="text-muted">{t('No officials listed yet.', 'Wala pang nakalistang opisyal.')}</p>;
  const by = split(main.officials);
  const branches = offices.filter((o) => o.id !== main.id);
  const tiers = [
    { key: 'head' as Level, label: t('Punong Barangay (Barangay Captain)', 'Punong Barangay (Kapitan)'), people: by.head },
    { key: 'council' as Level, label: t('Sangguniang Barangay (Kagawad)', 'Sangguniang Barangay (mga Kagawad)'), people: by.council },
    { key: 'staff' as Level, label: t('Appointed staff', 'Mga itinalagang kawani'), people: by.staff },
    { key: 'member' as Level, label: t('Other barangay officials', 'Iba pang opisyal ng barangay'), people: by.member },
  ].filter((x) => x.people.length);

  return (
    <div>
      <Tiers tiers={tiers} verified={verified} />
      {branches.length > 0 && (
        <>
          <Connector />
          <TierLabel>{t('Offices under the barangay', 'Mga opisina sa ilalim ng barangay')}</TierLabel>
          <ul className="flex flex-wrap justify-center gap-3">
            {branches.map((o) => {
              const b = split(o.officials);
              const lead = b.head[0] ?? o.officials[0];
              return (
                <li key={o.id} className="w-full sm:w-[calc(50%-0.375rem)] lg:w-[calc(25%-0.6rem)]">
                  <button type="button" onClick={() => onOpen(o.slug)} className="card relative h-full w-full border-t-4 border-t-brand text-left transition hover:bg-brand-soft">
                    <p className="font-semibold text-ink">{o.name}</p>
                    {lead ? (
                      <div className="mt-3 flex items-center gap-3">
                        <Avatar src={lead.photo_url} alt="" size={44} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{lead.display_name}</p>
                          <p className="truncate text-xs text-brand">{lead.position_title}</p>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-muted">{t('No officials listed yet.', 'Wala pang nakalistang opisyal.')}</p>
                    )}
                    <p className="mt-3 text-xs font-semibold text-brand">
                      {t(`${o.officials.length} ${o.officials.length === 1 ? 'person' : 'people'} · see all`, `${o.officials.length} tao · tingnan lahat`)} →
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {!verified && (
        <p className="mt-6 text-center text-sm text-muted">{t('Sign in with a verified account to message an official.', 'Mag-sign in gamit ang verified na account para makapagmensahe sa opisyal.')}</p>
      )}
    </div>
  );
}

function Tiers({ tiers, verified }: { tiers: { key: Level; label: string; people: Official[] }[]; verified: boolean }) {
  return (
    <div>
      {tiers.map((tier, i) => (
        <div key={tier.key}>
          {i > 0 && <Connector />}
          <TierLabel>{tier.label}</TierLabel>
          <ul className="flex flex-wrap justify-center gap-3">
            {tier.people.map((p) => (
              <li key={p.id} className={tier.key === 'head' ? 'w-full max-w-sm' : 'w-full sm:w-[calc(50%-0.375rem)] lg:w-[calc(25%-0.6rem)]'}>
                <PersonCard p={p} big={tier.key === 'head'} verified={verified} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Connector() {
  return <div aria-hidden className="mx-auto my-2 h-7 w-0.5 bg-[#c9a24a]" />;
}

function TierLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.12em] text-[#8a6a1f]">
      <span aria-hidden className="h-px flex-1 bg-line" />
      {children}
      <span aria-hidden className="h-px flex-1 bg-line" />
    </h2>
  );
}

function PersonCard({ p, big, verified }: { p: Official; big?: boolean; verified: boolean }) {
  const { t } = useLang();
  return (
    <div className={`card flex h-full items-center gap-4 ${big ? 'border-2 border-[#c9a24a] bg-[#c9a24a]/5' : ''}`}>
      <Avatar src={p.photo_url} alt={t(`Photo of ${p.display_name}`, `Litrato ni ${p.display_name}`)} size={big ? 84 : 60} />
      <div className="min-w-0">
        <p className={`font-semibold ${big ? 'text-lg' : ''}`}>{p.display_name}</p>
        <p className="text-brand">{p.position_title}</p>
        {p.committee && <p className="text-sm text-muted">{p.committee}</p>}
        {verified && p.can_contact && (
          <Link to={`/contact?position=${p.id}&to=${encodeURIComponent(p.display_name)}`} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand underline">{t('Message', 'Magmensahe')}</Link>
        )}
      </div>
    </div>
  );
}
