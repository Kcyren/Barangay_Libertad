import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { downloadFile } from '../../components/services';

/**
 * Population page. Counts come from the residents list (verified accounts,
 * approved Resident IDs and people the office adds by hand). Every office
 * admin sees the counts; only the Barangay office sees and edits names.
 */

type Group = { label: string; male: number; female: number; unknown: number };
type Stats = {
  as_of: string;
  total: number;
  male: number;
  female: number;
  sex_unknown: number;
  households: number;
  average_age: number | null;
  median_age: number | null;
  voters: number;
  pwd: number;
  solo_parents: number;
  with_resident_id: number;
  with_account: number;
  moved_out: number;
  deceased: number;
  added_this_year: number;
  sectors: Record<'under_1' | 'under_5' | 'children' | 'school_age' | 'youth' | 'working_age' | 'voting_age' | 'seniors', number>;
  pyramid: Group[];
  by_purok: { name: string; total: number; male: number; female: number; seniors: number; children: number }[];
  civil_status: { status: string; count: number }[];
};

// Chart colours: two categorical slots checked for colour-blind separation;
// single-series bars use the site's brand ink. Values are always printed too.
const MALE = '#257de0';
const FEMALE = '#f47230';
const BAR = '#175b3b';

const CIVIL_LABEL: Record<string, [string, string]> = {
  single: ['Single', 'Walang asawa'],
  married: ['Married', 'May asawa'],
  widowed: ['Widowed', 'Balo'],
  separated: ['Separated', 'Hiwalay'],
  annulled: ['Annulled', 'Annulled'],
  live_in: ['Live-in', 'Live-in'],
  not_recorded: ['Not recorded', 'Walang tala'],
};

const fmt = (n: number) => n.toLocaleString('en-PH');
const pct = (n: number, total: number) => (total ? `${((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0)}%` : '0%');

