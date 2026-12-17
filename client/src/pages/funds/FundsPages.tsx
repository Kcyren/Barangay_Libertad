import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { peso } from '../../components/services';
import { useFeature } from '../../lib/useFeature';
import { useLang } from '../../lib/i18n';

const apiBase = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Fees = {
  documents: { id: string; slug: string; name: string; category: string; requires_payment: boolean; amount: number }[];
  items: PaymentItem[];
};
type PaymentItem = { id: string; name: string; description: string | null; requires_payment: boolean; amount: number; unit: string | null; category: string; is_active?: boolean; sort_order?: number };
type Entry = {
  id: string;
  kind: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  reference_no: string | null;
  payee_or_source: string | null;
  receipt_url: string | null;
  automatic: boolean;
  voided_at: string | null;
  void_reason: string | null;
};
type Report = {
  period: string;
  totals: { income: number; expense: number; difference: number };
  by_category: { kind: string; category: string; total: number; count: number }[];
  entries: Entry[];
};

// ---------------------------------------------------------------------
// Fees list: what needs payment and what is free (guests can see it)
// ---------------------------------------------------------------------
export function FeesList({ linkToRequest = false }: { linkToRequest?: boolean }) {
  const [data, setData] = useState<Fees | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Fees>('/fees').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const price = (paid: boolean, amount: number, unit?: string | null) =>
    paid ? (amount > 0 ? `${peso(amount)}${unit ? ` ${unit}` : ''}` : 'Paid (ask the hall)') : 'Free';
  return (
    <div className="space-y-4">
      <section>
        <h3 className="mb-2 font-semibold">Documents and certificates</h3>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {data.documents.map((d) => (
            <li key={d.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-3 py-2">
              {linkToRequest ? <Link to={`/services/request/${d.slug}`} className="text-brand underline">{d.name}</Link> : <span>{d.name}</span>}
              <span className={d.requires_payment ? 'font-semibold' : 'rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-semibold text-ok'}>
                {price(d.requires_payment, d.amount)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {data.items.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">Other charges</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {data.items.map((i) => (
              <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  {i.name}
                  {i.description && <span className="block text-xs text-muted">{i.description}</span>}
                </span>
                <span className={i.requires_payment ? 'font-semibold' : 'rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-semibold text-ok'}>
                  {price(i.requires_payment, i.amount, i.unit)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-muted">Pay only at the barangay hall and always ask for an official receipt (OR). Seniors, PWDs, indigents and others may be exempt for some documents.</p>
    </div>
  );
}

// ---------------------------------------------------------------------
// Public funds report
// ---------------------------------------------------------------------
function usePeriod() {
  const [params, setParams] = useSearchParams();
  const now = new Date();
  const year = Number(params.get('year') ?? now.getFullYear());
  const month = params.get('month') ?? '';
  const set = (y: number, m: string) => setParams(m ? { year: String(y), month: m } : { year: String(y) }, { replace: true });
  return { year, month, set };
}

function PeriodPicker({ year, month, set }: ReturnType<typeof usePeriod>) {
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => thisYear - i);
  return (
    <div className="flex flex-wrap gap-2">
      <label className="sr-only" htmlFor="fy">Year</label>
      <select id="fy" className="field-input w-auto" value={year} onChange={(e) => set(Number(e.target.value), month)}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <label className="sr-only" htmlFor="fm">Month</label>
      <select id="fm" className="field-input w-auto" value={month} onChange={(e) => set(year, e.target.value)}>
        <option value="">Whole year</option>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
    </div>
  );
}

function useReport(year: number, month: string) {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const query = `year=${year}${month ? `&month=${month}` : ''}`;
  const load = useCallback(() => {
    setData(null);
    api<Report>(`/funds?${query}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [query]);
  useEffect(load, [load]);
  return { data, error, load, query };
}

function Totals({ t }: { t: Report['totals'] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="card"><p className="text-sm text-muted">Money in</p><p className="text-2xl font-bold text-ok">{peso(t.income)}</p></div>
      <div className="card"><p className="text-sm text-muted">Money out</p><p className="text-2xl font-bold text-danger">{peso(t.expense)}</p></div>
      <div className="card"><p className="text-sm text-muted">Difference</p><p className="text-2xl font-bold">{peso(t.difference)}</p></div>
    </div>
  );
}

function EntryList({ entries, onVoid }: { entries: Entry[]; onVoid?: (e: Entry) => void }) {
  if (!entries.length) return <p className="text-muted">Nothing recorded for this period.</p>;
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <li key={e.id} className={`card ${e.voided_at ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">
                <span className={e.voided_at ? 'line-through' : ''}>{e.description}</span>
                {e.automatic && <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-normal text-muted">auto</span>}
              </p>
              <p className="text-sm text-muted">
                {formatDate(e.entry_date)} · {e.category}
                {e.payee_or_source && ` · ${e.kind === 'income' ? 'From' : 'To'}: ${e.payee_or_source}`}
                {e.reference_no && ` · Ref ${e.reference_no}`}
              </p>
              {e.voided_at && <p className="text-sm text-danger">Voided: {e.void_reason}</p>}
              {e.receipt_url && <a href={e.receipt_url} target="_blank" rel="noreferrer" className="text-sm text-brand underline">View receipt</a>}
            </div>
            <div className="text-right">
              <p className={`text-lg font-bold ${e.kind === 'income' ? 'text-ok' : 'text-danger'}`}>{e.kind === 'income' ? '+' : '−'}{peso(e.amount)}</p>
              {onVoid && !e.voided_at && !e.automatic && <button className="btn-secondary mt-1 text-sm" onClick={() => onVoid(e)}>Void</button>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Validated default categorical slots 1 and 2 (dataviz palette): money in = blue, money out = orange.
const IN_COLOR = '#257de0';
const OUT_COLOR = '#f47230';

function monthly(entries: Entry[]) {
  const rows = MONTHS.map((m) => ({ month: m, income: 0, expense: 0 }));
  for (const e of entries) {
    if (e.voided_at) continue;
    const i = Number(e.entry_date.slice(5, 7)) - 1;
    const row = rows[i];
    if (row) row[e.kind] = Math.round((row[e.kind] + e.amount) * 100) / 100;
  }
  return rows;
}

/** Grouped bars, one pair per month. Hover or focus a bar for the exact amount. */
function MonthlyChart({ entries }: { entries: Entry[] }) {
  const { t } = useLang();
  const rows = monthly(entries);
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, r.expense]));
  const [hover, setHover] = useState<string | null>(null);
  return (
    <figure className="card">
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{t('Money in and out each month', 'Pumasok at lumabas na pera bawat buwan')}</span>
        <span className="flex gap-4 text-sm">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: IN_COLOR }} />{t('In', 'Pumasok')}</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: OUT_COLOR }} />{t('Out', 'Lumabas')}</span>
        </span>
      </figcaption>
      <div className="relative">
        <p className="h-5 text-sm text-muted" aria-live="polite">{hover ?? ''}</p>
        <div className="flex h-44 items-end gap-1 border-b border-line sm:gap-2" role="img" aria-label={t('Bar chart of money in and out per month. The table below has the same numbers.', 'Bar chart ng pera bawat buwan. Nasa table sa ibaba ang parehong numero.')}>
          {rows.map((r) => (
            <div key={r.month} className="flex h-full flex-1 items-end justify-center gap-[2px]">
              {(['income', 'expense'] as const).map((k) => {
                const v = r[k];
                const label = `${r.month}: ${k === 'income' ? t('in', 'pumasok') : t('out', 'lumabas')} ${peso(v)}`;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-label={label}
                    onMouseEnter={() => setHover(label)}
                    onFocus={() => setHover(label)}
                    onMouseLeave={() => setHover(null)}
                    className="relative h-full w-full max-w-4 cursor-default"
                  >
                    <span
                      className="absolute inset-x-0 bottom-0 rounded-t"
                      style={{ height: `${v > 0 ? Math.max(2, (v / max) * 100) : 0}%`, background: k === 'income' ? IN_COLOR : OUT_COLOR }}
                    />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1 text-center text-[0.65rem] text-muted sm:gap-2">
          {rows.map((r) => <span key={r.month} className="flex-1">{r.month.slice(0, 3)}</span>)}
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-brand">{t('Show as a table', 'Ipakita bilang table')}</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr className="text-muted"><th className="py-1">{t('Month', 'Buwan')}</th><th className="text-right">{t('In', 'Pumasok')}</th><th className="text-right">{t('Out', 'Lumabas')}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-t border-line"><td className="py-1">{r.month}</td><td className="text-right">{peso(r.income)}</td><td className="text-right">{peso(r.expense)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Horizontal bars for one side (in or out), largest first, with the amount and share written out. */
function CategoryBars({ title, list, color, total }: { title: string; list: Report['by_category']; color: string; total: number }) {
  const { t } = useLang();
  const max = Math.max(1, ...list.map((c) => c.total));
  return (
    <section className="card">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {list.length === 0 && <p className="text-sm text-muted">{t('Nothing recorded yet.', 'Wala pang naitala.')}</p>}
      <ul className="space-y-3">
        {list.map((c) => (
          <li key={c.category} title={`${c.category}: ${peso(c.total)} (${c.count})`}>
            <div className="flex justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">{c.category}</span>
              <span className="shrink-0 font-semibold">{peso(c.total)} <span className="font-normal text-muted">· {total > 0 ? Math.round((c.total / total) * 100) : 0}%</span></span>
            </div>
            <div className="mt-1 h-2.5 rounded bg-canvas">
              <div className="h-full rounded" style={{ width: `${Math.max(2, (c.total / max) * 100)}%`, background: color }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Change({ now, before }: { now: number; before: number | null }) {
  const { t } = useLang();
  if (before === null) return null;
  if (before === 0) return <p className="mt-1 text-xs text-muted">{t('No record last year', 'Walang tala noong nakaraang taon')}</p>;
  const pct = Math.round(((now - before) / before) * 100);
  return (
    <p className="mt-1 text-xs text-muted">
      {pct === 0 ? t('Same as last year', 'Pareho noong nakaraang taon') : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${t('vs last year', 'kumpara noong nakaraang taon')} (${peso(before)})`}
    </p>
  );
}

const GLOSSARY: [string, string, string][] = [
  ['Money in (income)', 'Pera na pumasok', 'Money the barangay received: its share from the national government (NTA), tax shares, fees, donations and grants. / Perang natanggap ng barangay: bahagi mula sa national government (NTA), buwis, bayarin, donasyon at grants.'],
  ['Money out (expense)', 'Pera na lumabas', 'Money the barangay paid out: honoraria, supplies, repairs, aid and projects. / Perang ginastos ng barangay: honoraria, gamit, pagkukumpuni, tulong at proyekto.'],
  ['NTA (National Tax Allotment)', 'NTA', "The barangay's share of national taxes, its biggest source of money. / Bahagi ng barangay sa buwis ng bansa; pinakamalaking pinagkukunan ng pera."],
  ['20% Development Fund', '20% Development Fund', 'At least 20% of the NTA must go to development projects like roads and drainage. / Hindi bababa sa 20% ng NTA ay para sa mga proyekto gaya ng kalsada at kanal.'],
  ['SK Fund', 'SK Fund', '10% of the barangay budget is set aside for youth programs run by the Sangguniang Kabataan. / 10% ng budget ng barangay ay para sa mga programa ng kabataan (SK).'],
  ['MOOE', 'MOOE', 'Maintenance and Other Operating Expenses: day-to-day costs like electricity, supplies and fuel. / Pang-araw-araw na gastos gaya ng kuryente, gamit at gasolina.'],
  ['Capital outlay', 'Capital outlay', 'Spending on things that last more than a year, like buildings and equipment. / Gastos sa mga bagay na tumatagal nang higit isang taon, gaya ng gusali at kagamitan.'],
  ['OR (Official Receipt)', 'OR (Opisyal na resibo)', 'Always ask for one when you pay at the barangay hall. / Laging humingi nito kapag nagbayad sa barangay hall.'],
  ['Voided entry', 'Na-void na tala', 'A mistake that was corrected. It is never erased, so anyone can check it. / Maling tala na itinama. Hindi ito binubura para masuri ng lahat.'],
];

export function FundsPage() {
  const on = useFeature();
  const { t, lang } = useLang();
  const period = usePeriod();
  const { data, error, query } = useReport(period.year, period.month);
  const [prev, setPrev] = useState<Report['totals'] | null>(null);
  useEffect(() => {
    setPrev(null);
    if (period.month) return;
    api<Report>(`/funds?year=${period.year - 1}`).then((r) => setPrev(r.totals)).catch(() => undefined);
  }, [period.year, period.month]);

  if (!on('funds')) return <Alert>{t('This page is turned off.', 'Naka-off ang pahinang ito.')}</Alert>;
  const income = data?.by_category.filter((c) => c.kind === 'income') ?? [];
  const expense = data?.by_category.filter((c) => c.kind === 'expense') ?? [];
  const label = period.month ? `${MONTHS[Number(period.month) - 1]} ${period.year}` : String(period.year);

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-3xl border-l-4 border-[#c6a676] bg-gradient-to-br from-[#18394e] to-[#10263c] text-white shadow-[0_18px_40px_-20px_rgba(16,38,60,0.55)]">
        <div className="px-5 py-8 sm:px-8 sm:py-10">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] opacity-80">{t('Transparency board', 'Transparency board')} · {label}</p>
          <h1 className="mt-2 max-w-2xl text-3xl font-bold leading-tight sm:text-4xl">
            {t('Where the barangay’s money comes from and where it goes.', 'Saan galing at saan napupunta ang pera ng barangay.')}
          </h1>
          <p className="mt-3 max-w-2xl opacity-90">
            {t('Every peso recorded by the barangay, in plain words. Anyone can view, print and download this, no account needed.', 'Bawat pisong naitala ng barangay, sa simpleng salita. Puwedeng tingnan, i-print at i-download ng kahit sino, kahit walang account.')}
          </p>
          <div className="mt-5 flex flex-wrap gap-2 no-print">
            <a className="inline-flex min-h-11 items-center rounded-xl bg-[#e9dcc0] px-4 text-sm font-bold text-[#203a47]" href={`${apiBase}/api/funds?${query}&format=csv`} download>{t('Download (CSV / Excel)', 'I-download (CSV / Excel)')}</a>
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-white/40 px-4 font-semibold" onClick={() => window.print()}>{t('Print one-page summary', 'I-print ang buod')}</button>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <PeriodPicker {...period} />
        <a href="#glossary" className="text-sm text-brand underline">{t('What do these words mean?', 'Ano ang ibig sabihin ng mga salitang ito?')}</a>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card border-t-4" style={{ borderTopColor: IN_COLOR }}>
              <p className="eyebrow">{t('Money in', 'Pumasok na pera')}</p>
              <p className="stat-value mt-1">{peso(data.totals.income)}</p>
              <Change now={data.totals.income} before={prev?.income ?? null} />
            </div>
            <div className="card border-t-4" style={{ borderTopColor: OUT_COLOR }}>
              <p className="eyebrow">{t('Money out', 'Lumabas na pera')}</p>
              <p className="stat-value mt-1">{peso(data.totals.expense)}</p>
              <Change now={data.totals.expense} before={prev?.expense ?? null} />
            </div>
            <div className="card border-t-4 border-t-ink">
              <p className="eyebrow">{t('Left (in minus out)', 'Natira (pumasok bawas lumabas)')}</p>
              <p className="stat-value mt-1">{peso(data.totals.difference)}</p>
              <p className="mt-1 text-xs text-muted">{t('For this period only, not the bank balance.', 'Para sa panahong ito lamang, hindi ang laman ng bangko.')}</p>
            </div>
          </div>

          <div className="card bg-brand-soft">
            <h2 className="font-semibold">{t('How to read this page', 'Paano basahin ang pahinang ito')}</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              <li>{t('Pick a year or month above.', 'Pumili ng taon o buwan sa itaas.')}</li>
              <li>{t('The three cards show the totals. The arrows compare with last year.', 'Ang tatlong card ang kabuuan. Ang arrow ay paghahambing sa nakaraang taon.')}</li>
              <li>{t('The bars show where money came from and where it went, biggest first.', 'Ipinapakita ng mga bar kung saan galing at saan napunta ang pera, mula pinakamalaki.')}</li>
              <li>{t('The list at the bottom has every entry, with receipts when available.', 'Nasa ibaba ang bawat tala, kasama ang resibo kung mayroon.')}</li>
            </ol>
          </div>

          {!period.month && <MonthlyChart entries={data.entries} />}

          <div className="grid gap-4 md:grid-cols-2">
            <CategoryBars title={t('Where the money came from', 'Saan galing ang pera')} list={income} color={IN_COLOR} total={data.totals.income} />
            <CategoryBars title={t('Where the money went', 'Saan napunta ang pera')} list={expense} color={OUT_COLOR} total={data.totals.expense} />
          </div>

          <section className="no-print">
            <h2 className="mb-2 text-lg font-semibold">{t('Every entry', 'Lahat ng tala')}</h2>
            <EntryList entries={data.entries} />
            <p className="mt-3 text-xs text-muted">
              {t('Document fees are added automatically when a document is released (no names are shown). Mistakes are never erased: they are marked "Voided" with the reason.', 'Awtomatikong naidadagdag ang bayad sa dokumento kapag na-release ito (walang pangalang ipinapakita). Hindi binubura ang mali: minamarkahan itong "Voided" kasama ang dahilan.')}
            </p>
          </section>
        </>
      )}

      <section className="grid gap-3 sm:grid-cols-3 no-print">
        {[
          { to: '/community/transparency', title: t('Reports and documents', 'Mga ulat at dokumento'), text: t('Budgets, financial statements and other posted documents.', 'Budget, financial statement at iba pang dokumento.') },
          { to: '/community/projects', title: t('Projects', 'Mga proyekto'), text: t('Roads, drainage and buildings: status and photos.', 'Kalsada, kanal at gusali: kalagayan at larawan.') },
          { to: '/community/ordinances', title: t('Ordinances', 'Mga ordinansa'), text: t('Ordinances and resolutions passed by the council.', 'Mga ordinansa at resolusyon ng konseho.') },
        ].map((c) => (
          <Link key={c.to} to={c.to} className="card block hover:bg-brand-soft">
            <p className="font-semibold">{c.title}</p>
            <p className="mt-1 text-sm text-muted">{c.text}</p>
          </Link>
        ))}
      </section>

      <section id="fees" className="card">
        <h2 className="mb-3 text-lg font-semibold">{t('What needs payment and what is free', 'Ano ang may bayad at ano ang libre')}</h2>
        <FeesList />
      </section>

      <section id="glossary" className="card">
        <h2 className="mb-3 text-lg font-semibold">{t('Words to know', 'Mga salitang dapat malaman')}</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {GLOSSARY.map(([en, fil, text]) => {
            const [enText, filText] = text.split(' / ');
            return (
              <div key={en}>
                <dt className="font-semibold">{lang === 'fil' ? fil : en}</dt>
                <dd className="text-sm text-muted">{lang === 'fil' ? filText : enText}</dd>
              </div>
            );
          })}
        </dl>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------
// Admin: record money in and out, payment settings
// ---------------------------------------------------------------------
export function FundsAdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'record';
  const tabs = [
    { key: 'record', label: 'Money in and out' },
    { key: 'payments', label: 'Payment settings' },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Payments and funds" subtitle="Everything here is shown to the public on the Barangay funds page." actions={<Link to="/community/funds" className="btn-secondary">Public page</Link>} />
      <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'btn-primary whitespace-nowrap' : 'btn-secondary whitespace-nowrap'} onClick={() => setParams({ tab: t.key })}>{t.label}</button>
        ))}
      </div>
      {tab === 'record' && <RecordMoney />}
      {tab === 'payments' && <PaymentSettings />}
    </div>
  );
}

function RecordMoney() {
  const period = usePeriod();
  const { data, error, load, query } = useReport(period.year, period.month);
  const [cats, setCats] = useState<{ income: string[]; expense: string[] }>({ income: [], expense: [] });
  const [kind, setKind] = useState<'income' | 'expense'>('expense');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    api<typeof cats>('/funds/categories').then(setCats).catch(() => undefined);
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    form.set('kind', kind);
    const file = form.get('receipt');
    if (file instanceof File && !file.size) form.delete('receipt');
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api('/manage/funds', { method: 'POST', form });
      formEl.reset();
      setMsg('Recorded. It now shows on the public funds page.');
      load();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  async function voidEntry(entry: Entry) {
    const reason = window.prompt(`Why void "${entry.description}" (${peso(entry.amount)})? This stays visible to the public.`);
    if (!reason) return;
    try {
      await api(`/manage/funds/${entry.id}/void`, { method: 'POST', json: { reason } });
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const list = (kind === 'income' ? cats.income : cats.expense).filter((c) => !c.startsWith('Service fees'));
  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="card space-y-3">
        <h2 className="text-lg font-semibold">Record an entry</h2>
        {msg && <Alert tone="ok">{msg}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        <div className="flex gap-2">
          <button type="button" className={kind === 'expense' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('expense')}>Money out</button>
          <button type="button" className={kind === 'income' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('income')}>Money in</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="f-cat" className="field-label">Category</label>
            <input id="f-cat" name="category" required list="f-cats" className="field-input" placeholder="Choose or type" />
            <datalist id="f-cats">{list.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div>
            <label htmlFor="f-amt" className="field-label">Amount (₱)</label>
            <input id="f-amt" name="amount" type="number" min="0.01" step="0.01" required inputMode="decimal" className="field-input" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="f-desc" className="field-label">Description</label>
            <input id="f-desc" name="description" required maxLength={300} className="field-input" placeholder={kind === 'expense' ? 'e.g. Streetlight bulbs for Purok 2' : 'e.g. Donation for feeding program'} />
          </div>
          <div>
            <label htmlFor="f-date" className="field-label">Date</label>
            <input id="f-date" name="entry_date" type="date" required max={today} defaultValue={today} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-ref" className="field-label">OR / voucher / check no. (optional)</label>
            <input id="f-ref" name="reference_no" maxLength={60} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-who" className="field-label">{kind === 'expense' ? 'Paid to' : 'Received from'} (optional)</label>
            <input id="f-who" name="payee_or_source" maxLength={120} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-rcpt" className="field-label">Receipt photo or PDF (optional, public)</label>
            <input id="f-rcpt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="field-input" />
          </div>
        </div>
        <p className="text-xs text-muted">Do not put residents' names or private details here: this is public. Document fees are added automatically when a document is released.</p>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Record'}</button>
      </form>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PeriodPicker {...period} />
          <a className="btn-secondary" href={`${apiBase}/api/funds?${query}&format=csv`} download>Download (CSV)</a>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {!data && !error && <Spinner />}
        {data && (
          <>
            <Totals t={data.totals} />
            <EntryList entries={data.entries} onVoid={voidEntry} />
          </>
        )}
      </section>
    </div>
  );
}

type DocType = { id: string; name: string; current_fee: number };
const emptyItem: PaymentItem = { id: '', name: '', description: '', requires_payment: true, amount: 0, unit: '', category: 'Other fees', is_active: true, sort_order: 0 };

function PaymentSettings() {
  const [types, setTypes] = useState<DocType[] | null>(null);
  const [items, setItems] = useState<PaymentItem[] | null>(null);
  const [editing, setEditing] = useState<PaymentItem | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    api<DocType[]>('/manage/request-types').then(setTypes).catch((e) => setErr(errorMessage(e)));
    api<PaymentItem[]>('/manage/payment-items').then(setItems).catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function setDocFee(t: DocType, paid: boolean, amountText?: string) {
    const amount = paid ? Number(amountText ?? window.prompt(`Fee for ${t.name} (₱):`, String(t.current_fee || '')) ?? NaN) : 0;
    if (paid && (!Number.isFinite(amount) || amount <= 0)) return;
    setErr('');
    try {
      await api(`/manage/request-types/${t.id}/fee`, { method: 'POST', json: { amount, effective_from: new Date().toISOString().slice(0, 10) } });
      setMsg(`${t.name}: ${amount > 0 ? peso(amount) : 'Free'} from today. Requests already approved keep their old fee.`);
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  }

  async function saveItem(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const { id, ...body } = editing;
    setErr('');
    try {
      const json = { ...body, amount: Number(body.amount) || 0, sort_order: Number(body.sort_order) || 0 };
      if (id) await api(`/manage/payment-items/${id}`, { method: 'PUT', json });
      else await api('/manage/payment-items', { method: 'POST', json });
      setEditing(null);
      setMsg('Saved.');
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  }

  return (
    <div className="space-y-5">
      {msg && <Alert tone="ok">{msg}</Alert>}
      {err && <Alert tone="danger">{err}</Alert>}
      <section className="card">
        <h2 className="text-lg font-semibold">Documents and certificates</h2>
        <p className="mb-3 text-sm text-muted">Choose which documents need payment. Fee history and exemptions are under <Link to="/admin/request-types" className="text-brand underline">Request types</Link>.</p>
        {!types ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {types.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{t.name}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t.current_fee > 0 ? peso(t.current_fee) : 'Free'}</span>
                  {t.current_fee > 0 ? (
                    <>
                      <button className="btn-secondary text-sm" onClick={() => setDocFee(t, true)}>Change fee</button>
                      <button className="btn-secondary text-sm" onClick={() => setDocFee(t, false)}>Make free</button>
                    </>
                  ) : (
                    <button className="btn-secondary text-sm" onClick={() => setDocFee(t, true)}>Needs payment</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Other charges</h2>
          <button className="btn-primary" onClick={() => setEditing({ ...emptyItem })}>Add charge</button>
        </div>
        {editing && (
          <form onSubmit={saveItem} className="mb-4 grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="pi-name" className="field-label">Name</label>
              <input id="pi-name" required className="field-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pi-desc" className="field-label">Description (optional)</label>
              <input id="pi-desc" className="field-input" value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>
            <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
              <input type="checkbox" className="h-5 w-5" checked={editing.requires_payment} onChange={(e) => setEditing({ ...editing, requires_payment: e.target.checked })} />
              <span>Needs payment</span>
            </label>
            {editing.requires_payment && (
              <>
                <div>
                  <label htmlFor="pi-amt" className="field-label">Amount (₱)</label>
                  <input id="pi-amt" type="number" min="0" step="0.01" className="field-input" value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: Number(e.target.value) })} />
                </div>
                <div>
                  <label htmlFor="pi-unit" className="field-label">Per (optional)</label>
                  <input id="pi-unit" className="field-input" placeholder="per hour, per day, each" value={editing.unit ?? ''} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} />
                </div>
              </>
            )}
            <div>
              <label htmlFor="pi-cat" className="field-label">Group</label>
              <input id="pi-cat" required className="field-input" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
            </div>
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5" checked={editing.is_active ?? true} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} />
              <span>Show to the public</span>
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button className="btn-primary">Save</button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        )}
        {!items ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className={i.is_active ? '' : 'text-muted line-through'}>{i.name} <span className="text-xs text-muted">({i.category})</span></span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold">{i.requires_payment ? `${peso(i.amount)}${i.unit ? ` ${i.unit}` : ''}` : 'Free'}</span>
                  <button className="btn-secondary text-sm" onClick={() => setEditing({ ...i, amount: Number(i.amount) })}>Edit</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
