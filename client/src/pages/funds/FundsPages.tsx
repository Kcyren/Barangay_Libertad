import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BudgetEditor, BudgetVsActual } from '../tools/BudgetPages';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { peso } from '../../components/services';
import { useFeature } from '../../lib/useFeature';
import { useLang } from '../../lib/i18n';
import { useAuth } from '../../context/AuthContext';

const apiBase = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const MONTHS_FIL = ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'];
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
  const { t } = useLang();
  const [data, setData] = useState<Fees | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Fees>('/fees').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const price = (paid: boolean, amount: number, unit?: string | null) =>
    paid ? (amount > 0 ? `${peso(amount)}${unit ? ` ${unit}` : ''}` : t('Paid (ask the hall)', 'May bayad (magtanong sa hall)')) : t('Free', 'Libre');
  const pill = (paid: boolean, text: string) => (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${paid ? 'bg-[#fbf3df] text-[#8a6a1f]' : 'bg-ok-soft text-ok'}`}>{text}</span>
  );
  const freeCount = data.documents.filter((d) => !d.requires_payment).length;
  const tile = 'fee-card group flex h-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-[0_1px_2px_rgba(16,52,36,0.05)]';
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold">{t('Documents and certificates', 'Mga dokumento at sertipiko')}</h3>
          <p className="text-xs font-semibold text-muted">{t(`${freeCount} of ${data.documents.length} are free`, `${freeCount} sa ${data.documents.length} ang libre`)}</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.documents.map((d) => {
            const inner = (
              <>
                <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand transition-colors group-hover:bg-brand group-hover:text-white">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg>
                </span>
                <span className="min-w-0 flex-1 text-[0.92rem] font-semibold leading-snug text-ink">{d.name}</span>
                {pill(d.requires_payment, price(d.requires_payment, d.amount))}
                {linkToRequest && (
                  <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-brand opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="m9 6 6 6-6 6" /></svg>
                )}
              </>
            );
            return (
              <li key={d.id}>
                {linkToRequest ? <Link to={`/services/request/${d.slug}`} className={`${tile} hover:border-brand/40`}>{inner}</Link> : <div className={tile}>{inner}</div>}
              </li>
            );
          })}
        </ul>
      </section>
      {data.items.length > 0 && (
        <section>
          <h3 className="mb-3 font-semibold">{t('Other charges', 'Iba pang bayarin')}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.items.map((i) => (
              <li key={i.id}>
                <div className={tile}>
                  <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#fbf3df] text-[#8a6a1f]">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.92rem] font-semibold leading-snug text-ink">{i.name}</span>
                    {i.description && <span className="block text-xs text-muted">{i.description}</span>}
                  </span>
                  {pill(i.requires_payment, price(i.requires_payment, i.amount, i.unit))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-muted">{t('Pay only at the barangay hall and always ask for an official receipt (OR). Seniors, PWDs, indigents and others may be exempt for some documents.', 'Magbayad lang sa barangay hall at laging humingi ng opisyal na resibo (OR). Ang senior, PWD, indigent at iba pa ay maaaring libre sa ilang dokumento.')}</p>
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
  const { t, lang } = useLang();
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => thisYear - i);
  return (
    <div className="flex flex-wrap gap-2">
      <label className="sr-only" htmlFor="fy">{t('Year', 'Taon')}</label>
      <select id="fy" className="field-input w-auto" value={year} onChange={(e) => set(Number(e.target.value), month)}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <label className="sr-only" htmlFor="fm">{t('Month', 'Buwan')}</label>
      <select id="fm" className="field-input w-auto" value={month} onChange={(e) => set(year, e.target.value)}>
        <option value="">{t('Whole year', 'Buong taon')}</option>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{lang === 'fil' ? MONTHS_FIL[i] : m}</option>)}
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

function Totals({ t: tot }: { t: Report['totals'] }) {
  const { t } = useLang();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="card"><p className="text-sm text-muted">{t('Money in', 'Pumasok na pera')}</p><p className="text-2xl font-bold text-ok">{peso(tot.income)}</p></div>
      <div className="card"><p className="text-sm text-muted">{t('Money out', 'Lumabas na pera')}</p><p className="text-2xl font-bold text-danger">{peso(tot.expense)}</p></div>
      <div className="card"><p className="text-sm text-muted">{t('Difference', 'Diperensya')}</p><p className="text-2xl font-bold">{peso(tot.difference)}</p></div>
    </div>
  );
}

function EntryList({ entries, onVoid }: { entries: Entry[]; onVoid?: (e: Entry) => void }) {
  const { t } = useLang();
  if (!entries.length) return <p className="text-muted">{t('Nothing recorded for this period.', 'Walang naitala sa panahong ito.')}</p>;
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <li key={e.id} className={`card ${e.voided_at ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">
                <span className={e.voided_at ? 'line-through' : ''}>{e.description}</span>
                {e.automatic && <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-normal text-muted">{t('auto', 'awtomatiko')}</span>}
              </p>
              <p className="text-sm text-muted">
                {formatDate(e.entry_date)} · {e.category}
                {e.payee_or_source && ` · ${e.kind === 'income' ? t('From', 'Mula kay') : t('To', 'Para kay')}: ${e.payee_or_source}`}
                {e.reference_no && ` · Ref ${e.reference_no}`}
              </p>
              {e.voided_at && <p className="text-sm text-danger">{t('Voided', 'Na-void')}: {e.void_reason}</p>}
              {e.receipt_url && <a href={e.receipt_url} target="_blank" rel="noreferrer" className="text-sm text-brand underline">{t('View receipt', 'Tingnan ang resibo')}</a>}
            </div>
            <div className="text-right">
              <p className={`text-lg font-bold ${e.kind === 'income' ? 'text-ok' : 'text-danger'}`}>{e.kind === 'income' ? '+' : '−'}{peso(e.amount)}</p>
              {onVoid && !e.voided_at && !e.automatic && <button className="btn-secondary mt-1 text-sm" onClick={() => onVoid(e)}>{t('Void', 'I-void')}</button>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Validated default categorical slots 1 and 2 (dataviz palette): receipts = blue, disbursements = orange.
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

/** ₱1.2M, ₱850K, ₱900: short labels for the chart scale. */
function short(n: number) {
  if (n >= 1_000_000) return `₱${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `₱${Math.round(n / 1_000)}K`;
  return `₱${Math.round(n)}`;
}
/** A round top for the scale: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p;
}

/** Grouped bars, one pair per month, on a peso scale. Hover, tap or focus a month for the amounts. */
function MonthlyChart({ entries, year }: { entries: Entry[]; year: number }) {
  const { t } = useLang();
  const rows = monthly(entries);
  const top = niceMax(Math.max(...rows.flatMap((r) => [r.income, r.expense])));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
  const [hover, setHover] = useState<number | null>(null);
  const now = new Date();
  const future = (i: number) => year > now.getFullYear() || (year === now.getFullYear() && i > now.getMonth());
  const h = hover === null ? null : rows[hover]!;
  return (
    <figure className="card">
      <figcaption className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <span>
          <span className="block font-bold">{t('Monthly receipts and disbursements', 'Buwanang pumasok at lumabas na pera')}</span>
          <span className="block text-xs text-muted">{t(`Fiscal year ${year}, in Philippine pesos`, `Taong piskal ${year}, sa piso`)}</span>
        </span>
        <span className="flex gap-4 text-xs font-semibold text-muted">
          <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: IN_COLOR }} />{t('Receipts (in)', 'Pumasok')}</span>
          <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: OUT_COLOR }} />{t('Disbursements (out)', 'Lumabas')}</span>
        </span>
      </figcaption>

      <div className="grid grid-cols-[48px_1fr] gap-2">
        <div className="relative h-56" aria-hidden>
          {ticks.map((v) => (
            <span key={v} className="absolute right-0 text-[0.65rem] tabular-nums text-muted" style={{ bottom: `${(v / top) * 100}%`, transform: 'translateY(50%)' }}>{short(v)}</span>
          ))}
        </div>
        <div className="relative h-56" onMouseLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <span key={v} aria-hidden className={`absolute inset-x-0 border-t ${v === 0 ? 'border-[#9ebbad]' : 'border-dashed border-line'}`} style={{ bottom: `${(v / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex" role="group" aria-label={t('Bar chart of money in and out per month. The table below has the same numbers.', 'Bar chart ng pera bawat buwan. Nasa table sa ibaba ang parehong numero.')}>
            {rows.map((r, i) => (
              <div key={r.month} className={`relative h-full flex-1 rounded-t-md transition-colors ${hover === i ? 'bg-brand-soft/70' : ''}`}>
                {(['income', 'expense'] as const).map((k, j) => (
                  <span
                    key={k}
                    aria-hidden
                    className="absolute bottom-0 w-[30%] max-w-[18px] rounded-t-[4px]"
                    style={{
                      [j === 0 ? 'right' : 'left']: 'calc(50% + 1px)',
                      height: `${r[k] > 0 ? Math.max(1.5, (r[k] / top) * 100) : 0}%`,
                      background: k === 'income' ? IN_COLOR : OUT_COLOR,
                      opacity: hover === null || hover === i ? 1 : 0.45,
                    }}
                  />
                ))}
                <button
                  type="button"
                  aria-label={`${r.month}: ${t('in', 'pumasok')} ${peso(r.income)}, ${t('out', 'lumabas')} ${peso(r.expense)}`}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => setHover(hover === i ? null : i)}
                  className="absolute inset-0 cursor-default rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-brand"
                />
              </div>
            ))}
          </div>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute top-1 z-10 min-w-44 rounded-xl border border-line bg-surface p-3 text-xs shadow-lg"
              style={{ left: `${((hover + 0.5) / 12) * 100}%`, transform: `translateX(${hover > 8 ? '-100%' : hover < 3 ? '0' : '-50%'})` }}
            >
              <p className="mb-1.5 font-bold text-ink">{h.month} {year}</p>
              <p className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: IN_COLOR }} />{t('In', 'Pumasok')}</span><b className="tabular-nums">{peso(h.income)}</b></p>
              <p className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: OUT_COLOR }} />{t('Out', 'Lumabas')}</span><b className="tabular-nums">{peso(h.expense)}</b></p>
              <p className="mt-1 flex justify-between gap-4 border-t border-line pt-1"><span>{t('Net', 'Natira')}</span><b className="tabular-nums">{peso(h.income - h.expense)}</b></p>
            </div>
          )}
        </div>
        <span />
        <div className="flex">
          {rows.map((r, i) => <span key={r.month} className={`flex-1 text-center text-[0.65rem] font-semibold ${future(i) ? 'text-[#b3c8be]' : 'text-muted'}`}>{r.month.slice(0, 3)}</span>)}
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-brand">{t('Show as a table', 'Ipakita bilang table')}</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead><tr className="text-xs uppercase tracking-wider text-muted"><th className="py-1.5">{t('Month', 'Buwan')}</th><th className="text-right">{t('Receipts', 'Pumasok')}</th><th className="text-right">{t('Disbursements', 'Lumabas')}</th><th className="text-right">{t('Net', 'Natira')}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-t border-line"><td className="py-1.5">{r.month}</td><td className="text-right">{peso(r.income)}</td><td className="text-right">{peso(r.expense)}</td><td className="text-right font-semibold">{peso(r.income - r.expense)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** One side of the statement: each category with its share bar, amount and percent, and a total line. */
function StatementSide({ title, sub, list, color, total, totalLabel }: { title: string; sub: string; list: Report['by_category']; color: string; total: number; totalLabel: string }) {
  const { t } = useLang();
  return (
    <section className="card overflow-hidden p-0">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <span aria-hidden className="h-8 w-1.5 rounded-full" style={{ background: color }} />
        <span>
          <span className="block font-bold">{title}</span>
          <span className="block text-xs text-muted">{sub}</span>
        </span>
      </header>
      {list.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('Nothing recorded for this period.', 'Walang naitala sa panahong ito.')}</p>
      ) : (
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-[0.68rem] uppercase tracking-wider text-muted">
              <th className="px-5 py-2 font-semibold">{t('Particulars', 'Detalye')}</th>
              <th className="px-2 py-2 text-right font-semibold">{t('Amount', 'Halaga')}</th>
              <th className="w-16 px-5 py-2 text-right font-semibold">%</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => {
              const share = total > 0 ? (c.total / total) * 100 : 0;
              return (
                <tr key={c.category} className="border-t border-line align-top" title={`${c.count} ${t(c.count === 1 ? 'entry' : 'entries', 'tala')}`}>
                  <td className="px-5 py-2.5">
                    <span className="block text-ink">{c.category}</span>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-canvas"><span className="block h-full rounded-full" style={{ width: `${Math.max(1.5, share)}%`, background: color }} /></span>
                  </td>
                  <td className="px-2 py-2.5 text-right font-semibold text-ink">{peso(c.total)}</td>
                  <td className="px-5 py-2.5 text-right text-muted">{share < 1 && share > 0 ? '<1' : Math.round(share)}%</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink/70">
              <td className="px-5 py-3 font-bold uppercase tracking-wide text-ink">{totalLabel}</td>
              <td className="px-2 py-3 text-right font-bold text-ink">{peso(total)}</td>
              <td className="px-5 py-3 text-right font-semibold text-muted">100%</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}

/** Every entry as a ledger: date, particulars, reference, money in, money out. */
function Ledger({ entries }: { entries: Entry[] }) {
  const { t } = useLang();
  const [all, setAll] = useState(false);
  const [kind, setKind] = useState<'all' | 'income' | 'expense'>('all');
  const list = entries.filter((e) => kind === 'all' || e.kind === kind);
  const shown = all ? list : list.slice(0, 25);
  return (
    <section className="card overflow-hidden p-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <span>
          <span className="block font-bold">{t('Book of entries', 'Talaan ng lahat ng entry')}</span>
          <span className="block text-xs text-muted">{t(`${list.length} entries, newest first. No resident names are shown.`, `${list.length} tala, pinakabago muna. Walang pangalan ng residente.`)}</span>
        </span>
        <div className="flex rounded-full border border-line p-0.5 text-xs font-semibold no-print" role="group" aria-label={t('Show', 'Ipakita')}>
          {([['all', t('All', 'Lahat')], ['income', t('In', 'Pumasok')], ['expense', t('Out', 'Lumabas')]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-full px-3 py-1.5 ${kind === k ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}>{l}</button>
          ))}
        </div>
      </header>
      {list.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('Nothing recorded for this period.', 'Walang naitala sa panahong ito.')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm tabular-nums">
            <thead>
              <tr className="bg-canvas text-left text-[0.68rem] uppercase tracking-wider text-muted">
                <th className="px-5 py-2 font-semibold">{t('Date', 'Petsa')}</th>
                <th className="px-2 py-2 font-semibold">{t('Particulars', 'Detalye')}</th>
                <th className="px-2 py-2 font-semibold">{t('Ref. / OR no.', 'Ref. / OR no.')}</th>
                <th className="px-2 py-2 text-right font-semibold">{t('In', 'Pumasok')}</th>
                <th className="px-5 py-2 text-right font-semibold">{t('Out', 'Lumabas')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id} className={`border-t border-line align-top ${e.voided_at ? 'text-muted' : ''}`}>
                  <td className="whitespace-nowrap px-5 py-2.5">{formatDate(e.entry_date)}</td>
                  <td className="px-2 py-2.5">
                    <span className={`block ${e.voided_at ? 'line-through' : 'text-ink'}`}>{e.description}</span>
                    <span className="block text-xs text-muted">
                      {e.category}
                      {e.payee_or_source && ` · ${e.kind === 'income' ? t('from', 'mula') : t('to', 'para kay')} ${e.payee_or_source}`}
                      {e.automatic && ` · ${t('recorded automatically', 'kusang naitala')}`}
                    </span>
                    {e.voided_at && <span className="block text-xs font-semibold text-danger">{t('Voided', 'Na-void')}: {e.void_reason}</span>}
                    {e.receipt_url && <a href={e.receipt_url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand underline">{t('View receipt', 'Tingnan ang resibo')}</a>}
                  </td>
                  <td className="px-2 py-2.5 text-xs">{e.reference_no ?? '—'}</td>
                  <td className="px-2 py-2.5 text-right font-semibold">{e.kind === 'income' && <span className={e.voided_at ? 'line-through' : 'text-ink'}>{peso(e.amount)}</span>}</td>
                  <td className="px-5 py-2.5 text-right font-semibold">{e.kind === 'expense' && <span className={e.voided_at ? 'line-through' : 'text-ink'}>({peso(e.amount)})</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > 25 && (
        <div className="border-t border-line px-5 py-3 no-print">
          <button type="button" className="text-sm font-semibold text-brand underline" onClick={() => setAll((v) => !v)}>
            {all ? t('Show fewer', 'Ipakita ang mas kaunti') : t(`Show all ${list.length} entries`, `Ipakita ang lahat ng ${list.length} tala`)}
          </button>
        </div>
      )}
    </section>
  );
}

function Change({ now, before }: { now: number; before: number | null }) {
  const { t } = useLang();
  if (before === null) return null;
  if (before === 0) return <p className="mt-2 text-xs text-muted">{t('No record last year', 'Walang tala noong nakaraang taon')}</p>;
  const pct = Math.round(((now - before) / before) * 100);
  return (
    <p className="mt-2 text-xs text-muted">
      {pct === 0 ? t('Same as last year', 'Pareho noong nakaraang taon') : <><b className="text-ink">{pct > 0 ? '▲' : '▼'} {Math.abs(pct)}%</b> {t('vs last year', 'kumpara noong nakaraang taon')} ({peso(before)})</>}
    </p>
  );
}

const GLOSSARY: [string, string, string][] = [
  ['Receipts (money in)', 'Pumasok na pera', 'Money the barangay received: its share from the national government (NTA), tax shares, fees, donations and grants. / Perang natanggap ng barangay: bahagi mula sa national government (NTA), buwis, bayarin, donasyon at grants.'],
  ['Disbursements (money out)', 'Lumabas na pera', 'Money the barangay paid out: honoraria, supplies, repairs, aid and projects. / Perang ginastos ng barangay: honoraria, gamit, pagkukumpuni, tulong at proyekto.'],
  ['NTA (National Tax Allotment)', 'NTA', "The barangay's share of national taxes, its biggest source of money. / Bahagi ng barangay sa buwis ng bansa; pinakamalaking pinagkukunan ng pera."],
  ['20% Development Fund', '20% Development Fund', 'At least 20% of the NTA must go to development projects like roads and drainage. / Hindi bababa sa 20% ng NTA ay para sa mga proyekto gaya ng kalsada at kanal.'],
  ['SK Fund', 'SK Fund', '10% of the barangay budget is set aside for youth programs run by the Sangguniang Kabataan. / 10% ng budget ng barangay ay para sa mga programa ng kabataan (SK).'],
  ['MOOE', 'MOOE', 'Maintenance and Other Operating Expenses: day-to-day costs like electricity, supplies and fuel. / Pang-araw-araw na gastos gaya ng kuryente, gamit at gasolina.'],
  ['Capital outlay', 'Capital outlay', 'Spending on things that last more than a year, like buildings and equipment. / Gastos sa mga bagay na tumatagal nang higit isang taon, gaya ng gusali at kagamitan.'],
  ['OR (Official Receipt)', 'OR (Opisyal na resibo)', 'Always ask for one when you pay at the barangay hall. / Laging humingi nito kapag nagbayad sa barangay hall.'],
  ['Voided entry', 'Na-void na tala', 'A mistake that was corrected. It is never erased, so anyone can check it. / Maling tala na itinama. Hindi ito binubura para masuri ng lahat.'],
];

const kpiValue = 'mt-1 font-[family-name:var(--font-display)] text-2xl font-bold tabular-nums tracking-tight text-ink sm:text-[1.7rem]';

export function FundsPage() {
  const on = useFeature();
  const { t, lang } = useLang();
  const { bootstrap } = useAuth();
  const period = usePeriod();
  const { data, error, query } = useReport(period.year, period.month);
  const [prev, setPrev] = useState<Report['totals'] | null>(null);
  useEffect(() => {
    setPrev(null);
    if (period.month) return;
    api<Report>(`/funds?year=${period.year - 1}`).then((r) => setPrev(r.totals)).catch(() => undefined);
  }, [period.year, period.month]);

  if (!on('funds')) return <Alert>{t('This page is turned off.', 'Naka-off ang pahinang ito.')}</Alert>;
  const s = bootstrap?.settings;
  const income = (data?.by_category.filter((c) => c.kind === 'income') ?? []).sort((a, b) => b.total - a.total);
  const expense = (data?.by_category.filter((c) => c.kind === 'expense') ?? []).sort((a, b) => b.total - a.total);
  const label = period.month ? `${(lang === 'fil' ? MONTHS_FIL : MONTHS)[Number(period.month) - 1]} ${period.year}` : t(`Fiscal year ${period.year}`, `Taong piskal ${period.year}`);
  const place = [s?.municipality, s?.province].filter((x): x is string => !!x && !x.startsWith('Sample')).join(', ');
  const used = data && data.totals.income > 0 ? Math.round((data.totals.expense / data.totals.income) * 100) : null;
  const latest = data?.entries.reduce<string | null>((m, e) => (!m || e.entry_date > m ? e.entry_date : m), null);

  return (
    <div className="space-y-6">
      {/* Official header, like the board posted at the hall */}
      <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-[0_18px_40px_-24px_rgba(16,52,36,0.45)]">
        <div className="h-1.5 bg-[linear-gradient(90deg,#0038a8_0_33.3%,#fcd116_33.3%_66.6%,#ce1126_66.6%)]" aria-hidden />
        <div className="flex flex-col gap-5 px-5 py-6 sm:flex-row sm:items-center sm:px-8 sm:py-7">
          <img src="/favicon.svg" alt="" width="88" height="88" className="h-20 w-20 shrink-0 sm:h-[88px] sm:w-[88px]" />
          <div className="min-w-0 flex-1">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted">{t('Republic of the Philippines', 'Republika ng Pilipinas')}{place && ` · ${place}`}</p>
            <p className="mt-0.5 font-[family-name:var(--font-display)] text-lg font-bold text-ink">{s?.barangay_name ?? 'Barangay Libertad'}</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-extrabold leading-tight tracking-tight text-brand sm:text-3xl">{t('Full Disclosure Board', 'Full Disclosure Board')}</h1>
            <p className="text-sm font-semibold text-ink">{t('Statement of Receipts and Disbursements', 'Ulat ng Pumasok at Lumabas na Pera')} · {label}</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 no-print sm:items-end">
            <a className="btn-primary min-h-11" href={`${apiBase}/api/funds?${query}&format=csv`} download>{t('Download (CSV / Excel)', 'I-download (CSV / Excel)')}</a>
            <button type="button" className="btn-secondary min-h-11" onClick={() => window.print()}>{t('Print this statement', 'I-print ang ulat')}</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas px-5 py-3 sm:px-8 no-print">
          <PeriodPicker {...period} />
          <p className="text-xs text-muted">
            {t('Open to everyone, no account needed.', 'Bukas sa lahat, walang account na kailangan.')}{' '}
            <a href="#glossary" className="font-semibold text-brand underline">{t('What do these words mean?', 'Ano ang ibig sabihin ng mga salita?')}</a>
          </p>
        </div>
      </section>

      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card border-t-4" style={{ borderTopColor: IN_COLOR }}>
              <p className="eyebrow">{t('Total receipts', 'Kabuuang pumasok')}</p>
              <p className={kpiValue}>{peso(data.totals.income)}</p>
              <Change now={data.totals.income} before={prev?.income ?? null} />
            </div>
            <div className="card border-t-4" style={{ borderTopColor: OUT_COLOR }}>
              <p className="eyebrow">{t('Total disbursements', 'Kabuuang lumabas')}</p>
              <p className={kpiValue}>{peso(data.totals.expense)}</p>
              <Change now={data.totals.expense} before={prev?.expense ?? null} />
            </div>
            <div className="card border-t-4 border-t-ink">
              <p className="eyebrow">{t('Net (in less out)', 'Natira (pumasok bawas lumabas)')}</p>
              <p className={kpiValue}>{peso(data.totals.difference)}</p>
              <p className="mt-2 text-xs text-muted">{t('For this period only, not the bank balance.', 'Para sa panahong ito lamang, hindi ang laman ng bangko.')}</p>
            </div>
            <div className="card border-t-4 border-t-gold">
              <p className="eyebrow">{t('Spent of what came in', 'Nagastos mula sa pumasok')}</p>
              <p className={kpiValue}>{used === null ? '—' : `${used}%`}</p>
              {used !== null && <span className="mt-3 block h-1.5 rounded-full bg-canvas"><span className="block h-full rounded-full bg-gold" style={{ width: `${Math.min(100, used)}%` }} /></span>}
            </div>
          </div>

          {!period.month && <MonthlyChart entries={data.entries} year={period.year} />}

          <div className="grid gap-4 lg:grid-cols-2">
            <StatementSide title={t('Receipts', 'Pumasok na pera')} sub={t('Where the money came from', 'Saan galing ang pera')} list={income} color={IN_COLOR} total={data.totals.income} totalLabel={t('Total receipts', 'Kabuuan')} />
            <StatementSide title={t('Disbursements', 'Lumabas na pera')} sub={t('Where the money went', 'Saan napunta ang pera')} list={expense} color={OUT_COLOR} total={data.totals.expense} totalLabel={t('Total disbursements', 'Kabuuan')} />
          </div>

          <Ledger entries={data.entries} />

          <p className="text-xs text-muted">
            {t('Posted under the Full Disclosure Policy. Figures come from the barangay\'s recorded entries', 'Ipinaskil ayon sa Full Disclosure Policy. Galing ang mga numero sa naitalang entry ng barangay')}
            {latest && <> · {t('latest entry', 'huling tala')} {formatDate(latest)}</>}.{' '}
            {t('Document fees are added automatically when a document is released (no names are shown). Mistakes are never erased: they are marked "Voided" with the reason.', 'Awtomatikong naidadagdag ang bayad sa dokumento kapag na-release ito (walang pangalan). Hindi binubura ang mali: minamarkahan itong "Voided" kasama ang dahilan.')}
          </p>
          {s?.punong_barangay_name && (
            <div className="hidden print:mt-10 print:flex print:justify-end">
              <div className="w-64 border-t border-ink pt-1 text-center text-sm">
                <b>{s.punong_barangay_name}</b>
                <span className="block text-xs">Punong Barangay</span>
              </div>
            </div>
          )}
        </>
      )}

      <div className="no-print"><BudgetVsActual year={period.year} /></div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 no-print">
        {[
          { to: '/community/transparency', title: t('Reports and documents', 'Mga ulat at dokumento'), text: t('Budgets, financial statements and other posted documents.', 'Budget, financial statement at iba pang dokumento.') },
          { to: '/community/projects', title: t('Projects', 'Mga proyekto'), text: t('Roads, drainage and buildings: status and photos.', 'Kalsada, kanal at gusali: kalagayan at larawan.') },
          { to: '/community/ordinances', title: t('Ordinances', 'Mga ordinansa'), text: t('Ordinances and resolutions passed by the council.', 'Mga ordinansa at resolusyon ng konseho.') },
          { to: '/community/minutes', title: t('Session minutes', 'Katitikan ng sesyon'), text: t('What was discussed and decided at council sessions and assemblies.', 'Ano ang pinag-usapan at napagpasyahan sa mga sesyon at asembliya.') },
        ].map((c) => (
          <Link key={c.to} to={c.to} className="card group block transition hover:-translate-y-px hover:border-brand/40 hover:shadow">
            <p className="font-bold text-ink">{c.title} <span aria-hidden className="inline-block text-brand transition group-hover:translate-x-0.5">→</span></p>
            <p className="mt-1 text-sm text-muted">{c.text}</p>
          </Link>
        ))}
      </section>

      <section id="fees" className="card no-print">
        <h2 className="mb-3 text-lg font-bold">{t('Fees: what needs payment and what is free', 'Bayarin: ano ang may bayad at ano ang libre')}</h2>
        <FeesList />
      </section>

      <section id="glossary" className="card no-print">
        <h2 className="mb-3 text-lg font-bold">{t('Words to know', 'Mga salitang dapat malaman')}</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          {GLOSSARY.map(([en, fil, text]) => {
            const [enText, filText] = text.split(' / ');
            return (
              <div key={en} className="rounded-xl bg-canvas p-3">
                <dt className="font-semibold text-ink">{lang === 'fil' ? fil : en}</dt>
                <dd className="mt-0.5 text-sm text-muted">{lang === 'fil' ? filText : enText}</dd>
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
  const canEdit = useAuth().hasRole('treasurer');
  const { t } = useLang();
  const tab = params.get('tab') ?? 'record';
  const tabs = [
    { key: 'record', label: t('Money in and out', 'Pumasok at lumabas na pera') },
    { key: 'payments', label: t('Payment settings', 'Settings ng bayarin') },
    { key: 'budget', label: t('Yearly budget', 'Taunang badyet') },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={t('Payments and funds', 'Bayarin at pondo')} subtitle={t('Everything here is shown to the public on the Barangay funds page.', 'Lahat ng narito ay makikita ng publiko sa pahina ng pondo ng barangay.')} actions={<Link to="/community/funds" className="btn-secondary">{t('Public page', 'Pampublikong pahina')}</Link>} />
      <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'btn-primary whitespace-nowrap' : 'btn-secondary whitespace-nowrap'} onClick={() => setParams({ tab: x.key })}>{x.label}</button>
        ))}
      </div>
      {!canEdit && <Alert tone="info" title={t('View only', 'Tingin lang')}>{t('Only the Barangay Treasurer can add money records, void them or change fees. You can look at everything here.', 'Ang Ingat-yaman lang ang puwedeng magdagdag o mag-void ng tala ng pera o magpalit ng bayad. Puwede mong tingnan ang lahat dito.')}</Alert>}
      {tab === 'record' && <RecordMoney readOnly={!canEdit} />}
      {tab === 'payments' && (canEdit ? <PaymentSettings /> : <fieldset disabled className="min-w-0"><PaymentSettings /></fieldset>)}
      {tab === 'budget' && (canEdit ? <BudgetEditor /> : <fieldset disabled className="min-w-0"><BudgetEditor /></fieldset>)}

    </div>
  );
}

function RecordMoney({ readOnly = false }: { readOnly?: boolean }) {
  const period = usePeriod();
  const { data, error, load, query } = useReport(period.year, period.month);
  const { t } = useLang();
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
      setMsg(t('Recorded. It now shows on the public funds page.', 'Naitala na. Makikita na ito sa pampublikong pahina ng pondo.'));
      load();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  async function voidEntry(entry: Entry) {
    const reason = window.prompt(t(`Why void "${entry.description}" (${peso(entry.amount)})? This stays visible to the public.`, `Bakit iv-void ang "${entry.description}" (${peso(entry.amount)})? Makikita pa rin ito ng publiko.`));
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
      {!readOnly && <form onSubmit={submit} className="card space-y-3">
        <h2 className="text-lg font-semibold">{t('Record an entry', 'Magtala ng pera')}</h2>
        {msg && <Alert tone="ok">{msg}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        <div className="flex gap-2">
          <button type="button" className={kind === 'expense' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('expense')}>{t('Money out', 'Lumabas na pera')}</button>
          <button type="button" className={kind === 'income' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('income')}>{t('Money in', 'Pumasok na pera')}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="f-cat" className="field-label">{t('Category', 'Kategorya')}</label>
            <input id="f-cat" name="category" required list="f-cats" className="field-input" placeholder={t('Choose or type', 'Pumili o mag-type')} />
            <datalist id="f-cats">{list.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div>
            <label htmlFor="f-amt" className="field-label">{t('Amount (₱)', 'Halaga (₱)')}</label>
            <input id="f-amt" name="amount" type="number" min="0.01" step="0.01" required inputMode="decimal" className="field-input" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="f-desc" className="field-label">{t('Description', 'Paglalarawan')}</label>
            <input id="f-desc" name="description" required maxLength={300} className="field-input" placeholder={kind === 'expense' ? t('e.g. Streetlight bulbs for Purok 2', 'hal. Bumbilya ng ilaw-poste sa Purok 2') : t('e.g. Donation for feeding program', 'hal. Donasyon para sa feeding program')} />
          </div>
          <div>
            <label htmlFor="f-date" className="field-label">{t('Date', 'Petsa')}</label>
            <input id="f-date" name="entry_date" type="date" required max={today} defaultValue={today} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-ref" className="field-label">{t('OR / voucher / check no. (optional)', 'Numero ng OR / voucher / tseke (hindi kailangan)')}</label>
            <input id="f-ref" name="reference_no" maxLength={60} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-who" className="field-label">{kind === 'expense' ? t('Paid to', 'Ibinayad kay') : t('Received from', 'Natanggap mula kay')} ({t('optional', 'hindi kailangan')})</label>
            <input id="f-who" name="payee_or_source" maxLength={120} className="field-input" />
          </div>
          <div>
            <label htmlFor="f-rcpt" className="field-label">{t('Receipt photo or PDF (optional, public)', 'Litrato o PDF ng resibo (hindi kailangan, pampubliko)')}</label>
            <input id="f-rcpt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="field-input" />
          </div>
        </div>
        <p className="text-xs text-muted">{t("Do not put residents' names or private details here: this is public. Document fees are added automatically when a document is released.", 'Huwag ilagay dito ang pangalan o pribadong detalye ng residente: pampubliko ito. Kusang naidadagdag ang bayad sa dokumento kapag naibigay ito.')}</p>
        <button className="btn-primary" disabled={busy}>{busy ? t('Saving…', 'Sine-save…') : t('Record', 'Itala')}</button>
      </form>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PeriodPicker {...period} />
          <a className="btn-secondary" href={`${apiBase}/api/funds?${query}&format=csv`} download>{t('Download (CSV)', 'I-download (CSV)')}</a>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {!data && !error && <Spinner />}
        {data && (
          <>
            <Totals t={data.totals} />
            <EntryList entries={data.entries} onVoid={readOnly ? undefined : voidEntry} />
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
  const { t } = useLang();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    api<DocType[]>('/manage/request-types').then(setTypes).catch((e) => setErr(errorMessage(e)));
    api<PaymentItem[]>('/manage/payment-items').then(setItems).catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function setDocFee(d: DocType, paid: boolean, amountText?: string) {
    const amount = paid ? Number(amountText ?? window.prompt(t(`Fee for ${d.name} (₱):`, `Bayad para sa ${d.name} (₱):`), String(d.current_fee || '')) ?? NaN) : 0;
    if (paid && (!Number.isFinite(amount) || amount <= 0)) return;
    setErr('');
    try {
      await api(`/manage/request-types/${d.id}/fee`, { method: 'POST', json: { amount, effective_from: new Date().toISOString().slice(0, 10) } });
      setMsg(`${d.name}: ${amount > 0 ? peso(amount) : t('Free', 'Libre')} ${t('from today. Requests already approved keep their old fee.', 'simula ngayon. Ang mga naaprubahang hiling ay mananatili sa dating bayad.')}`);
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
      setMsg(t('Saved.', 'Na-save.'));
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
        <h2 className="text-lg font-semibold">{t('Documents and certificates', 'Mga dokumento at sertipiko')}</h2>
        <p className="mb-3 text-sm text-muted">{t('Choose which documents need payment. Fee history and exemptions are under', 'Piliin kung aling dokumento ang may bayad. Ang kasaysayan ng bayad at mga exemption ay nasa')} <Link to="/admin/request-types" className="text-brand underline">{t('Request types', 'Mga uri ng hiling')}</Link>.</p>
        {!types ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {types.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{d.name}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{d.current_fee > 0 ? peso(d.current_fee) : t('Free', 'Libre')}</span>
                  {d.current_fee > 0 ? (
                    <>
                      <button className="btn-secondary text-sm" onClick={() => setDocFee(d, true)}>{t('Change fee', 'Palitan ang bayad')}</button>
                      <button className="btn-secondary text-sm" onClick={() => setDocFee(d, false)}>{t('Make free', 'Gawing libre')}</button>
                    </>
                  ) : (
                    <button className="btn-secondary text-sm" onClick={() => setDocFee(d, true)}>{t('Needs payment', 'Gawing may bayad')}</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('Other charges', 'Iba pang bayarin')}</h2>
          <button className="btn-primary" onClick={() => setEditing({ ...emptyItem })}>{t('Add charge', 'Magdagdag ng bayarin')}</button>
        </div>
        {editing && (
          <form onSubmit={saveItem} className="mb-4 grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="pi-name" className="field-label">{t('Name', 'Pangalan')}</label>
              <input id="pi-name" required className="field-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pi-desc" className="field-label">{t('Description (optional)', 'Paglalarawan (hindi kailangan)')}</label>
              <input id="pi-desc" className="field-input" value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>
            <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
              <input type="checkbox" className="h-5 w-5" checked={editing.requires_payment} onChange={(e) => setEditing({ ...editing, requires_payment: e.target.checked })} />
              <span>{t('Needs payment', 'May bayad')}</span>
            </label>
            {editing.requires_payment && (
              <>
                <div>
                  <label htmlFor="pi-amt" className="field-label">{t('Amount (₱)', 'Halaga (₱)')}</label>
                  <input id="pi-amt" type="number" min="0" step="0.01" className="field-input" value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: Number(e.target.value) })} />
                </div>
                <div>
                  <label htmlFor="pi-unit" className="field-label">{t('Per (optional)', 'Bawat (hindi kailangan)')}</label>
                  <input id="pi-unit" className="field-input" placeholder={t('per hour, per day, each', 'bawat oras, bawat araw, bawat isa')} value={editing.unit ?? ''} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} />
                </div>
              </>
            )}
            <div>
              <label htmlFor="pi-cat" className="field-label">{t('Group', 'Grupo')}</label>
              <input id="pi-cat" required className="field-input" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
            </div>
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5" checked={editing.is_active ?? true} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} />
              <span>{t('Show to the public', 'Ipakita sa publiko')}</span>
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button className="btn-primary">{t('Save', 'I-save')}</button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t('Cancel', 'Kanselahin')}</button>
            </div>
          </form>
        )}
        {!items ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className={i.is_active ? '' : 'text-muted line-through'}>{i.name} <span className="text-xs text-muted">({i.category})</span></span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold">{i.requires_payment ? `${peso(i.amount)}${i.unit ? ` ${i.unit}` : ''}` : t('Free', 'Libre')}</span>
                  <button className="btn-secondary text-sm" onClick={() => setEditing({ ...i, amount: Number(i.amount) })}>{t('Edit', 'I-edit')}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
