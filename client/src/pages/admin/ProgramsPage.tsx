import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { Alert, PageHeader, Spinner } from '../../components/ui';

interface Program {
  id: string;
  name: string;
  agency: string | null;
  description: string | null;
  active_beneficiaries: number;
}

interface Beneficiary {
  id: string;
  full_name: string | null;
  purok: string | null;
  beneficiary_no: string | null;
  status: 'active' | 'inactive';
}

export function ProgramsPage() {
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [selected, setSelected] = useState('');
  const [list, setList] = useState<Beneficiary[] | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<Program[]>('/admin/programs')
      .then((p) => {
        setPrograms(p);
        setSelected(p[0]?.id ?? '');
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setList(null);
    api<Beneficiary[]>(`/admin/programs/${selected}/beneficiaries`).then(setList).catch((e) => setError(errorMessage(e)));
  }, [selected]);

  const shown = list?.filter((b) => {
    const f = filter.trim().toLowerCase();
    return !f || b.full_name?.toLowerCase().includes(f) || b.beneficiary_no?.includes(f) || b.purok?.toLowerCase().includes(f);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="4Ps and assistance programs"
        subtitle="Beneficiary lists are private. Tag residents from their account page under Accounts."
      />
      <Alert tone="info" title="Keep payout lists off public pages">
        Post payout schedules with the audience set to "Program beneficiaries" so only tagged beneficiaries see them (the 4Ps
        group chat comes in Phase 3). Each beneficiary sees their own number under Settings, so there's no need to post a list of names.
      </Alert>
      {error && <Alert tone="danger">{error}</Alert>}
      {!programs ? (
        <Spinner />
      ) : (
        <div className="flex flex-wrap gap-2">
          {programs.map((p) => (
            <button key={p.id} className={p.id === selected ? 'btn-primary' : 'btn-secondary'} onClick={() => setSelected(p.id)}>
              {p.name} ({p.active_beneficiaries})
            </button>
          ))}
        </div>
      )}
      {selected && (
        <>
          <input aria-label="Filter by name, number or purok" placeholder="Filter by name, number or purok" className="field-input max-w-sm" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {!shown ? (
            <Spinner />
          ) : shown.length === 0 ? (
            <p className="text-muted">No beneficiaries tagged yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="bg-canvas">
                  <tr>
                    <th scope="col" className="px-4 py-2">No.</th>
                    <th scope="col" className="px-4 py-2">Name</th>
                    <th scope="col" className="px-4 py-2">Purok</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2 font-mono">{b.beneficiary_no ?? '—'}</td>
                      <td className="px-4 py-2">{b.full_name}</td>
                      <td className="px-4 py-2">{b.purok ?? '—'}</td>
                      <td className="px-4 py-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${b.status === 'active' ? 'bg-ok-soft text-ok' : 'bg-canvas text-muted'}`}>
                          {b.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
