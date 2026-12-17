import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { fitPhoto } from '../lib/image';
import { useFeature } from '../lib/useFeature';
import { Alert } from './ui';

/** Shown when the barangay asks for new proof of address. */
export function ReverifyPrompt() {
  const on = useFeature();
  const { me } = useAuth();
  const [state, setState] = useState<{ due: boolean; submitted: boolean } | null>(null);
  const [msg, setMsg] = useState('');
  const enabled = on('reverification') && me?.profile?.status === 'verified';
  useEffect(() => {
    if (enabled) api<{ due: boolean; submitted: boolean }>('/me/reverify').then(setState).catch(() => undefined);
  }, [enabled]);
  if (!enabled || !state || (!state.due && !state.submitted)) return null;
  async function upload(file: File | undefined) {
    if (!file) return;
    setMsg('Uploading…');
    try {
      const f = new FormData();
      f.set('proof', await fitPhoto(file), 'proof.jpg');
      await api('/me/reverify', { method: 'POST', form: f });
      setState({ due: true, submitted: true });
      setMsg('');
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <Alert tone="warn" title={state.submitted ? 'Proof of address sent' : 'Please confirm your address'}>
      {state.submitted ? (
        <p>The Barangay Admin will check it. The photo is deleted after checking.</p>
      ) : (
        <>
          <p>Upload a recent bill, lease or certification showing your address so your account stays verified.</p>
          <label className="btn-secondary mt-2 cursor-pointer">Upload photo<input type="file" accept="image/*" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
        </>
      )}
      {msg && <p className="mt-1">{msg}</p>}
    </Alert>
  );
}

/** Marks a post as read (counted once) and shows the count to admins. */
export function PostReads({ postId, canManage }: { postId: string; canManage: boolean }) {
  const on = useFeature();
  const { me } = useAuth();
  const [counts, setCounts] = useState<{ reads: number; verified_residents: number } | null>(null);
  useEffect(() => {
    if (!on('read_counts') || !me?.profile) return;
    void api(`/posts/${postId}/read`, { method: 'POST' }).catch(() => undefined);
    if (canManage) api<typeof counts>(`/manage/posts/${postId}/reads`).then(setCounts).catch(() => undefined);
  }, [postId, canManage, on, me?.profile]);
  if (!counts) return null;
  return <p className="text-sm text-muted">Seen by {counts.reads} of {counts.verified_residents} verified residents (admins only).</p>;
}
