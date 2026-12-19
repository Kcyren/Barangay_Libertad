import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Case = { id: string; report_id: string; case_no: string; nature: string | null; stage: string; title: string; report_number: string; settlement_date: string | null; certificate_no: string | null; created_at: string };
type Hearing = { id: string; kind: string; scheduled_at: string; place: string; case: Case };
type Data = { today: Hearing[]; scheduled: Hearing[]; unscheduled: Case[]; settled: Case[] };

const STAGE: Record<string, [string, string]> = {
  filed: ['Filed', 'Naisampa'],
  mediation: ['Mediation (Punong Barangay)', 'Mediation (Punong Barangay)'],
  conciliation: ['Conciliation (Lupon)', 'Conciliation (Lupon)'],
  settled: ['Settled', 'Naayos'],
  certificate_issued: ['Certificate to file action issued', 'May certificate to file action'],
};
const KIND: Record<string, [string, string]> = {
  mediation: ['Mediation', 'Mediation'],
  conciliation: ['Conciliation', 'Conciliation'],
  arbitration: ['Arbitration', 'Arbitration'],
};

/** Katarungang Pambarangay settlement schedule: today, upcoming, not yet scheduled, settled. */
export function SettlementsPage() {
  const { t } = useLang();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<keyof Data>('today');
  useEffect(() => { api<Data>('/manage/settlements').then(setData).catch((e) => setErr(errorMessage(e))); }, []);

  const tabs: [keyof Data, string, string][] = [
    ['today', 'Hearings today', 'Pagdinig ngayon'],
    ['scheduled', 'Scheduled', 'Nakaiskedyul'],
    ['unscheduled', 'No hearing yet', 'Wala pang pagdinig'],
    ['settled', 'Settled cases', 'Naayos na kaso'],
  ];
  const caseLine = (c: Case) => (
    <Link to={`/admin/resident-reports/${c.report_id}`} className="font-semibold text-brand underline">{c.case_no}</Link>
  );

  return (
    <div className="space-y-5">
      <PageHeader title={t('Settlement schedule', 'Iskedyul ng pag-aayos')} subtitle={t('Katarungang Pambarangay hearings and cases. Open a case to set a hearing or record the result.', 'Mga pagdinig at kaso sa Katarungang Pambarangay. Buksan ang kaso para magtakda ng pagdinig o itala ang resulta.')} />
      {err && <Alert tone="danger">{err}</Alert>}
      {!data && !err && <Spinner />}
      {data && (
        <>
          <div role="tablist" className="flex flex-wrap gap-2">
            {tabs.map(([k, en, fil]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(k)}>
                {t(en, fil)} <span className={`rounded-full px-1.5 text-xs font-bold ${tab === k ? 'bg-white/20' : 'bg-brand-soft text-brand'}`}>{data[k].length}</span>
              </button>
            ))}
          </div>
          {data[tab].length === 0 && <p className="card text-muted">{t('Nothing here.', 'Walang laman.')}</p>}
          {(tab === 'today' || tab === 'scheduled') && (
            <ul className="space-y-2">
              {(data[tab] as Hearing[]).map((h) => (
                <li key={h.id} className="card flex flex-wrap items-center gap-3">
                  <div className="grid h-14 w-14 shrink-0 place-content-center rounded-xl bg-brand-soft text-center text-brand">
                    <span className="text-[0.65rem] font-bold uppercase">{new Date(h.scheduled_at).toLocaleDateString('en-PH', { month: 'short', timeZone: 'Asia/Manila' })}</span>
                    <span className="text-xl font-bold leading-none">{new Date(h.scheduled_at).toLocaleDateString('en-PH', { day: 'numeric', timeZone: 'Asia/Manila' })}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p>{caseLine(h.case)} · {t(...(KIND[h.kind] ?? [h.kind, h.kind]))}</p>
                    <p className="truncate text-sm">{h.case.title}</p>
                    <p className="text-sm text-muted">{formatDateTime(h.scheduled_at)} · {h.place}</p>
                  </div>
                  <Link to={`/admin/resident-reports/${h.case.report_id}`} className="btn-secondary min-h-10">{t('Open case', 'Buksan ang kaso')}</Link>
                </li>
              ))}
            </ul>
          )}
          {(tab === 'unscheduled' || tab === 'settled') && (
            <ul className="space-y-2">
              {(data[tab] as Case[]).map((c) => (
                <li key={c.id} className="card flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p>{caseLine(c)} · <span className="text-sm">{t(...(STAGE[c.stage] ?? [c.stage, c.stage]))}</span></p>
                    <p className="truncate text-sm">{c.title}</p>
                    <p className="text-sm text-muted">
                      {tab === 'settled'
                        ? (c.settlement_date ? t(`Settled ${formatDate(c.settlement_date)}`, `Naayos noong ${formatDate(c.settlement_date)}`) : c.certificate_no ? `Certificate ${c.certificate_no}` : '')
                        : t(`Filed ${formatDate(c.created_at)}`, `Naisampa noong ${formatDate(c.created_at)}`)}
                    </p>
                  </div>
                  <Link to={`/admin/resident-reports/${c.report_id}`} className={tab === 'unscheduled' ? 'btn-primary min-h-10' : 'btn-secondary min-h-10'}>{tab === 'unscheduled' ? t('Set a hearing', 'Magtakda ng pagdinig') : t('Open case', 'Buksan ang kaso')}</Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
