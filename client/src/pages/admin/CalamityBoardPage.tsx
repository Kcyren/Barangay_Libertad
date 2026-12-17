import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, timeAgo } from '../../lib/age';
import { useInterval } from '../../lib/useInterval';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Row = {
  user_id: string;
  name: string;
  purok: string;
  address: string;
  phone: string | null;
  status: 'safe' | 'need_help' | 'no_answer';
  note: string | null;
  location: string | null;
  evacuation_center: string | null;
  assisted: boolean;
  updated_at: string | null;
};
type Board = {
  event: { id: string; title: string; type: string; started_at: string; ended_at: string | null };
  counts: Record<Row['status'], number>;
  rows: Row[];
  can_end: boolean;
};

const LABEL: Record<Row['status'], string> = { need_help: '🆘 Need help', no_answer: '❔ No answer', safe: '✅ Safe' };
const STYLE: Record<Row['status'], string> = { need_help: 'bg-danger-soft text-danger', no_answer: 'bg-warn-soft text-warn', safe: 'bg-ok-soft text-ok' };

/** Live list for officials and Tanod: need help first, then no answer for follow-up. */
export function CalamityBoardPage() {
  const { id } = useParams();
  const [board, setBoard] = useState<Board | null>(null);
  const [filter, setFilter] = useState<Row['status'] | 'all'>('all');
  const [purok, setPurok] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api<Board>(`/calamity/${id}/board`).then(setBoard).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  useInterval(load, 30_000, !board?.event.ended_at);

  const puroks = useMemo(() => [...new Set(board?.rows.map((r) => r.purok) ?? [])].sort(), [board]);
  const shown = (board?.rows ?? []).filter(
    (r) => (filter === 'all' || r.status === filter) && (!purok || r.purok === purok) && (!q || r.name.toLowerCase().includes(q.toLowerCase())),
  );

  async function walkIn(r: Row, status: 'safe' | 'need_help') {
    const center = window.prompt(`Check in ${r.name} as ${status === 'safe' ? 'SAFE' : 'NEEDS HELP'}.\nEvacuation center or location (optional):`, r.evacuation_center ?? '');
    if (center === null) return;
    try {
      await api(`/calamity/${id}/checkin/${r.user_id}`, { method: 'POST', json: { status, evacuation_center: center } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function end() {
    if (!window.confirm('End the calamity check-in for everyone?')) return;
    await api(`/calamity/${id}/end`, { method: 'POST' }).catch((e) => setError(errorMessage(e)));
    window.dispatchEvent(new Event('brgy:alerts-refresh'));
    load();
  }

  if (error && !board) return <Alert tone="danger">{error}</Alert>;
  if (!board) return <Spinner />;

  return (
    <div className="space-y-4">
      <PageHeader
        title={board.event.title}
        subtitle={`Started ${formatDateTime(board.event.started_at)}${board.event.ended_at ? ` · Ended ${formatDateTime(board.event.ended_at)}` : ' · Updates every 30 seconds'}`}
        actions={board.can_end && <button className="btn-secondary" onClick={end}>End check-in</button>}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        {(['need_help', 'no_answer', 'safe'] as const).map((s) => (
          <button key={s} aria-pressed={filter === s} onClick={() => setFilter(filter === s ? 'all' : s)} className={`card text-left ${filter === s ? 'ring-2 ring-brand' : ''}`}>
            <p className="text-sm font-semibold">{LABEL[s]}</p>
            <p className="text-3xl font-bold">{board.counts[s]}</p>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <select aria-label="Purok" className="field-input w-auto" value={purok} onChange={(e) => setPurok(e.target.value)}>
          <option value="">All puroks</option>
          {puroks.map((p) => <option key={p}>{p}</option>)}
        </select>
        <input aria-label="Search name" placeholder="Search name" className="field-input max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="bg-canvas">
            <tr>
              <th scope="col" className="px-3 py-2">Status</th>
              <th scope="col" className="px-3 py-2">Name</th>
              <th scope="col" className="px-3 py-2">Purok and address</th>
              <th scope="col" className="px-3 py-2">Details</th>
              {!board.event.ended_at && <th scope="col" className="px-3 py-2">Walk-in</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.slice(0, 500).map((r) => (
              <tr key={r.user_id} className="align-top">
                <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STYLE[r.status]}`}>{LABEL[r.status]}</span></td>
                <td className="px-3 py-2 font-medium">
                  {r.name}
                  {r.phone && <a className="block text-brand underline" href={`tel:${r.phone.replace(/[^0-9+]/g, '')}`}>{r.phone}</a>}
                </td>
                <td className="px-3 py-2">{r.purok}<span className="block text-muted">{r.address}</span></td>
                <td className="px-3 py-2">
                  {r.note && <p>{r.note}</p>}
                  {r.location && <p className="text-muted">At: {r.location}</p>}
                  {r.evacuation_center && <p className="text-muted">Center: {r.evacuation_center}</p>}
                  {r.updated_at && <p className="text-xs text-muted">{timeAgo(r.updated_at)}{r.assisted ? ' · checked in by staff' : ''}</p>}
                </td>
                {!board.event.ended_at && (
                  <td className="px-3 py-2">
                    <div className="flex flex-col gap-1">
                      <button className="min-h-9 text-left text-ok underline" onClick={() => walkIn(r, 'safe')}>Mark safe</button>
                      <button className="min-h-9 text-left text-danger underline" onClick={() => walkIn(r, 'need_help')}>Needs help</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length > 500 && <p className="p-3 text-sm text-muted">Showing 500 of {shown.length}. Filter by purok to see more.</p>}
        {shown.length === 0 && <p className="p-4 text-muted">No one matches.</p>}
      </div>
    </div>
  );
}
