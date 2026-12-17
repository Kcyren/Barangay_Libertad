import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Entry = {
  id: string;
  action: string;
  actor_name: string | null;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
};

const PREFIXES = ['', 'verification', 'role', 'membership', 'post', 'comment', 'message', 'chat', 'report', 'alert', 'calamity', 'beneficiary', 'account', 'settings', 'official'];

export function AuditPage() {
  const [action, setAction] = useState('');
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const fetchPage = useCallback(
    (before?: string) => {
      const q = new URLSearchParams();
      if (action) q.set('action', action);
      if (before) q.set('before', before);
      return api<{ entries: Entry[]; next_before: string | null }>(`/admin/audit?${q}`);
    },
    [action],
  );

  useEffect(() => {
    setEntries(null);
    fetchPage()
      .then((d) => {
        setEntries(d.entries);
        setNext(d.next_before);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [fetchPage]);

  return (
    <div className="space-y-4">
      <PageHeader title="Audit log" subtitle="Who did what and when. Written by the system; it cannot be edited." />
      <select aria-label="Filter by action" className="field-input w-auto" value={action} onChange={(e) => setAction(e.target.value)}>
        {PREFIXES.map((p) => <option key={p} value={p}>{p ? p.replace(/^\w/, (c) => c.toUpperCase()) : 'All actions'}</option>)}
      </select>
      {error && <Alert tone="danger">{error}</Alert>}
      {!entries && !error && <Spinner />}
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {entries?.map((e) => (
          <li key={e.id} className="px-4 py-2">
            <button className="flex w-full flex-wrap items-center gap-x-3 text-left" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
              <span className="font-mono text-sm font-semibold">{e.action}</span>
              <span className="text-sm">{e.actor_name ?? 'Unknown'}</span>
              <span className="ml-auto text-sm text-muted">{formatDateTime(e.created_at)}</span>
            </button>
            {open === e.id && (
              <pre className="mt-2 overflow-x-auto rounded bg-canvas p-2 text-xs">
                {JSON.stringify({ target: `${e.target_type}:${e.target_id}`, ip: e.ip_address, ...e.details }, null, 2)}
              </pre>
            )}
          </li>
        ))}
      </ul>
      {next && (
        <button
          className="btn-secondary"
          onClick={() =>
            fetchPage(next).then((d) => {
              setEntries((list) => [...(list ?? []), ...d.entries]);
              setNext(d.next_before);
            })
          }
        >
          Load more
        </button>
      )}
    </div>
  );
}
