import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { downloadFile } from '../../components/services';

type Kind = 'population' | 'documents' | 'blotter';
type Report = { barangay: string; municipality: string | null; province: string | null; title: string; period: string; tables: { heading: string; columns: string[]; rows: (string | number)[][] }[] };

export function MonthlyReportsPage() {
  const { hasRole } = useAuth();
  const { t } = useLang();
  const records = hasRole('barangay_admin', 'secretary');
  const health = hasRole('barangay_admin', 'health_admin');
  const kinds: { key: Kind | 'health'; en: string; fil: string; icon: string; sub: [string, string]; show: boolean }[] = [
    { key: 'population', en: 'Population', fil: 'Populasyon', icon: '👥', sub: ['By purok, age group and special groups; births, deaths, moves', 'Ayon sa purok, edad at espesyal na grupo; dagdag, pumanaw, lumipat'], show: records },
    { key: 'documents', en: 'Documents released', fil: 'Naibigay na dokumento', icon: '📄', sub: ['Each paper released or denied, and fees', 'Bawat papel na naibigay o tinanggihan, at bayad'], show: records || hasRole('treasurer') },
    { key: 'blotter', en: 'Blotter summary', fil: 'Buod ng blotter', icon: '⚖️', sub: ['Cases filed and settled, and other reports', 'Mga kasong naisampa at naayos, at iba pang ulat'], show: records },
    { key: 'health', en: 'Health center (RHU)', fil: 'Health center (RHU)', icon: '➕', sub: ['Medicine stock report for the Rural Health Unit', 'Ulat ng stock ng gamot para sa RHU'], show: health },
  ];
  const shown = kinds.filter((k) => k.show);
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [kind, setKind] = useState<Kind | 'health'>(shown[0]?.key ?? 'population');
  const [month, setMonth] = useState(`${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [year, mon] = month.split('-').map(Number) as [number, number];

  useEffect(() => {
    if (kind === 'health') return;
    setData(null);
    setError('');
    api<Report>(`/manage/monthly-report?kind=${kind}&year=${year}&month=${mon}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [kind, year, mon]);

  async function download() {
    try {
      if (kind === 'health') await downloadFile(`/manage/medicines-report?month=${month}&format=csv`, `medicine-stock-${month}.csv`);
      else await downloadFile(`/manage/monthly-report?kind=${kind}&year=${year}&month=${mon}&format=csv`, `${kind}-${month}.csv`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-5">
      <style>{`@media print { header, nav, footer, .no-print { display: none !important; } main { max-width: none !important; padding: 0 !important; } body { background: white; } .print-sheet { box-shadow: none !important; border: 0 !important; } }`}</style>
      <div className="no-print space-y-5">
        <PageHeader title={t('Monthly reports', 'Buwanang ulat')} subtitle={t('Reports for the municipality. Pick one and a month, then print it or download it for Excel.', 'Mga ulat para sa munisipyo. Pumili ng isa at ng buwan, saka i-print o i-download para sa Excel.')} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {shown.map((k) => (
            <button key={k.key} onClick={() => setKind(k.key)} aria-pressed={kind === k.key} className={`fee-card rounded-2xl border p-4 text-left ${kind === k.key ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-brand/40'}`}>
              <span aria-hidden className="text-2xl">{k.icon}</span>
              <span className="mt-1 block font-semibold text-ink">{t(k.en, k.fil)}</span>
              <span className="block text-xs text-muted">{t(...k.sub)}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="mr-month" className="field-label">{t('Month', 'Buwan')}</label>
            <input id="mr-month" type="month" className="field-input" value={month} max={`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </div>
          {kind !== 'health' && <button className="btn-primary" disabled={!data} onClick={() => window.print()}>{t('Print', 'I-print')}</button>}
          <button className="btn-secondary" onClick={download}>{t('Download for Excel (CSV)', 'I-download para sa Excel (CSV)')}</button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>

      {kind === 'health' ? (
        <p className="card text-muted">{t('The health center report comes from the medicine stock records. Tap Download to get it; the full view is in Medicines > Monthly report.', 'Ang ulat ng health center ay galing sa talaan ng stock ng gamot. Pindutin ang I-download; ang buong tingin ay nasa Mga gamot > Buwanang ulat.')}</p>
      ) : !data ? (!error && <Spinner />) : (
        <article className="print-sheet card mx-auto max-w-4xl space-y-6 bg-white text-black">
          <header className="text-center" style={{ display: 'block' }}>
            <p className="text-sm">Republic of the Philippines</p>
            {data.province && <p className="text-sm">Province of {data.province}</p>}
            {data.municipality && <p className="text-sm">{data.municipality}</p>}
            <p className="font-bold uppercase">{data.barangay}</p>
            <h2 className="mt-3 text-xl font-bold">{data.title}</h2>
            <p className="text-sm">{data.period}</p>
          </header>
          {data.tables.map((tb) => (
            <section key={tb.heading}>
              <h3 className="mb-2 font-semibold">{tb.heading}</h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr>{tb.columns.map((c, i) => <th key={c} className={`border border-[#c9d6cf] bg-[#eef4f0] px-3 py-1.5 ${i ? 'text-right' : 'text-left'}`}>{c}</th>)}</tr></thead>
                  <tbody>
                    {tb.rows.length === 0 ? <tr><td colSpan={tb.columns.length} className="border border-[#c9d6cf] px-3 py-2 text-center text-muted">None</td></tr> : tb.rows.map((r, i) => (
                      <tr key={i} className={String(r[0]) === 'TOTAL' ? 'font-bold' : ''}>{r.map((v, j) => <td key={j} className={`border border-[#c9d6cf] px-3 py-1.5 ${j ? 'text-right tabular-nums' : ''}`}>{typeof v === 'number' ? v.toLocaleString('en-PH') : v}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <div className="grid grid-cols-2 gap-10 pt-10 text-center text-sm">
            <div><p className="border-t border-black pt-1">Prepared by</p></div>
            <div><p className="border-t border-black pt-1">Punong Barangay</p></div>
          </div>
        </article>
      )}
    </div>
  );
}
