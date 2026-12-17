import { useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert } from '../../components/ui';

/** Katarungan pang Barangay: guide, eligibility check and case tracking, in simple English. */

export type KpHearing = { id: string; kind: 'mediation' | 'conciliation' | 'arbitration'; scheduled_at: string; place: string; status: 'scheduled' | 'held' | 'postponed' | 'no_show'; result_note: string | null };
export type KpCaseInfo = {
  id: string;
  case_no: string;
  nature: string | null;
  stage: 'filed' | 'mediation' | 'conciliation' | 'settled' | 'certificate_issued' | 'dismissed' | 'withdrawn';
  settlement_date: string | null;
  settlement_summary: string | null;
  certificate_no: string | null;
  certificate_date: string | null;
  hearings: KpHearing[];
};

export const KP_NATURE: Record<string, string> = {
  neighbor: 'Dispute between neighbors',
  debt: 'Small debt or unpaid loan, rent or wages',
  minor_offense: 'Minor offense with a private victim',
  family: 'Family dispute (not VAWC)',
  other: 'Other',
};

export function KpGuide() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card border-l-4 border-l-ok">
        <h2 className="mb-2 font-bold text-ok">✓ Cases that go to the barangay first</h2>
        <ul className="ml-5 list-disc space-y-1.5 text-sm">
          <li><b>Disputes between neighbors</b>: noise, boundaries, trespass, animals or blocked paths.</li>
          <li><b>Small debts</b>: unpaid loans, rent or wages between private persons.</li>
          <li><b>Minor offenses with a private victim</b> (up to 1 year in jail or a fine of up to ₱5,000): slight physical injuries, threats, slander, minor damage to property.</li>
          <li><b>Family disputes that are not VAWC</b>: property or support.</li>
        </ul>
      </section>
      <section className="card border-l-4 border-l-danger">
        <h2 className="mb-2 font-bold text-danger">✕ Cases that skip the barangay</h2>
        <ul className="ml-5 list-disc space-y-1.5 text-sm">
          <li><b>VAWC</b> (violence against women and children). These cannot be mediated. <Link to="/help" className="font-semibold underline">Get confidential help</Link>.</li>
          <li><b>Serious crimes</b> (over 1 year in jail or over ₱5,000 fine) or crimes with no private victim. Go to the police.</li>
          <li><b>One side is the government</b>, or a public officer acting in their job.</li>
          <li><b>The other side lives in another city or town</b>, unless your barangays are next to each other.</li>
          <li><b>Urgent cases</b>: someone is detained, or the case is about to expire.</li>
          <li><b>Labor and agrarian disputes</b>, and cases involving companies.</li>
        </ul>
      </section>
      <section className="card lg:col-span-2">
        <h2 className="mb-3 font-bold">How it works</h2>
        <ol className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['1. File the complaint', 'You get a case number. The barangay sends a summons to the other side.'],
            ['2. Mediation', 'The Punong Barangay meets both sides and helps you agree.'],
            ['3. Conciliation', 'If there is no agreement, a Pangkat (3 Lupon members) tries again.'],
            ['4. Result', 'You sign a settlement, or the Lupon gives a Certificate to File Action so you can go to court.'],
          ].map(([h, p]) => (
            <li key={h} className="rounded-xl bg-canvas p-3">
              <p className="font-bold">{h}</p>
              <p className="mt-1 text-muted">{p}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

const QUESTIONS: { q: string; stop: string; link?: { to: string; label: string } }[] = [
  { q: 'Is this about violence or abuse against a woman or a child?', stop: 'VAWC cases cannot be mediated. Get confidential help from the VAW desk.', link: { to: '/help', label: 'Get confidential help' } },
  { q: 'Is it a serious crime (jail over 1 year or fine over ₱5,000), or is there no private victim?', stop: 'Serious crimes go to the police (PNP 117 or 911), not the barangay.' },
  { q: 'Is the other side the government, or a public officer acting in their job?', stop: 'Cases against the government or a public officer in their job do not go through the barangay.' },
  { q: 'Does the other side live in another city or town (not a barangay next to ours)?', stop: 'The barangay can only mediate when both sides live in the same city or town, or in barangays next to each other.' },
  { q: 'Is someone detained, or is the case about to expire?', stop: 'Urgent cases can go straight to court or the police. Ask the barangay hall or PAO for help.' },
  { q: 'Is it a labor or farm-land (agrarian) dispute, or is one side a company?', stop: 'Labor cases go to DOLE or NLRC, land cases to DAR, and company cases to the proper office or court.' },
];

/** Short yes/no check before filing. Calls onPass when the case can go to the barangay. */
export function KpCheck({ onPass }: { onPass: () => void }) {
  const [answers, setAnswers] = useState<(boolean | null)[]>(QUESTIONS.map(() => null));
  const stopAt = answers.findIndex((a) => a === true);
  const done = answers.every((a) => a === false);
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-bold">Can the barangay handle your case?</h2>
        <p className="text-sm text-muted">Answer 6 quick questions.</p>
      </div>
      <ol className="space-y-3">
        {QUESTIONS.map((item, i) => {
          if (i > 0 && answers[i - 1] !== false) return null;
          return (
            <li key={item.q} className="rounded-xl border border-line p-3">
              <p className="text-sm font-semibold">{i + 1}. {item.q}</p>
              <div className="mt-2 flex gap-2">
                {[true, false].map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={answers[i] === v}
                    className={`min-h-9 rounded-full border px-4 text-sm font-bold transition ${answers[i] === v ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-brand-soft'}`}
                    onClick={() => setAnswers((a) => a.map((x, j) => (j === i ? v : j > i ? null : x)))}
                  >
                    {v ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
              {answers[i] === true && (
                <div className="mt-3">
                  <Alert tone="warn" title="This case does not go through the barangay">
                    {item.stop} {item.link && <Link to={item.link.to} className="font-semibold underline">{item.link.label}</Link>}
                  </Alert>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {done && stopAt === -1 && (
        <div className="flex flex-wrap items-center gap-3">
          <Alert tone="ok">The barangay can handle this. Continue to file your complaint.</Alert>
          <button type="button" className="btn-primary" onClick={onPass}>Continue</button>
        </div>
      )}
    </section>
  );
}

const STEPS: { key: string; label: string }[] = [
  { key: 'filed', label: 'Filed' },
  { key: 'mediation', label: 'Mediation' },
  { key: 'conciliation', label: 'Conciliation' },
  { key: 'end', label: 'Result' },
];
const END_TEXT: Record<string, string> = {
  settled: 'Settled',
  certificate_issued: 'Certificate to File Action',
  dismissed: 'Dismissed',
  withdrawn: 'Withdrawn',
};
const HEARING_STATUS: Record<KpHearing['status'], string> = { scheduled: 'Scheduled', held: 'Held', postponed: 'Postponed', no_show: 'Did not attend' };
const KIND: Record<KpHearing['kind'], string> = { mediation: 'Mediation (Punong Barangay)', conciliation: 'Conciliation (Pangkat)', arbitration: 'Arbitration' };

/** The case card: everyone involved sees the stage and hearings; the Barangay office also gets the controls. */
export function KpCaseCard({ kp, canHandle, onChange }: { kp: KpCaseInfo; canHandle: boolean; onChange: () => void }) {
  const closed = ['settled', 'certificate_issued', 'dismissed', 'withdrawn'].includes(kp.stage);
  const at = closed ? 3 : STEPS.findIndex((s) => s.key === kp.stage);
  const next = kp.hearings.filter((h) => h.status === 'scheduled' && Date.parse(h.scheduled_at) > Date.now())[0];
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Katarungan pang Barangay</p>
          <h2 className="text-lg font-bold">Case {kp.case_no}</h2>
          {kp.nature && <p className="text-sm text-muted">{KP_NATURE[kp.nature] ?? kp.nature}</p>}
        </div>
        {closed && <span className={`rounded-full px-3 py-1 text-xs font-bold ${kp.stage === 'settled' ? 'bg-ok-soft text-ok' : kp.stage === 'certificate_issued' ? 'bg-brand-soft text-brand' : 'bg-canvas text-muted'}`}>{END_TEXT[kp.stage]}</span>}
      </div>
      <ol className="grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => (
          <li key={s.key} className="text-center">
            <div className={`mx-auto mb-1.5 h-2 rounded-full ${i <= at ? 'bg-brand' : 'bg-line'}`} />
            <span className={`text-[0.72rem] font-semibold ${i <= at ? 'text-ink' : 'text-muted'}`}>{i === 3 && closed ? END_TEXT[kp.stage] : s.label}</span>
          </li>
        ))}
      </ol>

      {next && (
        <Alert tone="info" title="Next hearing">
          {KIND[next.kind]} · {formatDateTime(next.scheduled_at)} · {next.place}. Please come on time and bring a valid ID.
        </Alert>
      )}
      {kp.stage === 'settled' && (
        <Alert tone="ok" title={`Settled on ${formatDate(kp.settlement_date)}`}>
          {kp.settlement_summary}
          <p className="mt-1 text-xs">Either side may take back (repudiate) the settlement within 10 days if their consent was obtained by fraud, violence or intimidation. You can request a copy of the settlement agreement under Services.</p>
        </Alert>
      )}
      {kp.stage === 'certificate_issued' && (
        <Alert tone="info" title={`Certificate to File Action No. ${kp.certificate_no}`}>
          Issued on {formatDate(kp.certificate_date)}. Bring it when you file your case in court or with the proper office. Claim it at the barangay hall.
        </Alert>
      )}

      <div>
        <h3 className="mb-2 text-sm font-bold">Hearings</h3>
        {kp.hearings.length === 0 ? (
          <p className="text-sm text-muted">No hearing set yet. The barangay will set a date and notify you.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {kp.hearings.map((h) => <HearingRow key={h.id} h={h} canHandle={canHandle && !closed} onChange={onChange} />)}
          </ul>
        )}
      </div>

      {canHandle && !closed && <KpControls kp={kp} onChange={onChange} />}
    </section>
  );
}

function HearingRow({ h, canHandle, onChange }: { h: KpHearing; canHandle: boolean; onChange: () => void }) {
  const [status, setStatus] = useState(h.status);
  const [note, setNote] = useState(h.result_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <li className="p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{formatDateTime(h.scheduled_at)}</span>
        <span className="text-muted">· {KIND[h.kind]} · {h.place}</span>
        <span className="ml-auto rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold">{HEARING_STATUS[h.status]}</span>
      </div>
      {canHandle && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <select className="field-input min-h-9 w-auto py-1 text-sm" value={status} onChange={(e) => setStatus(e.target.value as KpHearing['status'])} aria-label="Hearing result">
            {Object.entries(HEARING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="field-input min-h-9 flex-1 py-1 text-sm" placeholder="Notes (staff only)" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <button
            type="button"
            className="btn-secondary min-h-9 px-3 text-xs"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api(`/manage/kp-hearings/${h.id}`, { method: 'POST', json: { status, result_note: note } });
                onChange();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </button>
          {error && <p className="basis-full text-danger">{error}</p>}
        </div>
      )}
      {!canHandle && h.result_note && <p className="mt-1 text-muted">{h.result_note}</p>}
    </li>
  );
}

function KpControls({ kp, onChange }: { kp: KpCaseInfo; onChange: () => void }) {
  const [kind, setKind] = useState<KpHearing['kind']>(kp.stage === 'conciliation' ? 'conciliation' : 'mediation');
  const [when, setWhen] = useState('');
  const [place, setPlace] = useState('Barangay hall');
  const [stage, setStage] = useState('');
  const [f, setF] = useState({ settlement_date: '', settlement_summary: '', certificate_no: '', certificate_date: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (path: string, json: unknown) => {
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'POST', json });
      setWhen('');
      setStage('');
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-brand/30 bg-brand-soft/40 p-4">
      <h3 className="font-bold">Handle the case</h3>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-2 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end">
        <label className="text-sm">
          <span className="field-label">Hearing</span>
          <select className="field-input" value={kind} onChange={(e) => setKind(e.target.value as KpHearing['kind'])}>
            <option value="mediation">Mediation (Punong Barangay)</option>
            <option value="conciliation">Conciliation (Pangkat)</option>
            <option value="arbitration">Arbitration</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="field-label">Date and time</span>
          <input type="datetime-local" className="field-input" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="field-label">Place</span>
          <input className="field-input" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} />
        </label>
        <button type="button" className="btn-primary" disabled={busy || !when} onClick={() => run(`/manage/kp-cases/${kp.id}/hearings`, { kind, scheduled_at: new Date(when).toISOString(), place })}>
          Set hearing
        </button>
      </div>
      <p className="text-xs text-muted">The complainant is notified. Send the summons to the other side as usual.</p>

      <div className="border-t border-line pt-3">
        <label className="text-sm">
          <span className="field-label">Move the case to</span>
          <select className="field-input max-w-sm" value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">Choose…</option>
            {kp.stage !== 'conciliation' && <option value="conciliation">Conciliation (refer to the Pangkat)</option>}
            <option value="settled">Settled (amicable settlement signed)</option>
            <option value="certificate_issued">No settlement: Certificate to File Action issued</option>
            <option value="dismissed">Dismissed</option>
            <option value="withdrawn">Withdrawn by the complainant</option>
          </select>
        </label>
        {stage === 'settled' && (
          <div className="mt-2 grid gap-2 sm:grid-cols-[200px_1fr]">
            <input type="date" className="field-input" aria-label="Settlement date" value={f.settlement_date} onChange={(e) => setF({ ...f, settlement_date: e.target.value })} />
            <input className="field-input" placeholder="Short summary of the agreement (the complainant sees this)" maxLength={2000} value={f.settlement_summary} onChange={(e) => setF({ ...f, settlement_summary: e.target.value })} />
          </div>
        )}
        {stage === 'certificate_issued' && (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input className="field-input" placeholder="Certificate number" maxLength={40} value={f.certificate_no} onChange={(e) => setF({ ...f, certificate_no: e.target.value })} />
            <input type="date" className="field-input" aria-label="Certificate date" value={f.certificate_date} onChange={(e) => setF({ ...f, certificate_date: e.target.value })} />
          </div>
        )}
        {stage && (
          <div className="mt-2 flex flex-wrap gap-2">
            <input className="field-input flex-1" placeholder={stage === 'dismissed' || stage === 'withdrawn' ? 'Reason (required)' : 'Note to the complainant (optional)'} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run(`/manage/kp-cases/${kp.id}/stage`, { stage, ...f })}>Save</button>
          </div>
        )}
      </div>
    </div>
  );
}