export function PopulationPage() {
  const { me } = useAuth();
  const { t } = useLang();
  const office = !!me?.roles.some((r) => r === 'barangay_admin' || r === 'super_admin');
  const [tab, setTab] = useState<'summary' | 'list'>('summary');
  const [preset, setPreset] = useState<Partial<Filters>>({});
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);
  const openList = (f: Partial<Filters>) => {
    if (!office) return;
    setPreset(f);
    setTab('list');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Population', 'Populasyon')}
        subtitle={t('Who lives in the barangay: totals, age groups, sex and puroks.', 'Sino ang nakatira sa barangay: kabuuan, edad, kasarian at purok.')}
      />
      {office && (
        <div role="tablist" className="flex gap-1 border-b border-line">
          {([['summary', t('Summary', 'Buod')], ['list', t('Residents list', 'Listahan ng residente')]] as const).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === k ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`}
              onClick={() => { setPreset({}); setAdding(false); setTab(k); }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {office && tab === 'summary' && <QuickUpdate onAdd={() => { setPreset({}); setAdding(true); setTab('list'); }} onChanged={() => setTick((n) => n + 1)} />}
      {tab === 'summary' ? <Summary key={tick} onOpen={office ? openList : undefined} /> : <ResidentsList key={String(adding)} preset={preset} startAdding={adding} />}
    </div>
  );
}

// ================================================================ quick update

/** The everyday changes: someone passed away or moved away, or a new person to add. */
function QuickUpdate({ onAdd, onChanged }: { onAdd: () => void; onChanged: () => void }) {
  const { t } = useLang();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Resident[] | null>(null);
  const [pick, setPick] = useState<Resident | null>(null);
  const [what, setWhat] = useState<'deceased' | 'moved_out'>('deceased');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setFound(null);
    const id = setTimeout(() => {
      api<{ residents: Resident[] }>(`/manage/residents?status=active&q=${encodeURIComponent(term)}&page=1`)
        .then((r) => setFound(r.residents.slice(0, 8)))
        .catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!pick) return;
    const name = `${pick.first_name} ${pick.last_name}`;
    if (!window.confirm(what === 'deceased' ? t(`Record that ${name} passed away? They will no longer be counted.`, `Itala na pumanaw si ${name}? Hindi na siya bibilangin.`) : t(`Record that ${name} moved away? They will no longer be counted.`, `Itala na lumipat si ${name}? Hindi na siya bibilangin.`))) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/manage/residents/${pick.id}/status`, { method: 'POST', json: { status: what, date, note } });
      setMsg({ ok: true, text: t(`Done. ${name} is no longer counted. You can undo this from the residents list.`, `Tapos na. Hindi na bilang si ${name}. Maaaring ibalik mula sa listahan.`) });
      setPick(null);
      setQ('');
      setNote('');
      onChanged();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('Update the population', 'I-update ang populasyon')}</h2>
          <p className="text-sm text-muted">{t('Someone passed away or moved away? Find them and record it. Someone new? Add them.', 'May pumanaw o lumipat? Hanapin at itala. May bago? Idagdag.')}</p>
        </div>
        <button className="btn-primary" onClick={onAdd}>+ {t('Add a person', 'Magdagdag ng tao')}</button>
      </div>
      {msg && <Alert tone={msg.ok ? 'ok' : 'danger'}>{msg.text}</Alert>}
      {!pick ? (
        <div>
          <label htmlFor="qu-q" className="field-label">{t('Find a resident by name', 'Hanapin ang residente sa pangalan')}</label>
          <input id="qu-q" type="search" className="field-input" placeholder={t('Type at least 2 letters, e.g. Dela Cruz', 'Mag-type ng 2 letra, hal. Dela Cruz')} value={q} onChange={(e) => setQ(e.target.value)} />
          {found && found.length === 0 && <p className="mt-2 text-sm text-muted">{t('No one living here matches that name.', 'Walang tugmang nakatira rito.')}</p>}
          {found && found.length > 0 && (
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
              {found.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="font-semibold">{r.last_name}, {r.first_name}{r.middle_name ? ` ${r.middle_name[0]}.` : ''}{r.suffix ? ` ${r.suffix}` : ''}</span>
                    <span className="block text-sm text-muted">{r.age} {t('years old', 'taong gulang')}{r.purok_name ? ` · ${r.purok_name}` : ''}{r.address ? ` · ${r.address}` : ''}</span>
                  </span>
                  <button className="btn-secondary" onClick={() => setPick(r)}>{t('Choose', 'Piliin')}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <form onSubmit={save} className="space-y-3 rounded-xl border border-line p-4">
          <p className="font-semibold">{pick.last_name}, {pick.first_name} · {pick.age} {t('years old', 'taong gulang')}{pick.purok_name ? ` · ${pick.purok_name}` : ''}</p>
          <fieldset className="flex flex-wrap gap-4">
            <legend className="field-label">{t('What happened?', 'Ano ang nangyari?')}</legend>
            <label className="flex items-center gap-2"><input type="radio" name="qu-what" checked={what === 'deceased'} onChange={() => setWhat('deceased')} /> {t('Passed away', 'Pumanaw')}</label>
            <label className="flex items-center gap-2"><input type="radio" name="qu-what" checked={what === 'moved_out'} onChange={() => setWhat('moved_out')} /> {t('Moved away', 'Lumipat ng tirahan')}</label>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="qu-date" className="field-label">{what === 'deceased' ? t('Date of death', 'Petsa ng pagpanaw') : t('Date moved', 'Petsa ng paglipat')}</label>
              <input id="qu-date" type="date" required max={new Date().toISOString().slice(0, 10)} className="field-input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label htmlFor="qu-note" className="field-label">{what === 'deceased' ? t('Note (optional), e.g. death certificate no.', 'Tala (opsyonal), hal. numero ng death certificate') : t('Where did they move? (optional)', 'Saan lumipat? (opsyonal)')}</label>
              <input id="qu-note" maxLength={300} className="field-input" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy}>{busy ? t('Saving…', 'Sine-save…') : t('Save', 'I-save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setPick(null)}>{t('Choose someone else', 'Pumili ng iba')}</button>
          </div>
        </form>
      )}
    </section>
  );
}

// ================================================================ summary

function Summary({ onOpen }: { onOpen?: (f: Partial<Filters>) => void }) {
  const { t } = useLang();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ stats: Stats }>('/manage/population').then((r) => setStats(r.stats)).catch((e) => setError(errorMessage(e)));
  }, []);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!stats) return <Spinner />;
  const s = stats;

  const sectors: { key: keyof Stats['sectors'] | 'pwd' | 'solo_parents' | 'voters' | 'with_resident_id'; label: string; note: string; value: number; filter: Partial<Filters> }[] = [
    { key: 'under_1', label: t('Infants', 'Sanggol'), note: t('under 1 year', 'wala pang 1 taon'), value: s.sectors.under_1, filter: { age: 'under_1' } },
    { key: 'under_5', label: t('Under 5', 'Wala pang 5'), note: t('0–4 years', '0–4 taon'), value: s.sectors.under_5, filter: { age: 'under_5' } },
    { key: 'school_age', label: t('School age', 'Nag-aaral na edad'), note: t('5–17 years', '5–17 taon'), value: s.sectors.school_age, filter: { age: 'school_age' } },
    { key: 'children', label: t('Children', 'Mga bata'), note: t('0–17 years', '0–17 taon'), value: s.sectors.children, filter: { age: 'children' } },
    { key: 'youth', label: t('Youth (SK)', 'Kabataan (SK)'), note: t('15–30 years', '15–30 taon'), value: s.sectors.youth, filter: { age: 'youth' } },
    { key: 'working_age', label: t('Working age', 'Edad ng trabaho'), note: t('15–64 years', '15–64 taon'), value: s.sectors.working_age, filter: { age: 'working_age' } },
    { key: 'voting_age', label: t('Voting age', 'Edad ng botante'), note: t('18 and older', '18 pataas'), value: s.sectors.voting_age, filter: { age: 'voting_age' } },
    { key: 'seniors', label: t('Senior citizens', 'Senior citizen'), note: t('60 and older', '60 pataas'), value: s.sectors.seniors, filter: { age: 'seniors' } },
    { key: 'voters', label: t('Registered voters', 'Rehistradong botante'), note: t('as marked by the office', 'ayon sa tala ng opisina'), value: s.voters, filter: { flag: 'voter' } },
    { key: 'pwd', label: t('Persons with disability', 'PWD'), note: 'PWD', value: s.pwd, filter: { flag: 'pwd' } },
    { key: 'solo_parents', label: t('Solo parents', 'Solo parent'), note: 'RA 11861', value: s.solo_parents, filter: { flag: 'solo_parent' } },
    { key: 'with_resident_id', label: t('With Resident ID', 'May Resident ID'), note: t('approved IDs', 'naaprubahang ID'), value: s.with_resident_id, filter: { flag: 'with_id' } },
  ];

  return (
    <div className="space-y-6">
      {/* headline numbers */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Kpi label={t('Total population', 'Kabuuang populasyon')} value={fmt(s.total)} note={t(`as of ${formatDate(s.as_of)}`, `noong ${formatDate(s.as_of)}`)} big />
        <Kpi label={t('Male', 'Lalaki')} value={fmt(s.male)} note={pct(s.male, s.total)} swatch={MALE} onClick={onOpen && (() => onOpen({ sex: 'male' }))} />
        <Kpi label={t('Female', 'Babae')} value={fmt(s.female)} note={pct(s.female, s.total)} swatch={FEMALE} onClick={onOpen && (() => onOpen({ sex: 'female' }))} />
        <Kpi
          label={t('Households', 'Sambahayan')}
          value={s.households ? fmt(s.households) : '—'}
          note={s.households ? t(`about ${(s.total / s.households).toFixed(1)} people each`, `mga ${(s.total / s.households).toFixed(1)} tao bawat isa`) : t('add household numbers to count them', 'lagyan ng household no. para mabilang')}
        />
      </div>
      <p className="-mt-3 text-xs text-muted">
        {t('Average age', 'Karaniwang edad')} <b className="text-ink">{s.average_age ?? '—'}</b>
        {' · '}{t('Median age', 'Median na edad')} <b className="text-ink">{s.median_age ?? '—'}</b>
        {s.sex_unknown > 0 && <>{' · '}{t('Sex not recorded', 'Walang tala ng kasarian')} <b className="text-ink">{fmt(s.sex_unknown)}</b></>}
        {' · '}{t('Added this year', 'Naidagdag ngayong taon')} <b className="text-ink">{fmt(s.added_this_year)}</b>
      </p>

      {s.total === 0 && (
        <Alert tone="info" title={t('No residents counted yet', 'Wala pang nabibilang na residente')}>
          {t('Residents are counted when their account is verified, when their Resident ID is approved, or when the office adds them in the Residents list (for children and people without accounts).', 'Nabibilang ang residente kapag na-verify ang account, naaprubahan ang Resident ID, o idinagdag ng opisina sa Listahan ng residente (para sa mga bata at walang account).')}
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.25fr_1fr]">
        <Panel title={t('Age and sex', 'Edad at kasarian')} sub={t('People in each 5-year age group. Hover or tap a row for the numbers.', 'Bilang ng tao sa bawat 5-taong grupo. I-hover o i-tap ang hanay para sa bilang.')}>
          <Pyramid groups={s.pyramid} />
        </Panel>
        <Panel title={t('By purok', 'Bawat purok')} sub={t('Share of the population in each purok.', 'Bahagi ng populasyon sa bawat purok.')}>
          <Bars
            rows={s.by_purok.map((p) => ({ label: p.name, value: p.total, detail: t(`${fmt(p.male)} male, ${fmt(p.female)} female · ${fmt(p.children)} children · ${fmt(p.seniors)} seniors`, `${fmt(p.male)} lalaki, ${fmt(p.female)} babae · ${fmt(p.children)} bata · ${fmt(p.seniors)} senior`) }))}
            total={s.total}
            tableHead={[t('Purok', 'Purok'), t('People', 'Tao'), t('Male', 'Lalaki'), t('Female', 'Babae'), t('Children', 'Bata'), t('Seniors', 'Senior')]}
            tableRows={s.by_purok.map((p) => [p.name, fmt(p.total), fmt(p.male), fmt(p.female), fmt(p.children), fmt(p.seniors)])}
          />
        </Panel>
      </div>

      <Panel title={t('Groups the barangay serves', 'Mga sektor na pinagsisilbihan')} sub={onOpen ? t('Tap a group to see the people in it.', 'I-tap ang grupo para makita ang mga kasapi.') : undefined}>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {sectors.map((x) => (
            <button
              key={x.key}
              type="button"
              disabled={!onOpen}
              onClick={() => onOpen?.(x.filter)}
              className="rounded-xl border border-line bg-surface p-3.5 text-left transition enabled:hover:-translate-y-px enabled:hover:border-brand enabled:hover:shadow-sm disabled:cursor-default"
            >
              <span className="block text-xs font-semibold text-muted">{x.label}</span>
              <span className="mt-0.5 block font-[family-name:var(--font-display)] text-2xl font-bold tabular-nums text-ink">{fmt(x.value)}</span>
              <span className="block text-xs text-muted">{x.note} · {pct(x.value, s.total)}</span>
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('Civil status', 'Civil status')} sub={t('All ages.', 'Lahat ng edad.')}>
          <Bars
            rows={s.civil_status.map((c) => ({ label: t(...(CIVIL_LABEL[c.status] ?? [c.status, c.status])), value: c.count }))}
            total={s.total}
            tableHead={[t('Civil status', 'Civil status'), t('People', 'Tao')]}
            tableRows={s.civil_status.map((c) => [t(...(CIVIL_LABEL[c.status] ?? [c.status, c.status])), fmt(c.count)])}
          />
        </Panel>
        <Panel title={t('About these numbers', 'Tungkol sa mga bilang')}>
          <ul className="space-y-2 text-sm text-muted">
            <li>• {t('Counted: verified accounts, approved Resident IDs and people the office added by hand.', 'Binibilang: verified na account, naaprubahang Resident ID at idinagdag ng opisina.')}</li>
            <li>• {t(`${fmt(s.with_account)} of ${fmt(s.total)} have an account on this website.`, `${fmt(s.with_account)} sa ${fmt(s.total)} ang may account sa website na ito.`)}</li>
            <li>• {t(`Not counted: ${fmt(s.moved_out)} moved out and ${fmt(s.deceased)} deceased (kept on file).`, `Hindi binibilang: ${fmt(s.moved_out)} lumipat at ${fmt(s.deceased)} pumanaw (nakatala pa rin).`)}</li>
            <li>• {t('Ages are counted on today\'s date. Children and elderly without accounts are only counted once the office adds them.', 'Ang edad ay batay sa petsa ngayon. Ang mga bata at matatanda na walang account ay mabibilang lang kapag idinagdag ng opisina.')}</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function Kpi({ label, value, note, swatch, big, onClick }: { label: string; value: string; note?: string; swatch?: string; big?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
        {swatch && <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: swatch }} />}
        {label}
      </span>
      <span className={`mt-1 block font-[family-name:var(--font-display)] font-bold tabular-nums tracking-tight ${big ? 'text-4xl text-brand' : 'text-2xl text-ink sm:text-3xl'}`}>{value}</span>
      {note && <span className="block text-xs text-muted">{note}</span>}
    </>
  );
  const cls = `card block w-full p-3.5 text-left sm:p-5 ${big ? 'col-span-2 border-brand/30 bg-brand-soft sm:col-span-1' : ''}`;
  return onClick ? <button type="button" onClick={onClick} className={`${cls} transition hover:-translate-y-px hover:shadow`}>{body}</button> : <div className={cls}>{body}</div>;
}

function Panel({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2 className="font-bold">{title}</h2>
      {sub && <p className="mb-4 text-xs text-muted">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  );
}

function TableToggle({ show, onToggle }: { show: boolean; onToggle: () => void }) {
  const { t } = useLang();
  return (
    <button type="button" className="mt-3 text-xs font-semibold text-brand underline" onClick={onToggle} aria-expanded={show}>
      {show ? t('Show the chart', 'Ipakita ang chart') : t('Show as a table', 'Ipakita bilang table')}
    </button>
  );
}

/** Population pyramid: male to the left, female to the right, oldest on top. */
function Pyramid({ groups }: { groups: Group[] }) {
  const { t } = useLang();
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const rows = [...groups].reverse();
  const max = Math.max(1, ...groups.flatMap((g) => [g.male, g.female]));
  const unknown = groups.reduce((a, g) => a + g.unknown, 0);

  if (table) {
    return (
      <>
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-left text-xs text-muted"><th className="py-1">{t('Age', 'Edad')}</th><th className="text-right">{t('Male', 'Lalaki')}</th><th className="text-right">{t('Female', 'Babae')}</th><th className="text-right">{t('Total', 'Kabuuan')}</th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.label} className="border-t border-line"><td className="py-1">{g.label}</td><td className="text-right">{fmt(g.male)}</td><td className="text-right">{fmt(g.female)}</td><td className="text-right font-semibold">{fmt(g.male + g.female + g.unknown)}</td></tr>
            ))}
          </tbody>
        </table>
        <TableToggle show onToggle={() => setTable(false)} />
      </>
    );
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-center gap-5 text-xs font-semibold text-muted">
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: MALE }} />{t('Male', 'Lalaki')}</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: FEMALE }} />{t('Female', 'Babae')}</span>
      </div>
      <div className="grid gap-[3px]" onMouseLeave={() => setHover(null)}>
        {rows.map((g, i) => {
          const active = hover === i;
          return (
            <div
              key={g.label}
              tabIndex={0}
              role="img"
              aria-label={t(`Age ${g.label}: ${g.male} male, ${g.female} female`, `Edad ${g.label}: ${g.male} lalaki, ${g.female} babae`)}
              className={`relative grid cursor-default grid-cols-[1fr_52px_1fr] items-center rounded outline-none ${active ? 'bg-canvas' : ''} focus-visible:ring-2 focus-visible:ring-brand`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => setHover(active ? null : i)}
            >
              {/* male: grows to the left from the centre */}
              <div className="flex h-[18px] items-center justify-end gap-1.5">
                <span className={`text-[0.68rem] tabular-nums ${active ? 'font-bold text-ink' : 'text-muted'}`}>{g.male ? fmt(g.male) : ''}</span>
                <span className="h-[14px] rounded-l-[4px]" style={{ width: `${(g.male / max) * 80}%`, minWidth: g.male ? 2 : 0, background: MALE, opacity: hover === null || active ? 1 : 0.55 }} />
              </div>
              <span className="text-center text-[0.68rem] font-semibold tabular-nums text-muted">{g.label}</span>
              <div className="flex h-[18px] items-center gap-1.5">
                <span className="h-[14px] rounded-r-[4px]" style={{ width: `${(g.female / max) * 80}%`, minWidth: g.female ? 2 : 0, background: FEMALE, opacity: hover === null || active ? 1 : 0.55 }} />
                <span className={`text-[0.68rem] tabular-nums ${active ? 'font-bold text-ink' : 'text-muted'}`}>{g.female ? fmt(g.female) : ''}</span>
              </div>
              {active && (
                <div className="pointer-events-none absolute -top-9 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg">
                  <b>{t(`Age ${g.label}`, `Edad ${g.label}`)}</b> · {fmt(g.male)} {t('male', 'lalaki')} · {fmt(g.female)} {t('female', 'babae')}{g.unknown ? ` · ${fmt(g.unknown)} ?` : ''}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {unknown > 0 && <p className="mt-2 text-xs text-muted">{t(`${fmt(unknown)} people with no sex recorded are not drawn.`, `${fmt(unknown)} tao na walang tala ng kasarian ang hindi naiguhit.`)}</p>}
      <TableToggle show={false} onToggle={() => setTable(true)} />
    </>
  );
}

/** Horizontal bars for one measure, with the number and share printed. */
function Bars({ rows, total, tableHead, tableRows }: { rows: { label: string; value: number; detail?: string }[]; total: number; tableHead: string[]; tableRows: string[][] }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (table) {
    return (
      <>
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-left text-xs text-muted">{tableHead.map((h, i) => <th key={h} className={`py-1 ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{tableRows.map((r) => <tr key={r[0]} className="border-t border-line">{r.map((c, i) => <td key={i} className={`py-1 ${i ? 'text-right' : ''}`}>{c}</td>)}</tr>)}</tbody>
        </table>
        <TableToggle show onToggle={() => setTable(false)} />
      </>
    );
  }
  return (
    <>
      <div className="grid gap-2.5" onMouseLeave={() => setHover(null)}>
        {rows.map((r, i) => (
          <div key={r.label} className="relative" onMouseEnter={() => setHover(i)} tabIndex={0} onFocus={() => setHover(i)} onBlur={() => setHover(null)} aria-label={`${r.label}: ${r.value} (${pct(r.value, total)})${r.detail ? `. ${r.detail}` : ''}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-ink">{r.label}</span>
              <span className="tabular-nums text-muted"><b className="text-ink">{fmt(r.value)}</b> · {pct(r.value, total)}</span>
            </div>
            <div className="h-3 rounded-[4px] bg-canvas">
              <div className="h-3 rounded-[4px] transition-[width]" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 3 : 0, background: BAR, opacity: hover === null || hover === i ? 1 : 0.55 }} />
            </div>
            {hover === i && r.detail && <p className="mt-1 text-xs text-muted">{r.detail}</p>}
          </div>
        ))}
      </div>
      <TableToggle show={false} onToggle={() => setTable(true)} />
    </>
  );
}

// ================================================================ residents list

type Filters = { q: string; purok: string; sex: string; age: string; flag: string; status: string };
const NO_FILTERS: Filters = { q: '', purok: '', sex: '', age: '', flag: '', status: 'active' };

type Resident = {
  id: string;
  profile_id: string | null;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  suffix: string | null;
  birthdate: string;
  age: number;
  sex: 'male' | 'female' | null;
  civil_status: string | null;
  place_of_birth: string | null;
  purok_id: string | null;
  purok_name: string | null;
  address: string | null;
  household_no: string | null;
  phone: string | null;
  occupation: string | null;
  tin: string | null;
  blood_type: string | null;
  weight: string | null;
  height: string | null;
  is_voter: boolean;
  is_pwd: boolean;
  is_solo_parent: boolean;
  is_pregnant?: boolean;
  needs_evacuation_help?: boolean;
  emergency_name: string | null;
  emergency_address: string | null;
  emergency_tel: string | null;
  emergency_relationship: string | null;
  resident_id_number: string | null;
  resident_id_issued_at: string | null;
  source: 'account' | 'resident_id' | 'manual';
  status: 'active' | 'moved_out' | 'deceased';
  status_date: string | null;
  status_note: string | null;
  notes: string | null;
  profile: { email: string; status: string } | null;
};

const AGE_OPTIONS: [string, string, string][] = [
  ['under_1', 'Infants (under 1)', 'Sanggol (wala pang 1)'],
  ['under_5', 'Under 5', 'Wala pang 5'],
  ['school_age', 'School age (5–17)', 'Nag-aaral (5–17)'],
  ['children', 'Children (0–17)', 'Mga bata (0–17)'],
  ['youth', 'Youth (15–30)', 'Kabataan (15–30)'],
  ['working_age', 'Working age (15–64)', 'Edad ng trabaho (15–64)'],
  ['adults', 'Adults (18–59)', 'Nasa hustong gulang (18–59)'],
  ['voting_age', 'Voting age (18+)', 'Edad ng botante (18+)'],
  ['seniors', 'Seniors (60+)', 'Senior (60+)'],
];
const FLAG_OPTIONS: [string, string, string][] = [
  ['voter', 'Registered voters', 'Rehistradong botante'],
  ['pwd', 'PWD', 'PWD'],
  ['solo_parent', 'Solo parents', 'Solo parent'],
  ['with_id', 'With Resident ID', 'May Resident ID'],
  ['no_id', 'No Resident ID yet', 'Wala pang Resident ID'],
  ['no_account', 'No account', 'Walang account'],
];

function ResidentsList({ preset, startAdding }: { preset: Partial<Filters>; startAdding?: boolean }) {
  const { t } = useLang();
  const { bootstrap } = useAuth();
  const [filters, setFilters] = useState<Filters>({ ...NO_FILTERS, ...preset });
  const [q, setQ] = useState(preset.q ?? '');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ residents: Resident[]; total: number; page_size: number } | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Resident | 'new' | null>(startAdding ? 'new' : null);
  const [reload, setReload] = useState(0);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v);
    return p.toString();
  }, [filters]);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => (f.q === q.trim() ? f : { ...f, q: q.trim() })), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [query]);
  useEffect(() => {
    setError('');
    api<{ residents: Resident[]; total: number; page_size: number }>(`/manage/residents?${query}&page=${page}`)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [query, page, reload]);

  const set = (k: keyof Filters, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const active = Object.entries(filters).some(([k, v]) => v && !(k === 'status' && v === 'active'));

  if (editing) {
    return (
      <ResidentForm
        resident={editing === 'new' ? null : editing}
        onClose={(changed) => { setEditing(null); if (changed) setReload((n) => n + 1); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1">
            <label htmlFor="r-q" className="field-label">{t('Search', 'Maghanap')}</label>
            <input id="r-q" className="field-input" placeholder={t('Name, Resident ID no. or household no.', 'Pangalan, Resident ID no. o household no.')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button className="btn-primary" onClick={() => setEditing('new')}>+ {t('Add a resident', 'Magdagdag ng residente')}</button>
          <button className="btn-secondary" onClick={() => downloadFile(`/manage/residents/export?${query}`, 'residents.csv')}>{t('Export CSV', 'I-export (CSV)')}</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Select label="Purok" value={filters.purok} onChange={(v) => set('purok', v)} options={[['', t('All puroks', 'Lahat ng purok')], ...(bootstrap?.puroks.map((p) => [p.id, p.name] as [string, string]) ?? []), ['none', t('No purok recorded', 'Walang purok')]]} />
          <Select label={t('Sex', 'Kasarian')} value={filters.sex} onChange={(v) => set('sex', v)} options={[['', t('All', 'Lahat')], ['male', t('Male', 'Lalaki')], ['female', t('Female', 'Babae')], ['unknown', t('Not recorded', 'Walang tala')]]} />
          <Select label={t('Age group', 'Grupo ng edad')} value={filters.age} onChange={(v) => set('age', v)} options={[['', t('All ages', 'Lahat ng edad')], ...AGE_OPTIONS.map(([k, en, fil]) => [k, t(en, fil)] as [string, string])]} />
          <Select label={t('Group', 'Grupo')} value={filters.flag} onChange={(v) => set('flag', v)} options={[['', t('Everyone', 'Lahat')], ...FLAG_OPTIONS.map(([k, en, fil]) => [k, t(en, fil)] as [string, string])]} />
          <Select label={t('Status', 'Katayuan')} value={filters.status} onChange={(v) => set('status', v)} options={[['active', t('Living here', 'Nakatira rito')], ['moved_out', t('Moved out', 'Lumipat')], ['deceased', t('Deceased', 'Pumanaw')]]} />
        </div>
        {active && <button className="text-xs font-semibold text-brand underline" onClick={() => { setQ(''); setFilters(NO_FILTERS); }}>{t('Clear filters', 'Alisin ang filter')}</button>}
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto p-0">
          <p className="border-b border-line px-4 py-3 text-sm text-muted"><b className="text-ink">{fmt(data.total)}</b> {t(data.total === 1 ? 'person' : 'people', 'tao')}</p>
          {data.residents.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">{t('Nobody matches these filters.', 'Walang tumugma sa filter.')}</p>
          ) : (
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="px-4 py-2">{t('Name', 'Pangalan')}</th>
                  <th className="px-2 text-right">{t('Age', 'Edad')}</th>
                  <th className="px-2">{t('Sex', 'Kasarian')}</th>
                  <th className="px-2">Purok</th>
                  <th className="px-2">{t('Resident ID', 'Resident ID')}</th>
                  <th className="px-2">{t('Account', 'Account')}</th>
                  <th className="px-4" />
                </tr>
              </thead>
              <tbody>
                {data.residents.map((r) => (
                  <tr key={r.id} className="border-t border-line hover:bg-canvas">
                    <td className="px-4 py-2.5">
                      <b className="text-ink">{r.last_name}, {r.first_name}{r.middle_name ? ` ${r.middle_name[0]}.` : ''}{r.suffix ? ` ${r.suffix}` : ''}</b>
                      <span className="block text-xs text-muted">
                        {formatDate(r.birthdate)}
                        {r.household_no && ` · HH ${r.household_no}`}
                        {r.is_pwd && ' · PWD'}{r.is_solo_parent && ` · ${t('Solo parent', 'Solo parent')}`}{r.is_voter && ` · ${t('Voter', 'Botante')}`}
                        {r.age >= 60 && ` · ${t('Senior', 'Senior')}`}
                      </span>
                    </td>
                    <td className="px-2 text-right tabular-nums">{r.age}</td>
                    <td className="px-2">{r.sex === 'male' ? t('Male', 'Lalaki') : r.sex === 'female' ? t('Female', 'Babae') : '—'}</td>
                    <td className="px-2">{r.purok_name ?? '—'}</td>
                    <td className="px-2 font-mono text-xs">{r.resident_id_number ?? '—'}</td>
                    <td className="px-2 text-xs">{r.profile_id ? <span className="rounded-full bg-ok-soft px-2 py-0.5 font-semibold text-ok">{r.profile?.status === 'verified' ? t('Verified', 'Verified') : r.profile?.status ?? t('Yes', 'Oo')}</span> : <span className="text-muted">{t('None', 'Wala')}</span>}</td>
                    <td className="px-4 text-right"><button className="font-semibold text-brand underline" onClick={() => setEditing(r)}>{t('Open', 'Buksan')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
              <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← {t('Previous', 'Nakaraan')}</button>
              <span className="text-muted">{t(`Page ${page} of ${pages}`, `Pahina ${page} ng ${pages}`)}</span>
              <button className="btn-secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t('Next', 'Susunod')} →</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  const id = `sel-${label.replace(/\W/g, '')}`;
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <select id={id} className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

// ================================================================ add / edit one person

type FormState = Record<string, string | boolean>;
const TEXT_FIELDS = ['last_name', 'first_name', 'middle_name', 'suffix', 'birthdate', 'sex', 'civil_status', 'place_of_birth', 'purok_id', 'address', 'household_no', 'phone', 'occupation', 'tin', 'blood_type', 'weight', 'height', 'emergency_name', 'emergency_address', 'emergency_tel', 'emergency_relationship', 'notes'] as const;

function ResidentForm({ resident, onClose }: { resident: Resident | null; onClose: (changed: boolean) => void }) {
  const { t } = useLang();
  const { bootstrap } = useAuth();
  const [form, setForm] = useState<FormState>(() => {
    const f: FormState = {};
    for (const k of TEXT_FIELDS) f[k] = String((resident as unknown as Record<string, unknown> | null)?.[k] ?? '');
    f.is_voter = !!resident?.is_voter;
    f.is_pwd = !!resident?.is_pwd;
    f.is_solo_parent = !!resident?.is_solo_parent;
    f.is_pregnant = !!resident?.is_pregnant;
    f.needs_evacuation_help = !!resident?.needs_evacuation_help;
    return f;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (resident) await api(`/manage/residents/${resident.id}`, { method: 'PUT', json: form });
      else await api('/manage/residents', { method: 'POST', json: form });
      onClose(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status: 'active' | 'moved_out' | 'deceased') => {
    if (!resident) return;
    let note: string | null = null;
    if (status !== 'active') {
      note = window.prompt(status === 'moved_out' ? t('Where did they move? (optional)', 'Saan lumipat? (opsyonal)') : t('Note (optional), e.g. date of death or certificate no.', 'Tala (opsyonal), hal. petsa ng pagpanaw'));
      if (note === null) return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/manage/residents/${resident.id}/status`, { method: 'POST', json: { status, note: note ?? '' } });
      onClose(true);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (!resident || !window.confirm(t('Make a new temporary password for this person? Give it to them in person.', 'Gumawa ng bagong pansamantalang password? Ibigay nang personal.'))) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ password: string }>(`/manage/residents/${resident.id}/reset-password`, { method: 'POST' });
      setTempPassword(r.password);
      setNotice('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const text = (k: string, label: string, opts: { required?: boolean; type?: string; placeholder?: string; wide?: boolean } = {}) => (
    <div className={opts.wide ? 'sm:col-span-2' : ''}>
      <label htmlFor={`rf-${k}`} className="field-label">{label}{!opts.required && <span className="font-normal text-muted"> ({t('optional', 'opsyonal')})</span>}</label>
      <input id={`rf-${k}`} className="field-input" type={opts.type ?? 'text'} required={opts.required} placeholder={opts.placeholder} value={String(form[k] ?? '')} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  const select = (k: string, label: string, options: [string, string][]) => (
    <div>
      <label htmlFor={`rf-${k}`} className="field-label">{label}</label>
      <select id={`rf-${k}`} className="field-input" value={String(form[k] ?? '')} onChange={(e) => set(k, e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
  const check = (k: string, label: string) => (
    <label className="flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm">
      <input type="checkbox" className="h-4 w-4" checked={!!form[k]} onChange={(e) => set(k, e.target.checked)} />
      {label}
    </label>
  );

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary" onClick={() => onClose(false)}>← {t('Back to the list', 'Bumalik sa listahan')}</button>
        <h2 className="text-lg font-bold">{resident ? `${resident.first_name} ${resident.last_name}` : t('Add a resident', 'Magdagdag ng residente')}</h2>
      </div>

      {resident && (
        <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span><span className="text-muted">{t('Age', 'Edad')}:</span> <b>{resident.age}</b></span>
          <span><span className="text-muted">{t('Resident ID', 'Resident ID')}:</span> <b className="font-mono">{resident.resident_id_number ?? '—'}</b>{resident.resident_id_issued_at && <span className="text-muted"> ({formatDate(resident.resident_id_issued_at)})</span>}</span>
          <span><span className="text-muted">{t('Account', 'Account')}:</span> <b>{resident.profile ? (resident.profile.email.endsWith('@no-email.invalid') ? t('yes, signs in with the ID number', 'oo, nagsa-sign in gamit ang ID number') : resident.profile.email) : t('none', 'wala')}</b></span>
          <span><span className="text-muted">{t('From', 'Mula sa')}:</span> <b>{resident.source === 'resident_id' ? t('Resident ID', 'Resident ID') : resident.source === 'account' ? t('verified account', 'verified account') : t('added by the office', 'idinagdag ng opisina')}</b></span>
          {resident.status !== 'active' && <span className="rounded-full bg-warn-soft px-2 py-0.5 font-semibold text-warn">{resident.status === 'moved_out' ? t('Moved out', 'Lumipat') : t('Deceased', 'Pumanaw')}{resident.status_date && ` · ${formatDate(resident.status_date)}`}{resident.status_note && ` · ${resident.status_note}`}</span>}
        </div>
      )}
      {resident?.source === 'resident_id' && <Alert tone="info">{t('These details came from the approved Resident ID. Changes here do not change the printed card.', 'Galing ang detalye sa naaprubahang Resident ID. Hindi nito binabago ang naka-print na card.')}</Alert>}
      {tempPassword && (
        <Alert tone="warn" title={t('Temporary password', 'Pansamantalang password')}>
          <span className="font-mono text-lg font-bold">{tempPassword}</span>
          <span className="block text-xs">{t('Shown only once. Give it to the person; they can change it in Settings after signing in.', 'Isang beses lang ipapakita. Ibigay sa tao; puwede nilang palitan sa Settings.')}</span>
        </Alert>
      )}
      {notice && <Alert tone="ok">{notice}</Alert>}

      <section className="card">
        <h3 className="mb-3 font-bold">{t('Person', 'Tao')}</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {text('last_name', t('Last name', 'Apelyido'), { required: true })}
          {text('first_name', t('First name', 'Pangalan'), { required: true })}
          {text('middle_name', t('Middle name', 'Gitnang pangalan'))}
          {select('suffix', 'Suffix', [['', t('None', 'Wala')], ...['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].map((x) => [x, x] as [string, string])])}
          {text('birthdate', t('Date of birth', 'Petsa ng kapanganakan'), { required: true, type: 'date' })}
          {select('sex', t('Sex', 'Kasarian'), [['', '—'], ['male', t('Male', 'Lalaki')], ['female', t('Female', 'Babae')]])}
          {select('civil_status', 'Civil status', [['', '—'], ...Object.entries(CIVIL_LABEL).filter(([k]) => k !== 'not_recorded').map(([k, [en, fil]]) => [k, t(en, fil)] as [string, string])])}
          {text('place_of_birth', t('Place of birth', 'Lugar ng kapanganakan'))}
        </div>
      </section>

      <section className="card">
        <h3 className="mb-3 font-bold">{t('Home', 'Tahanan')}</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {select('purok_id', 'Purok', [['', '—'], ...(bootstrap?.puroks.map((p) => [p.id, p.name] as [string, string]) ?? [])])}
          {text('address', t('Address', 'Tirahan'), { wide: true })}
          {text('household_no', t('Household no.', 'Household no.'), { placeholder: t('same for everyone in the house', 'pareho sa lahat sa bahay') })}
          {text('phone', t('Phone', 'Telepono'))}
          {text('occupation', t('Occupation', 'Trabaho'))}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {check('is_voter', t('Registered voter here', 'Rehistradong botante rito'))}
          {check('is_pwd', t('Person with disability (PWD)', 'Taong may kapansanan (PWD)'))}
          {check('is_solo_parent', t('Solo parent', 'Solo parent'))}
          {check('is_pregnant', t('Pregnant', 'Buntis'))}
          {check('needs_evacuation_help', t('Bedridden or needs help to evacuate', 'Nakaratay o kailangang tulungan sa paglikas'))}
        </div>
      </section>

      <section className="card">
        <h3 className="mb-3 font-bold">{t('ID details and emergency contact', 'Detalye ng ID at emergency contact')}</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {text('tin', 'TIN')}
          {select('blood_type', t('Blood type', 'Blood type'), [['', '—'], ...['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((x) => [x, x] as [string, string])])}
          {text('weight', t('Weight', 'Timbang'))}
          {text('height', t('Height', 'Taas'))}
          {text('emergency_name', t('Emergency contact', 'Emergency contact'))}
          {text('emergency_relationship', t('Relationship', 'Relasyon'))}
          {text('emergency_tel', t('Their phone', 'Kanilang telepono'))}
          {text('emergency_address', t('Their address', 'Kanilang tirahan'))}
        </div>
        <div className="mt-4">
          <label htmlFor="rf-notes" className="field-label">{t('Office notes', 'Tala ng opisina')} <span className="font-normal text-muted">({t('optional, staff only', 'opsyonal, staff lang')})</span></label>
          <textarea id="rf-notes" className="field-input min-h-20" value={String(form.notes ?? '')} onChange={(e) => set('notes', e.target.value)} />
        </div>
      </section>

      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary min-w-40" disabled={busy}>{busy ? t('Saving…', 'Sine-save…') : resident ? t('Save changes', 'I-save') : t('Add to the list', 'Idagdag sa listahan')}</button>
        <button type="button" className="btn-secondary" onClick={() => onClose(false)}>{t('Cancel', 'Kanselahin')}</button>
        {resident && (
          <span className="ml-auto flex flex-wrap gap-2">
            {resident.profile_id && <button type="button" className="btn-secondary" disabled={busy} onClick={resetPassword}>{t('Reset password', 'I-reset ang password')}</button>}
            {resident.status === 'active' ? (
              <>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setStatus('moved_out')}>{t('Mark as moved out', 'Markahang lumipat')}</button>
                <button type="button" className="btn-secondary text-danger" disabled={busy} onClick={() => setStatus('deceased')}>{t('Mark as deceased', 'Markahang pumanaw')}</button>
              </>
            ) : (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setStatus('active')}>{t('Living here again', 'Nakatira na ulit dito')}</button>
            )}
          </span>
        )}
      </div>
    </form>
  );
}
