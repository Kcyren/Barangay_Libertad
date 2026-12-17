import { useState } from 'react';
import { api, errorMessage } from '../lib/api';

/** Sends a post, comment or chat message to the moderators. */
export function ReportButton({ type, id, className = '' }: { type: 'post' | 'comment' | 'message'; id: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'sent'>('idle');
  async function report() {
    const reason = window.prompt('Why are you reporting this? The moderators will see your reason and your name.');
    if (!reason || reason.trim().length < 3) return;
    try {
      await api('/reports', { method: 'POST', json: { target_type: type, target_id: id, reason: reason.trim() } });
      setState('sent');
    } catch (err) {
      window.alert(errorMessage(err));
    }
  }
  if (state === 'sent') return <span className={`text-sm text-muted ${className}`}>Reported</span>;
  return (
    <button type="button" onClick={report} className={`min-h-11 px-2 text-sm text-muted underline hover:text-danger ${className}`}>
      Report
    </button>
  );
}
