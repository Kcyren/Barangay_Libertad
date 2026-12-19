import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Alert, Spinner } from '../../components/ui';
import { peso } from '../../components/services';

type Row = { id: string | null; kind: 'income' | 'expense'; category: string; budget: number | null; actual: number; note: string | null; percent: number | null };
type Budget = { year: number; has_budget: boolean; rows: Row[] };

function useBudget(year: number) {
  const [data, setData] = useState<Budget | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setData(null);
    api<Budget>(`/budget?year=${year}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [year]);
  useEffect(load, [load]);
  return { data, error, load };
}

/** Public: the approved budget for each category next to what was actually spent or received. */
export function BudgetVsActual({ year }: { year: number }) {
  const { t } = useLang();
  const { data, error } = useBudget(year);
  if (error) return null;
  if (!data) return <Spinner />;
  if (!data.has_budget) return null;
  const side = (kind: 'income' | 'expense') => data.rows.filter((r) => r.kind === kind && (r.budget || r.actual));
  const total = (kind: 'income' | 'expense', k: 'budget' | 'actual') => side(kind).reduce((a, r) => a + Number(r[k] ?? 0), 0);
  const thisYear = new Date().getFullYear();
  const elapsed = year < thisYear ? 100 : year > thisYear ? 0 : Math.round(((Date.now() - new Date(year, 0, 1).getTime()) / (365 * 86400000)) * 100);

  return (
    <section className="card space-y-4" aria-labelledby="bva-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="bva-title" className="text-lg font-semibold">{t(`Budget versus actual, ${year}`, `Badyet laban sa aktuwal, ${year}`)}</h2>
          <p className="text-sm text-muted">{t('The yearly budget the council approved, next to what has really been spent or received so far.', 'Ang taunang badyet na inaprubahan ng Sanggunian, katabi ng talagang nagastos o natanggap hanggang ngayon.')}</p>
        </div>
        {year === thisYear && <p className="text-xs font-semibold text-muted">{t(`${elapsed}% of the year has passed`, `${elapsed}% ng taon ang lumipas`)}</p>}
      </div>
      {(['expense', 'income'] as const).map((kind) => side(kind).length > 0 && (
        <div key={kind}>
          <h3 className="mb-2 font-semibold">{kind === 'expense' ? t('Spending', 'Gastos') : t('Money coming in', 'Pumapasok na pera')}</h3>
          <ul className="space-y-3">
            {side(kind).map((r) => {
              const pct = r.percent ?? (r.actual > 0 ? 999 : 0);
              const over = kind === 'expense' && r.budget !== null && r.actual > r.budget;
              const unbudgeted = r.budget === null;
              return (
                <li key={r.category}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-semibold text-ink">{r.category}</span>
                    <span className="tabular-nums">
                      <b>{peso(r.actual)}</b> <span className="text-muted">{unbudgeted ? t('· not in the budget', '· wala sa badyet') : `${t('of', 'sa')} ${peso(r.budget)} (${r.percent}%)`}</span>
                    </span>
                  </div>
                  <div className="relative mt-1 h-2.5 overflow-hidden rounded-full bg-canvas" role="img" aria-label={`${r.category}: ${unbudgeted ? '' : `${r.percent}%`}`}>
                    <div className={`h-full rounded-full ${over || unbudgeted ? 'bg-danger' : kind === 'expense' ? 'bg-[#e87a2a]' : 'bg-[#257de0]'}`} style={{ width: `${Math.min(100, unbudgeted ? 100 : pct)}%` }} />
                    {year === thisYear && !unbudgeted && <span aria-hidden className="absolute top-0 h-full w-0.5 bg-ink/40" style={{ left: `${elapsed}%` }} />}
                  </div>
                  {over && <p className="mt-0.5 text-xs font-semibold text-danger">{t(`Over the budget by ${peso(r.actual - (r.budget ?? 0))}`, `Lampas sa badyet nang ${peso(r.actual - (r.budget ?? 0))}`)}</p>}
                  {r.note && <p className="mt-0.5 text-xs text-muted">{r.note}</p>}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 border-t border-line pt-2 text-sm font-semibold">{t('Total', 'Kabuuan')}: {peso(total(kind, 'actual'))} {t('of', 'sa')} {peso(total(kind, 'budget'))}</p>
        </div>
      ))}
      {year === thisYear && <p className="text-xs text-muted">{t('The thin line on each bar shows how much of the year has passed, to compare against.', 'Ang manipis na linya sa bawat bar ay kung gaano na kalayo ang taon, para maihambing.')}</p>}
    </section>
  );
}

type Line = { kind: 'income' | 'expense'; category: string; amount: string; note: string };

/** Treasurer: type the approved budget lines for a year. */
export function BudgetEditor() {
  const { t } = useLang();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, load } = useBudget(year);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [cats, setCats] = useState<{ income: string[]; expense: string[] }>({ income: [], expense: [] });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api<typeof cats>('/funds/categories').then(setCats).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!data) return;
    const planned = data.rows.filter((r) => r.budget !== null).map((r) => ({ kind: r.kind, category: r.category, amount: String(r.budget), note: r.note ?? '' }));
    setLines(planned.length ? planned : cats.expense.map((c) => ({ kind: 'expense' as const, category: c, amount: '', note: '' })));
  }, [data, cats.expense]);

  async function save() {
    if (!lines) return;
    setErr('');
    setMsg('');
    try {
      await api(`/manage/budget/${year}`, { method: 'PUT', json: { lines: lines.filter((l) => l.category.trim() && l.amount !== '').map((l) => ({ kind: l.kind, category: l.category.trim(), amount: Number(l.amount), note: l.note })) } });
      setMsg(t('Saved. It now shows on the public Transparency board.', 'Na-save. Makikita na ito sa pampublikong Transparency board.'));
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  }
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls?.map((l, j) => (j === i ? { ...l, ...patch } : l)) ?? null);
  const total = (k: Line['kind']) => (lines ?? []).filter((l) => l.kind === k).reduce((a, l) => a + (Number(l.amount) || 0), 0);

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t('Approved yearly budget', 'Inaprubahang taunang badyet')}</h2>
            <p className="text-sm text-muted">{t('Type the amount for each category from the approved Annual Budget. Use the same category names as the money records, so the public can compare budget with actual.', 'I-type ang halaga ng bawat kategorya mula sa inaprubahang Taunang Badyet. Gamitin ang parehong pangalan ng kategorya sa talaan ng pera, para maihambing ng publiko ang badyet at aktuwal.')}</p>
          </div>
          <select aria-label={t('Year', 'Taon')} className="field-input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() + 1 - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {msg && <Alert tone="ok">{msg}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        {!lines ? <Spinner /> : (
          <>
            <datalist id="bud-exp">{cats.expense.map((c) => <option key={c} value={c} />)}</datalist>
            <datalist id="bud-inc">{cats.income.map((c) => <option key={c} value={c} />)}</datalist>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-1">{t('Type', 'Uri')}</th><th>{t('Category', 'Kategorya')}</th><th>{t('Budget (₱)', 'Badyet (₱)')}</th><th>{t('Note (optional)', 'Tala (hindi kailangan)')}</th><th /></tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td className="py-1 pr-2"><select aria-label={t('Type', 'Uri')} className="field-input" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as Line['kind'] })}><option value="expense">{t('Spending', 'Gastos')}</option><option value="income">{t('Income', 'Kita')}</option></select></td>
                      <td className="pr-2"><input aria-label={t('Category', 'Kategorya')} list={l.kind === 'expense' ? 'bud-exp' : 'bud-inc'} maxLength={120} className="field-input" value={l.category} onChange={(e) => set(i, { category: e.target.value })} /></td>
                      <td className="pr-2"><input aria-label={t('Budget', 'Badyet')} type="number" min={0} step="0.01" inputMode="decimal" className="field-input w-36" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} /></td>
                      <td className="pr-2"><input aria-label={t('Note', 'Tala')} maxLength={300} className="field-input" value={l.note} onChange={(e) => set(i, { note: e.target.value })} /></td>
                      <td><button type="button" className="btn-secondary text-danger" aria-label={t('Remove line', 'Alisin ang linya')} onClick={() => setLines((ls) => ls?.filter((_, j) => j !== i) ?? null)}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...(ls ?? []), { kind: 'expense', category: '', amount: '', note: '' }])}>{t('Add a line', 'Magdagdag ng linya')}</button>
              <p className="text-sm">{t('Spending total', 'Kabuuang gastos')}: <b>{peso(total('expense'))}</b> · {t('Income total', 'Kabuuang kita')}: <b>{peso(total('income'))}</b></p>
            </div>
            <button className="btn-primary" onClick={save}>{t('Save budget', 'I-save ang badyet')}</button>
          </>
        )}
      </div>
      <BudgetVsActual year={year} />
    </div>
  );
}
