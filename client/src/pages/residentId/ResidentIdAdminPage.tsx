import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { ResidentIdCard, cardName, useCardAssets, type CardSettings } from '../../components/ResidentIdCard';
import { MessageResident } from '../../components/OfficeMessages';
import { CHANGE_GROUPS, CardPreview, IdStatus, STATUS_TEXT, type IdApplication } from './shared';

type Tab = 'pending' | 'needs_changes' | 'for_printing' | 'printed' | 'released' | 'rejected';
type ListResponse = { applications: IdApplication[]; counts: Record<string, number>; punong_barangay_name: string | null; has_pb_signature: boolean };

const TABS: Tab[] = ['pending', 'needs_changes', 'for_printing', 'printed', 'released', 'rejected'];
/** Tabs where IDs can be ticked and printed together (new prints, or reprints). */
const PRINT_TABS: Tab[] = ['for_printing', 'printed', 'released'];

const SIZES = [
  { key: '63', label: '63.5 × 79 mm (2.5 × 3.1 in)', w: 63.5 },
  { key: '76', label: '76 × 95 mm (3 × 3.75 in)', w: 76.2 },
  { key: '54', label: '54 × 67.5 mm (small)', w: 54 },
];

export function ResidentIdAdminPage() {
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>('pending');
  const [data, setData] = useState<ListResponse | null>(null);
  const [settings, setSettings] = useState<CardSettings | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printing, setPrinting] = useState<IdApplication[] | null>(null);
  const [size, setSize] = useState(SIZES[0]!);
  const [handover, setHandover] = useState<Handover | null>(null);

  const load = () => {
    setError('');
    api<ListResponse>(`/manage/resident-ids?status=${tab}`).then(setData).catch((e) => setError(errorMessage(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); setSelected(new Set()); setOpenId(null); load(); }, [tab]);
  useEffect(() => { api<CardSettings>('/resident-ids/card-settings').then(setSettings).catch(() => undefined); }, []);

  const apps = data?.applications ?? [];

  const startPrint = (list: IdApplication[]) => setPrinting(list);
  const [notice, setNotice] = useState('');
  /** For IDs printed outside this website: move them to "Ready to claim" and tell the residents. */
  const markReady = async (ids: string[]) => {
    if (!ids.length) return;
    if (!confirm(t(`Mark ${ids.length} ID(s) as printed and ready to claim? The residents will be told to claim them at the barangay hall.`, `Markahan ang ${ids.length} ID bilang na-print at handa nang kunin? Sasabihan ang mga residente na kunin ito sa barangay hall.`))) return;
    setError('');
    try {
      await api('/manage/resident-ids/mark-printed', { method: 'POST', json: { ids } });
      setSelected(new Set());
      setOpenId(null);
      setNotice(t(`${ids.length} ID(s) moved to Ready to claim.`, `${ids.length} ID ang nailipat sa Handa nang kunin.`));
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-6">
      {handover && <HandoverSlip h={handover} onClose={() => setHandover(null)} />}
      <div className="print:hidden">
        <PageHeader
          title={t('Resident IDs', 'Mga Resident ID')}
          subtitle={t('Review applications. Approved IDs are made automatically: just print, take the thumbmark and release.', 'Suriin ang mga application. Kusang nagagawa ang ID kapag naaprubahan: i-print, kunan ng thumbmark at ibigay.')}
        />
        <PunongBarangayCard name={data?.punong_barangay_name ?? null} onChange={load} />

        <div role="tablist" className="mt-5 flex gap-1 overflow-x-auto border-b border-line">
          {TABS.map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ${tab === k ? 'border-[#b99a64] text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
              {t(...STATUS_TEXT[k])}
              {!!data?.counts[k] && <span className="rounded-full bg-brand px-1.5 text-[0.68rem] font-bold text-on-brand">{data.counts[k]}</span>}
            </button>
          ))}
        </div>

        {error && <div className="mt-4"><Alert tone="danger">{error}</Alert></div>}
        {notice && <div className="mt-4"><Alert tone="ok">{notice}</Alert></div>}
        {!data && !error && <Spinner />}

        {data && PRINT_TABS.includes(tab) && apps.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={selected.size === apps.length} onChange={(e) => setSelected(e.target.checked ? new Set(apps.map((a) => a.id)) : new Set())} />
              {t('Select all', 'Piliin lahat')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              {t('Card size', 'Laki ng card')}
              <select className="field-input min-h-9 w-auto py-1 text-sm" value={size.key} onChange={(e) => setSize(SIZES.find((s) => s.key === e.target.value)!)}>
                {SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
            {tab === 'for_printing' && (
              <button className="btn-secondary ml-auto" disabled={!selected.size} onClick={() => void markReady([...selected])} title={t('Use this if you printed the IDs another way', 'Gamitin ito kung na-print ang ID sa ibang paraan')}>
                ✓ {t('Mark as ready to claim', 'Markahang handa nang kunin')} ({selected.size})
              </button>
            )}
            <button className={`btn-primary ${tab === 'for_printing' ? '' : 'ml-auto'}`} disabled={!selected.size} onClick={() => startPrint(apps.filter((a) => selected.has(a.id)))}>
              🖨 {tab === 'for_printing' ? t('Print selected', 'I-print ang napili') : t('Reprint selected', 'I-print muli ang napili')} ({selected.size})
            </button>
          </div>
        )}

        {data && apps.length === 0 && <p className="card mt-4 text-muted">{t('Nothing here.', 'Walang laman.')}</p>}

        <ul className="mt-4 space-y-2">
          {apps.map((a) => (
            <li key={a.id} className={`card flex flex-wrap items-center gap-3 py-3 ${openId === a.id ? 'ring-2 ring-brand/30' : ''}`}>
              {PRINT_TABS.includes(tab) && (
                <input type="checkbox" aria-label={t('Select', 'Piliin')} checked={selected.has(a.id)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} />
              )}
              {a.photo_url ? <img src={a.photo_url} alt="" className="h-12 w-11 rounded-md border border-line object-cover" /> : <span className="h-12 w-11 rounded-md bg-canvas" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{cardName(a)}</p>
                <p className="text-xs text-muted">
                  {a.id_number ? `${a.id_number} · ` : ''}{t('Applied', 'Nag-apply')} {formatDate(a.created_at)}
                  {a.resubmit_count > 0 && ` · ${t('resubmitted', 'muling ipinasa')} ×${a.resubmit_count}`}
                  {a.print_count > 0 && ` · ${t('printed', 'na-print')} ×${a.print_count}`}
                </p>
              </div>
              {(a.duplicates?.length ?? 0) > 0 && <span className="rounded-full bg-danger/10 px-2.5 py-1 text-xs font-bold text-danger">⚠ {t('Possible duplicate', 'Posibleng doble')}</span>}
              <IdStatus status={a.status} />
              <button className="btn-secondary min-h-9 px-3 text-xs" onClick={() => setOpenId(openId === a.id ? null : a.id)}>{openId === a.id ? t('Close', 'Isara') : t('Open', 'Buksan')}</button>
              {openId === a.id && settings && (
                <div className="basis-full">
                  <Detail app={a} settings={settings} onDone={(h) => { setOpenId(null); if (h) setHandover(h); load(); }} onPrint={() => startPrint([a])} onReady={() => void markReady([a.id])} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {printing && settings && (
        <PrintSheet
          apps={printing}
          settings={settings}
          widthMm={size.w}
          onClose={() => setPrinting(null)}
          onPrinted={async () => {
            await api('/manage/resident-ids/mark-printed', { method: 'POST', json: { ids: printing.map((a) => a.id) } });
            setPrinting(null);
            setSelected(new Set());
            load();
          }}
        />
      )}
    </div>
  );
}

type Handover = { name: string; id_number: string; password: string };

/** Sign-in details for a resident who applied without an account. Shown once. */
function HandoverSlip({ h, onClose }: { h: Handover; onClose: () => void }) {
  const { t } = useLang();
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-4 print:static print:bg-transparent print:p-0" role="dialog" aria-modal="true" aria-labelledby="handover-title">
      <div className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl print:max-w-none print:shadow-none">
        <p className="eyebrow mb-1 print:hidden">{t('Give this to the resident', 'Ibigay sa residente')}</p>
        <h2 id="handover-title" className="text-xl font-bold">{t('Your sign-in for the barangay website', 'Iyong sign-in sa website ng barangay')}</h2>
        <p className="mt-1 text-sm text-muted">{h.name}</p>
        <dl className="mt-4 space-y-3 rounded-xl border-2 border-dashed border-brand bg-brand-soft p-4">
          <div><dt className="text-xs font-semibold uppercase tracking-wider text-muted">{t('Resident ID no. (sign in with this)', 'Resident ID no. (gamitin sa sign-in)')}</dt><dd className="font-mono text-2xl font-extrabold text-brand">{h.id_number}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wider text-muted">{t('Temporary password', 'Pansamantalang password')}</dt><dd className="font-mono text-2xl font-extrabold tracking-wider text-brand">{h.password}</dd></div>
        </dl>
        <ol className="mt-4 space-y-1 text-sm">
          <li>1. {t('Open', 'Buksan ang')} <b>{window.location.host}</b> {t('and tap Log in.', 'at i-tap ang Log in.')}</li>
          <li>2. {t('Type your Resident ID no. and this password.', 'I-type ang Resident ID no. at ang password na ito.')}</li>
          <li>3. {t('Change the password in Settings. Keep it private.', 'Palitan ang password sa Settings. Huwag ibahagi.')}</li>
        </ol>
        <p className="mt-3 text-xs text-warn print:hidden">{t('This password is shown only once. Print it or write it down for the resident now. If lost, use "Reset password" in Population, Residents list.', 'Isang beses lang ipapakita ang password. I-print o isulat ngayon. Kung mawala, gamitin ang "I-reset ang password" sa Populasyon.')}</p>
        <div className="mt-5 flex gap-2 print:hidden">
          <button type="button" className="btn-primary" onClick={() => window.print()}>{t('Print slip', 'I-print ang slip')}</button>
          <button type="button" className="btn-secondary" onClick={() => { if (confirm(t('Did you give the password to the resident? It will not be shown again.', 'Naibigay na ba ang password? Hindi na ito ipapakita ulit.'))) onClose(); }}>{t('Done', 'Tapos na')}</button>
        </div>
      </div>
    </div>
  );
}

function Detail({ app, settings, onDone, onPrint, onReady }: { app: IdApplication; settings: CardSettings; onDone: (handover?: Handover) => void; onPrint: () => void; onReady: () => void }) {
  const { t } = useLang();
  const [mode, setMode] = useState<'none' | 'changes' | 'decline'>('none');
  const [fields, setFields] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const act = async (path: string, json?: unknown) => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ login?: { id_number: string; password: string } }>(`/manage/resident-ids/${app.id}/${path}`, { method: 'POST', json: json ?? {} });
      onDone(r?.login ? { ...r.login, name: [app.first_name, app.middle_name, app.last_name, app.suffix].filter(Boolean).join(' ') } : undefined);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const prof = app.profile;
  const norm = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameOnCard = [app.first_name, app.middle_name, app.last_name, app.suffix].filter(Boolean).join(' ');
  const guest = app.created_via === 'guest';
  const unverified = !guest && !!prof && prof.status !== 'verified';
  const compare = prof && !guest && !unverified
    ? [
        [t('Name', 'Pangalan'), prof.full_name, nameOnCard],
        [t('Date of birth', 'Kapanganakan'), formatDate(prof.birthdate), formatDate(app.birthdate)],
        [t('Address', 'Tirahan'), prof.address, app.address ?? ''],
      ]
    : [];

  return (
    <div className="mt-3 grid gap-5 border-t border-line pt-4 lg:grid-cols-[340px_1fr]">
      <CardPreview data={app} settings={settings} images={{ photo: app.photo_url, signature: app.signature_url, pbSignature: app.pb_signature_url }} sample={!app.id_number} allowDownload={!!app.id_number} fileBase={`resident-id-${app.id_number ?? 'draft'}`} />
      <div className="space-y-4">
        {guest && (
          <Alert tone="warn" title={t('Applied without an account', 'Nag-apply nang walang account')}>
            {t(`Reference ${app.reference_no ?? ''}. There is no verified account to compare with, so check the details against a valid ID when the person claims the card. Approving also verifies their new account and adds them to the residents list.`, `Reference ${app.reference_no ?? ''}. Walang verified account na maihahambing, kaya suriin ang detalye laban sa valid ID kapag kinuha ang card. Ang pag-apruba ay magve-verify rin ng bagong account at idadagdag sila sa listahan ng mga residente.`)}
            <span className="mt-1 block text-xs">{t('Filled from', 'Pinunan mula sa')}: {app.filled_from === 'national_id' ? 'National ID' : app.filled_from === 'voters_id' ? "Voter's ID" : app.filled_from === 'other_id' ? t('Other ID', 'Ibang ID') : t('typed by the resident', 'tinype ng residente')}</span>
          </Alert>
        )}
        {unverified && (
          <Alert tone="warn" title={t('Account not yet verified', 'Hindi pa verified ang account')}>
            {t('This person signed up but is not verified yet, so check the details against a valid ID when they claim the card. Approving this Resident ID also verifies their account and adds them to the residents list.', 'Nag-sign up ang taong ito pero hindi pa verified, kaya suriin ang detalye laban sa valid ID kapag kinuha ang card. Ang pag-apruba ng Resident ID ay magve-verify rin ng account at idadagdag sila sa listahan ng mga residente.')}
          </Alert>
        )}
        <div className="rounded-xl border border-line bg-canvas p-3 text-sm">
          <p className="font-bold">{t('How this resident signs in', 'Paano mag-sign in ang residenteng ito')}</p>
          <p className="mt-1">
            {app.login_email
              ? <>{t('Email', 'Email')}: <strong className="break-all">{app.login_email}</strong>{app.id_number && <> · {t('or ID number', 'o ID number')} <strong>{app.id_number}</strong></>}</>
              : app.id_number
                ? <>{t('ID number', 'ID number')}: <strong>{app.id_number}</strong> ({t('no email given', 'walang ibinigay na email')})</>
                : t('The ID number is given when the ID is approved.', 'Ibibigay ang ID number kapag naaprubahan ang ID.')}
          </p>
          <p className="mt-1 text-xs text-muted">
            {t(
              'Passwords are never saved where staff can see them. For people who applied without an account, a first password shows once on the handover slip when you release the ID. If it is lost, go to Population, open the person, and tap Reset password.',
              'Hindi kailanman nase-save ang password kung saan makikita ng staff. Sa nag-apply nang walang account, isang beses lang lalabas ang unang password sa handover slip kapag ibinigay ang ID. Kung nawala, pumunta sa Populasyon, buksan ang tao, at pindutin ang I-reset ang password.',
            )}
          </p>
        </div>
        {(app.duplicates?.length ?? 0) > 0 && (
          <div className="rounded-xl border-2 border-danger/40 bg-danger/5 p-3">
            <p className="text-sm font-bold text-danger">⚠ {t('Possible duplicate: same name and birthdate', 'Posibleng doble: parehong pangalan at kapanganakan')}</p>
            <ul className="mt-2 space-y-2 text-sm">
              {app.duplicates!.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    {d.id_number ? `ID No. ${d.id_number}` : d.reference_no ?? t('Application', 'Application')}
                    {d.middle_name ? ` · ${d.middle_name}` : ''} · {t('applied', 'nag-apply')} {formatDate(d.created_at)}
                  </span>
                  <IdStatus status={d.status} />
                  {['pending', 'needs_changes'].includes(app.status) && (
                    <button
                      type="button"
                      className="btn-secondary min-h-8 px-3 text-xs"
                      disabled={busy}
                      onClick={() => { if (confirm(t('Cancel THIS application as a duplicate? The other one stays.', 'Kanselahin ang application na ITO bilang doble? Mananatili ang isa.'))) void act('cancel-duplicate', { keep: d.id }); }}
                    >
                      {t('Cancel this one as duplicate', 'Kanselahin ito bilang doble')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">{t('Check the middle name and photo first: two different people can share a name and birthdate.', 'Suriin muna ang middle name at litrato: puwedeng magkapareho ang pangalan at kapanganakan ng dalawang tao.')}</p>
          </div>
        )}
        {compare.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-bold">{t('Compare with the verified account', 'Ihambing sa verified na account')}</p>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1">&nbsp;</th><th>{t('Verified account', 'Verified account')}</th><th>{t('On the ID form', 'Sa ID form')}</th></tr></thead>
              <tbody>
                {compare.map(([label, a, b]) => {
                  const same = label === t('Date of birth', 'Kapanganakan') ? a === b : norm(a).includes(norm(b)) || norm(b).includes(norm(a));
                  return (
                    <tr key={label} className="border-t border-line">
                      <td className="py-1.5 pr-2 text-muted">{label}</td>
                      <td className="pr-2">{a}</td>
                      <td className={same ? '' : 'font-semibold text-danger'}>{b} {!same && <span title={t('Different', 'Magkaiba')}>⚠</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-muted">
              {t('Filled from', 'Pinunan mula sa')}: {app.filled_from === 'national_id' ? 'National ID' : app.filled_from === 'voters_id' ? "Voter's ID" : app.filled_from === 'other_id' ? t('Other ID', 'Ibang ID') : t('typed by the resident', 'tinype ng residente')}
              {' · '}{t('Updated', 'Na-update')} {formatDateTime(app.updated_at)}
            </p>
          </div>
        )}
        {app.status === 'needs_changes' && (
          <Alert tone="warn" title={t('Waiting for the resident', 'Hinihintay ang residente')}>
            {app.change_note} ({app.change_fields.map((k) => { const g = CHANGE_GROUPS.find((x) => x.key === k); return g ? t(g.en, g.fil) : k; }).join(', ')})
          </Alert>
        )}
        {app.status === 'rejected' && <Alert tone="danger" title={t('Declined', 'Hindi inaprubahan')}>{app.reject_reason}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}

        {app.status === 'pending' && mode === 'none' && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => act('approve')}>✓ {t('Approve and send to printing', 'Aprubahan at ipa-print')}</button>
            <button className="btn-secondary" disabled={busy} onClick={() => setMode('changes')}>✎ {t('Ask for changes', 'Ipaayos')}</button>
            <button className="btn-secondary text-danger" disabled={busy} onClick={() => setMode('decline')}>✕ {t('Decline', 'Tanggihan')}</button>
          </div>
        )}

        {mode === 'changes' && (
          <div className="rounded-xl border border-line bg-canvas p-4">
            <p className="mb-2 text-sm font-bold">{t('What should the resident fix? Only these will open for editing.', 'Ano ang aayusin ng residente? Ito lang ang mabubuksan para baguhin.')}</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {CHANGE_GROUPS.map((g) => (
                <label key={g.key} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={fields.includes(g.key)} onChange={(e) => setFields((f) => (e.target.checked ? [...f, g.key] : f.filter((x) => x !== g.key)))} />
                  {t(g.en, g.fil)}
                </label>
              ))}
            </div>
            <label htmlFor="chg-note" className="field-label mt-3">{t('Message to the resident', 'Mensahe sa residente')}</label>
            <textarea id="chg-note" className="field-input min-h-20" maxLength={300} value={note} placeholder={t('e.g. Your photo is blurry. Please retake it in front of a white wall.', 'hal. Malabo ang litrato. Pakikuha muli sa harap ng puting pader.')} onChange={(e) => setNote(e.target.value)} />
            <div className="mt-3 flex gap-2">
              <button className="btn-primary" disabled={busy || !fields.length || note.trim().length < 5} onClick={() => act('request-changes', { fields, note })}>{t('Send back for changes', 'Ibalik para ayusin')}</button>
              <button className="btn-secondary" onClick={() => setMode('none')}>{t('Back', 'Bumalik')}</button>
            </div>
          </div>
        )}

        {mode === 'decline' && (
          <div className="rounded-xl border border-danger/30 bg-danger-soft/40 p-4">
            <label htmlFor="dec-note" className="field-label">{t('Reason (the resident will see this)', 'Dahilan (makikita ng residente)')}</label>
            <textarea id="dec-note" className="field-input min-h-20" maxLength={300} value={note} placeholder={t('e.g. Not a resident of the barangay.', 'hal. Hindi residente ng barangay.')} onChange={(e) => setNote(e.target.value)} />
            <div className="mt-3 flex gap-2">
              <button className="btn-danger" disabled={busy || note.trim().length < 5} onClick={() => act('reject', { reason: note })}>{t('Decline application', 'Tanggihan')}</button>
              <button className="btn-secondary" onClick={() => setMode('none')}>{t('Back', 'Bumalik')}</button>
            </div>
          </div>
        )}

        {app.status === 'for_printing' && <button className="btn-primary" onClick={onPrint}>🖨 {t('Print this ID', 'I-print ang ID na ito')}</button>}
        {app.status === 'for_printing' && <button className="btn-secondary" onClick={onReady}>✓ {t('Already printed: mark as ready to claim', 'Na-print na: markahang handa nang kunin')}</button>}
        {app.status === 'printed' && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => { if (confirm(t('Released? Make sure the right thumbmark was taken and the resident signed for it.', 'Naibigay na? Siguraduhing nakunan ang kanang thumbmark at pumirma ang residente.'))) void act('release'); }}>
              ✓ {t('Mark as released', 'Markahang naibigay')}
            </button>
            <button className="btn-secondary" onClick={onPrint}>{t('Reprint', 'I-print muli')}</button>
          </div>
        )}
        {app.status === 'released' && <button className="btn-secondary" onClick={onPrint}>{t('Reprint (lost or damaged ID)', 'I-print muli (nawala o nasira)')}</button>}
        {!['rejected', 'cancelled'].includes(app.status) && <MessageResident type="resident_id" id={app.id} />}
      </div>
    </div>
  );
}

/** Front and back of each ID, side by side, at real size. Staff print, cut and laminate. */
function PrintSheet({ apps, settings, widthMm, onClose, onPrinted }: { apps: IdApplication[]; settings: CardSettings; widthMm: number; onClose: () => void; onPrinted: () => Promise<void> }) {
  const { t } = useLang();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A4 is 297 mm tall: 10 mm margins, and a 4 mm gap between rows of front-and-back pairs.
  const perPage = Math.max(1, Math.floor((297 - 20 + 4) / (widthMm * 1.25 + 4)));
  const pages = Math.ceil(apps.length / perPage);
  return (
    <>
      <div className="card space-y-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-bold">
            {t('Print preview', 'Silip bago i-print')} · {apps.length} ID{apps.length === 1 ? '' : 's'} · {pages} {pages === 1 ? t('page', 'pahina') : t('pages', 'pahina')}
          </h2>
          <button className="btn-primary" onClick={() => { window.print(); setAsked(true); }}>🖨 {t('Print now', 'I-print na')}</button>
          <button className="btn-secondary" onClick={onClose}>{t('Close', 'Isara')}</button>
        </div>
        <p className="text-sm text-muted">
          {t(
            `Use A4 paper, scale 100% (not "fit to page"). ${perPage} IDs fit on each page, front and back side by side. Cut along the border, have the resident put the right thumbmark on the back, then laminate.`,
            `Gumamit ng A4, scale 100% (hindi "fit to page"). ${perPage} ID bawat pahina, magkatabi ang harap at likod. Gupitin sa gilid, ipa-thumbmark sa likod ang residente, saka i-laminate.`,
          )}
        </p>
        {asked && (
          <Alert tone="ok" title={t('Did the IDs print correctly?', 'Maayos bang na-print ang mga ID?')}>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { await onPrinted(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }}>
                {t('Yes, mark as printed and notify residents', 'Oo, markahang na-print at abisuhan ang residente')}
              </button>
              <button className="btn-secondary" onClick={() => window.print()}>{t('Print again', 'I-print muli')}</button>
            </div>
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
      {/* Margin 0 leaves no room for the browser's date, title and address; the sheet keeps its own 10 mm margin. */}
      <style>{'@media print { @page { size: A4 portrait; margin: 0; } .id-print-sheet { padding: 10mm; } }'}</style>
      <div className="id-print-sheet flex flex-col gap-[4mm] print:block">
        {apps.map((a) => <PrintPair key={a.id} app={a} settings={settings} widthMm={widthMm} />)}
      </div>
    </>
  );
}

function PrintPair({ app, settings, widthMm }: { app: IdApplication; settings: CardSettings; widthMm: number }) {
  const loaded = useCardAssets({ photo: app.photo_url, signature: app.signature_url, pbSignature: app.pb_signature_url });
  const style = { width: `${widthMm}mm`, height: `${widthMm * 1.25}mm` };
  if (!loaded) return <p className="text-sm text-muted print:hidden">Loading {cardName(app)}…</p>;
  return (
    <div className="flex gap-[4mm] break-inside-avoid print:mb-[4mm]">
      <ResidentIdCard side="front" data={app} settings={settings} images={loaded.images} assets={loaded.assets} style={style} />
      <ResidentIdCard side="back" data={app} settings={settings} images={loaded.images} assets={loaded.assets} style={style} />
    </div>
  );
}

/** The Punong Barangay printed on new IDs, and an optional signature image. */
function PunongBarangayCard({ name, onChange }: { name: string | null; onChange: () => void }) {
  const { t } = useLang();
  const [sig, setSig] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState('');
  const load = () => api<{ url: string | null }>('/manage/resident-ids/pb-signature').then((r) => setSig(r.url)).catch(() => setSig(null));
  useEffect(() => { void load(); }, []);

  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.set('signature', file);
      await api('/manage/resident-ids/pb-signature', { method: 'POST', form: fd });
      await load();
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card flex flex-wrap items-center gap-4">
      <div className="min-w-0 flex-1">
        <p className="eyebrow mb-1">{t('Printed on new IDs', 'Nakalimbag sa bagong ID')}</p>
        {editing ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                await api('/manage/resident-ids/pb-name', { method: 'PUT', json: { name: newName } });
                setEditing(false);
                await load();
                onChange();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <input className="field-input max-w-sm" autoFocus required minLength={3} maxLength={120} value={newName} placeholder={t('Full name, e.g. Hon. Juan D. Santos', 'Buong pangalan, hal. Hon. Juan D. Santos')} onChange={(e) => setNewName(e.target.value)} aria-label={t('Punong Barangay name', 'Pangalan ng Punong Barangay')} />
            <button className="btn-primary" disabled={busy}>{t('Save', 'I-save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>{t('Cancel', 'Kanselahin')}</button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-lg font-bold">{name ? name.toUpperCase() : <span className="text-danger">{t('No Punong Barangay set yet', 'Wala pang Punong Barangay')}</span>}</p>
            <button className="btn-secondary min-h-9 px-3 text-xs" onClick={() => { setNewName(name ?? ''); setEditing(true); }}>{name ? t('Change', 'Palitan') : t('Add name', 'Idagdag')}</button>
          </div>
        )}
        <p className="text-xs text-muted">
          {t('Punong Barangay. Set it once; change it only when a new Punong Barangay takes office. IDs already approved keep the name they were approved with, and a new name clears the old signature.', 'Punong Barangay. Itakda nang isang beses; palitan lang kapag may bagong Punong Barangay. Ang mga naaprubahang ID ay mananatili sa pangalang inaprubahan, at mabubura ang lumang pirma kapag binago ang pangalan.')}
        </p>
        {error && <p className="mt-1 text-sm text-danger">{error}</p>}
      </div>
      <div className="flex items-center gap-3">
        <div className="grid h-16 w-40 place-items-center rounded-lg border border-dashed border-line bg-white">
          {sig ? <img src={sig} alt={t('Signature', 'Pirma')} className="max-h-14 max-w-36 object-contain" /> : <span className="px-2 text-center text-[0.68rem] text-muted">{sig === undefined ? '…' : t('No signature: signed by hand', 'Walang pirma: pipirmahan sa kamay')}</span>}
        </div>
        <div className="flex flex-col gap-1.5">
          <label className={`btn-secondary min-h-9 cursor-pointer px-3 text-xs ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            {sig ? t('Replace signature', 'Palitan ang pirma') : t('Upload signature', 'Mag-upload ng pirma')}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          {sig && (
            <button className="btn-secondary min-h-9 px-3 text-xs" disabled={busy} onClick={async () => { if (!confirm(t('Remove the signature?', 'Tanggalin ang pirma?'))) return; setBusy(true); try { await api('/manage/resident-ids/pb-signature', { method: 'DELETE' }); await load(); } finally { setBusy(false); } }}>
              {t('Remove', 'Tanggalin')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
