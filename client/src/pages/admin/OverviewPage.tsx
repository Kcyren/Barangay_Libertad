import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Overview = {
  year: number;
  population: null | {
    stats: { total: number; male: number; female: number; households: number; voters: number; pwd: number; solo_parents: number; deceased: number; moved_out: number; sectors: { children: number; youth: number; seniors: number; voting_age: number } };
    by_month: { added: number; deceased: number; moved_out: number }[];
  };
  blotter: null | { total: number; open: number; resolved: number; blotter: number; mediation: number; by_month: number[] };
  money: null | { income: number; expense: number; by_month: { income: number; expense: number }[] };
  requests: { total: number; released: number; waiting: number; denied: number; by_month: number[] };
};

const peso = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FIL = ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis'];

function Tile({ label, value, sub, to }: { label: string; value: string | number; sub?: string; to?: string }) {
  const body = (
    <>
      <p className="text-sm font-semibold text-muted">{label}</p>
      <p className="mt-1 font-[family-name:var(--font-display)] text-3xl font-bold">{typeof value === 'number' ? value.toLocaleString() : value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </>
  );
  return to ? <Link to={to} className="card block hover:bg-brand-soft">{body}</Link> : <div className="card">{body}</div>;
}

/** Simple monthly bars: one color, value written on hover and in the table under it. */
function Bars({ values, label, format = (n: number) => String(n) }: { values: number[]; label: string; format?: (n: number) => string }) {
  const { lang } = useLang();
  const months = lang === 'fil' ? MONTHS_FIL : MONTHS_EN;
  const max = Math.max(1, ...values);
  if (values.every((v) => v === 0)) return <p className="py-6 text-center text-sm text-muted">{lang === 'fil' ? 'Wala pang naitala.' : 'Nothing recorded yet.'}</p>;
  return (
    <figure>
      <div className="flex h-40 items-end gap-1.5" role="img" aria-label={label}>
        {values.map((v, i) => (
          <div key={i} className="group relative flex h-full flex-1 flex-col justify-end">
            <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[0.68rem] text-white group-hover:block">{format(v)}</span>
            <div className="rounded-t bg-brand" style={{ height: `${(v / max) * 100}%`, minHeight: v ? 4 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5 text-center text-[0.65rem] text-muted">{months.map((m) => <span key={m} className="flex-1">{m}</span>)}</div>
    </figure>
  );
}

export function OverviewPage() {
  const { t } = useLang();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setData(null);
    api<Overview>(`/manage/overview?year=${year}`).then(setData).catch((e) => setErr(errorMessage(e)));
  }, [year]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Barangay overview', 'Kabuuang tanaw ng barangay')}
        subtitle={t('Population, blotter cases, money and requests for the whole year. Numbers only, no names.', 'Populasyon, kaso sa blotter, pera at hiling sa buong taon. Bilang lang, walang pangalan.')}
        actions={
          <select className="field-input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={t('Year', 'Taon')}>
            {Array.from({ length: 5 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        }
      />
      {err && <Alert tone="danger">{err}</Alert>}
      {!data && !err && <Spinner />}
      {data && (
        <>
          {data.population && (
            <section className="space-y-3" aria-label={t('Population', 'Populasyon')}>
              <h2 className="text-lg font-bold">{t('Population (today)', 'Populasyon (ngayon)')}</h2>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile label={t('People living here', 'Nakatira dito')} value={data.population.stats.total} sub={t(`${data.population.stats.male} male · ${data.population.stats.female} female`, `${data.population.stats.male} lalaki · ${data.population.stats.female} babae`)} to="/admin/population" />
                <Tile label={t('Households', 'Sambahayan')} value={data.population.stats.households} />
                <Tile label={t('Senior citizens (60+)', 'Senior citizen (60+)')} value={data.population.stats.sectors.seniors} sub={t(`${data.population.stats.pwd} PWD · ${data.population.stats.solo_parents} solo parents`, `${data.population.stats.pwd} PWD · ${data.population.stats.solo_parents} solo parent`)} />
                <Tile label={t('Voters', 'Botante')} value={data.population.stats.voters} sub={t(`${data.population.stats.sectors.youth} youth (15–30)`, `${data.population.stats.sectors.youth} kabataan (15–30)`)} />
              </div>
              <div className="card">
                <p className="mb-3 text-sm font-semibold">{t(`Changes in ${data.year}`, `Mga pagbabago sa ${data.year}`)}: {t('added', 'nadagdag')} {data.population.by_month.reduce((s, m) => s + m.added, 0)} · {t('died', 'pumanaw')} {data.population.by_month.reduce((s, m) => s + m.deceased, 0)} · {t('moved away', 'lumipat')} {data.population.by_month.reduce((s, m) => s + m.moved_out, 0)}</p>
                <Bars label={t('People added per month', 'Nadagdag bawat buwan')} values={data.population.by_month.map((m) => m.added)} />
              </div>
            </section>
          )}

          {data.blotter && (
            <section className="space-y-3" aria-label="Blotter">
              <h2 className="text-lg font-bold">{t(`Blotter and settlement cases in ${data.year}`, `Blotter at kaso ng pag-aayos sa ${data.year}`)}</h2>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile label={t('All cases', 'Lahat ng kaso')} value={data.blotter.total} to="/admin/resident-reports" />
                <Tile label={t('Still open', 'Bukas pa')} value={data.blotter.open} />
                <Tile label={t('Settled or closed', 'Naayos o sarado')} value={data.blotter.resolved} />
                <Tile label={t('Blotter / mediation', 'Blotter / mediation')} value={`${data.blotter.blotter} / ${data.blotter.mediation}`} />
              </div>
              <div className="card"><Bars label={t('Cases per month', 'Kaso bawat buwan')} values={data.blotter.by_month} /></div>
            </section>
          )}

          {data.money && (
            <section className="space-y-3" aria-label={t('Money', 'Pera')}>
              <h2 className="text-lg font-bold">{t(`Money in ${data.year}`, `Pera sa ${data.year}`)}</h2>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <Tile label={t('Money in (income)', 'Pumasok (kita)')} value={peso(data.money.income)} to="/admin/funds" />
                <Tile label={t('Money out (expenses)', 'Lumabas (gastos)')} value={peso(data.money.expense)} />
                <Tile label={t('Balance for the year', 'Natira sa taon')} value={peso(data.money.income - data.money.expense)} />
              </div>
              <div className="card"><p className="mb-3 text-sm font-semibold">{t('Income per month', 'Kita bawat buwan')}</p><Bars label={t('Income per month', 'Kita bawat buwan')} values={data.money.by_month.map((m) => m.income)} format={peso} /></div>
            </section>
          )}

          <section className="space-y-3" aria-label={t('Requests', 'Mga hiling')}>
            <h2 className="text-lg font-bold">{t(`Document requests in ${data.year}`, `Hiling na dokumento sa ${data.year}`)}</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label={t('All requests', 'Lahat ng hiling')} value={data.requests.total} to="/admin/requests" />
              <Tile label={t('Released', 'Naibigay')} value={data.requests.released} />
              <Tile label={t('Still waiting', 'Naghihintay pa')} value={data.requests.waiting} />
              <Tile label={t('Denied', 'Tinanggihan')} value={data.requests.denied} />
            </div>
            <div className="card"><Bars label={t('Requests per month', 'Hiling bawat buwan')} values={data.requests.by_month} /></div>
          </section>
        </>
      )}
    </div>
  );
}
