import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { downloadFile } from '../../components/services';

type Need = 'bedridden' | 'pwd' | 'pregnant' | 'infant' | 'young_child' | 'senior';
type Household = { purok_id: string | null; purok: string; household_no: string | null; address: string | null; phone: string | null; size: number; priority: number; members: { name: string; age: number; sex: string | null; needs: Need[] }[] };
type Data = { puroks: { id: string; name: string }[]; totals: { households: number; people: number }; by_need: { need: Need; count: number }[]; households: Household[] };

const NEEDS: Record<Need, { en: string; fil: string; icon: string; cls: string }> = {
  bedridden: { en: 'Bedridden / must be carried', fil: 'Nakaratay / kailangang buhatin', icon: '🛏️', cls: 'bg-danger-soft text-danger' },
  pwd: { en: 'PWD', fil: 'PWD', icon: '♿', cls: 'bg-[#fdf0e1] text-[#9a5a12]' },
  pregnant: { en: 'Pregnant', fil: 'Buntis', icon: '🤰', cls: 'bg-[#fbe8f0] text-[#9b2c5c]' },
  infant: { en: 'Infant', fil: 'Sanggol', icon: '👶', cls: 'bg-[#e8f0fb] text-[#2b5a9b]' },
  young_child: { en: 'Child under 5', fil: 'Batang wala pang 5', icon: '🧒', cls: 'bg-[#e8f0fb] text-[#2b5a9b]' },
  senior: { en: 'Senior', fil: 'Senior', icon: '👴', cls: 'bg-warn-soft text-warn' },
};

export function PreparednessPage() {
  const { t } = useLang();
  const [purok, setPurok] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    api<Data>(`/manage/preparedness${purok ? `?purok_id=${purok}` : ''}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [purok]);

  const groups = (data?.households ?? []).reduce<Record<string, Household[]>>((m, h) => ({ ...m, [h.purok]: [...(m[h.purok] ?? []), h] }), {});
  return (
    <div className="space-y-5">
      <style>{`@media print { header, nav, footer, .no-print { display: none !important; } main { max-width: none !important; padding: 0 !important; } body { background: white; } .card { box-shadow: none !important; break-inside: avoid; } }`}</style>
      <div className="no-print space-y-4">
        <PageHeader
          title={t('Disaster preparedness list', 'Listahan para sa sakuna')}
          subtitle={t('Homes with people who need help first in an evacuation, by purok. Highest need first.', 'Mga bahay na may taong unang kailangang tulungan sa paglikas, ayon sa purok. Pinakamataas na pangangailangan ang una.')}
          actions={<Link to="/admin/population" className="btn-secondary">{t('Update records in Population', 'I-update ang talaan sa Populasyon')}</Link>}
        />
        <Alert tone="warn" title={t('Private list', 'Pribadong listahan')}>{t('Only the emergency team sees this, and every view is recorded. Do not post it or share it in group chats. Printed copies go to the purok leader and tanod only.', 'Ang emergency team lang ang nakakakita nito, at naitatala ang bawat pagtingin. Huwag i-post o i-share sa group chat. Ang naka-print na kopya ay para lang sa lider ng purok at tanod.')}</Alert>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="pp-purok" className="field-label">{t('Purok', 'Purok')}</label>
            <select id="pp-purok" className="field-input" value={purok} onChange={(e) => setPurok(e.target.value)}>
              <option value="">{t('All puroks', 'Lahat ng purok')}</option>
              {data?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <button className="btn-primary" disabled={!data} onClick={() => window.print()}>{t('Print for the tanod', 'I-print para sa tanod')}</button>
          <button className="btn-secondary" onClick={() => downloadFile(`/manage/preparedness?format=csv${purok ? `&purok_id=${purok}` : ''}`, 'preparedness-list.csv').catch((e) => setError(errorMessage(e)))}>{t('Download (CSV)', 'I-download (CSV)')}</button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>

      {!data ? (!error && <Spinner />) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
            <div className="card sm:col-span-2"><p className="text-xs font-bold uppercase tracking-wide text-muted">{t('Homes', 'Bahay')}</p><p className="text-3xl font-bold">{data.totals.households}</p></div>
            {data.by_need.map((n) => (
              <div key={n.need} className="card"><p className="text-lg" aria-hidden>{NEEDS[n.need].icon}</p><p className="text-xl font-bold">{n.count}</p><p className="text-xs text-muted">{t(NEEDS[n.need].en, NEEDS[n.need].fil)}</p></div>
            ))}
          </div>
          {data.households.length === 0 ? (
            <p className="card text-muted">{t('Nobody marked yet. In Population, tick "PWD", "Pregnant" or "Bedridden"; seniors and young children are found from the birthdate.', 'Wala pang namarkahan. Sa Populasyon, lagyan ng tsek ang "PWD", "Buntis" o "Nakaratay"; ang senior at batang maliit ay nakikita sa petsa ng kapanganakan.')}</p>
          ) : (
            Object.entries(groups).map(([name, homes]) => (
              <section key={name} className="space-y-2">
                <h2 className="text-lg font-semibold">{name} <span className="text-sm font-normal text-muted">· {t(`${homes.length} homes`, `${homes.length} bahay`)}</span></h2>
                <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {homes.map((h, i) => (
                    <li key={i} className={`card space-y-2 ${h.members.some((m) => m.needs.includes('bedridden')) ? 'border-l-4 border-l-danger' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold">{h.address || t('No address recorded', 'Walang nakatalang tirahan')}</p>
                          <p className="text-xs text-muted">{h.household_no ? `${t('Household', 'Sambahayan')} ${h.household_no} · ` : ''}{t(`${h.size} in the home`, `${h.size} sa bahay`)}{h.phone ? ` · ${h.phone}` : ''}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-xs font-bold text-muted" title={t('Priority score', 'Puntos ng priyoridad')}>#{i + 1}</span>
                      </div>
                      <ul className="space-y-1.5">
                        {h.members.map((m) => (
                          <li key={m.name} className="text-sm">
                            <span className="font-semibold">{m.name}</span> <span className="text-muted">({m.age})</span>
                            <span className="mt-0.5 flex flex-wrap gap-1">{m.needs.map((n) => <span key={n} className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${NEEDS[n].cls}`}>{NEEDS[n].icon} {t(NEEDS[n].en, NEEDS[n].fil)}</span>)}</span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
