import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import QRCode from 'qrcode';
import { formatDateTime } from '../lib/age';
import { supabase } from '../lib/supabase';
import { useLang } from '../lib/i18n';

const STATUS: Record<string, { label: string; cls: string }> = {
  submitted: { label: 'Submitted', cls: 'bg-brand-soft text-brand' },
  under_review: { label: 'Under review', cls: 'bg-brand-soft text-brand' },
  received: { label: 'Received', cls: 'bg-brand-soft text-brand' },
  registered: { label: 'Registered', cls: 'bg-brand-soft text-brand' },
  assigned: { label: 'Assigned', cls: 'bg-brand-soft text-brand' },
  in_progress: { label: 'In progress', cls: 'bg-warn-soft text-warn' },
  returned: { label: 'Needs fixing', cls: 'bg-warn-soft text-warn' },
  waitlisted: { label: 'Waitlisted', cls: 'bg-warn-soft text-warn' },
  open: { label: 'Open', cls: 'bg-warn-soft text-warn' },
  approved: { label: 'Approved', cls: 'bg-ok-soft text-ok' },
  ready: { label: 'Ready for pickup', cls: 'bg-ok-soft text-ok' },
  answered: { label: 'Answered', cls: 'bg-ok-soft text-ok' },
  released: { label: 'Released', cls: 'bg-ok-soft text-ok' },
  claimed: { label: 'Claimed', cls: 'bg-ok-soft text-ok' },
  resolved: { label: 'Resolved', cls: 'bg-ok-soft text-ok' },
  closed: { label: 'Closed', cls: 'bg-canvas text-muted' },
  completed: { label: 'Completed', cls: 'bg-canvas text-muted' },
  draft: { label: 'Draft', cls: 'bg-canvas text-muted' },
  cancelled: { label: 'Cancelled', cls: 'bg-canvas text-muted' },
  expired: { label: 'Expired', cls: 'bg-canvas text-muted' },
  denied: { label: 'Denied', cls: 'bg-danger-soft text-danger' },
  rejected: { label: 'Turned down', cls: 'bg-danger-soft text-danger' },
  void: { label: 'Void', cls: 'bg-danger-soft text-danger' },
};

export function statusLabel(status: string) {
  return STATUS[status]?.label ?? status.replace(/_/g, ' ');
}

const STATUS_FIL: Record<string, string> = {submitted: 'Naipadala', under_review: 'Sinusuri', received: 'Natanggap', registered: 'Nakarehistro', assigned: 'Naitalaga', in_progress: 'Ginagawa', returned: 'Kailangang ayusin', waitlisted: 'Nasa waitlist', open: 'Bukas', approved: 'Aprubado', ready: 'Puwede nang kunin', answered: 'Nasagot', released: 'Naibigay na', claimed: 'Nakuha na', resolved: 'Naresolba', closed: 'Sarado', completed: 'Tapos na', draft: 'Draft', cancelled: 'Kinansela', expired: 'Expired', denied: 'Tinanggihan', rejected: 'Hindi tinanggap', void: 'Walang bisa'};

export function ServiceStatus({ status }: { status: string }) {
  const { lang } = useLang();
  const s = STATUS[status] ?? { label: status.replace(/_/g, ' '), cls: 'bg-canvas' };
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${s.cls}`}>{lang === 'fil' && STATUS_FIL[status] ? STATUS_FIL[status] : s.label}</span>;
}

export type TimelineItem = {
  id: string;
  actor_id: string | null;
  created_at: string;
  message: string | null;
  is_internal?: boolean;
  to_status?: string | null;
  new_status?: string | null;
};

export function Timeline({ items, names }: { items: TimelineItem[]; names?: Record<string, string> }) {
  if (!items.length) return <p className="text-muted">No updates yet.</p>;
  return (
    <ol className="space-y-3 border-l-2 border-line pl-4">
      {items.map((e) => {
        const status = e.to_status ?? e.new_status ?? null;
        return (
          <li key={e.id} className={e.is_internal ? 'rounded-lg bg-warn-soft p-2' : ''}>
            <p className="text-sm text-muted">
              {formatDateTime(e.created_at)}
              {names && e.actor_id && names[e.actor_id] ? ` · ${names[e.actor_id]}` : ''}
              {e.is_internal ? ' · Internal note (residents do not see this)' : ''}
            </p>
            {status && <p className="font-semibold">{statusLabel(status)}</p>}
            {e.message && <p className="whitespace-pre-wrap">{e.message}</p>}
          </li>
        );
      })}
    </ol>
  );
}

export function QrImage({ value, size = 180, label }: { value: string; size?: number; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: size, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [value, size]);
  if (!src) return <div style={{ width: size, height: size }} className="rounded bg-canvas" aria-hidden />;
  return <img src={src} width={size} height={size} alt={label} className="rounded border border-line bg-white p-1" />;
}

/** Staff filing for a walk-in resident: ?for=<id>&name=<name> */
export function useAssisted() {
  const [params] = useSearchParams();
  const forId = params.get('for');
  const forName = params.get('name');
  return forId ? { id: forId, name: forName ?? 'resident' } : null;
}

export function AssistedBanner({ name }: { name: string }) {
  return (
    <div role="status" className="mb-4 rounded-lg border border-warn/40 bg-warn-soft px-4 py-3 text-warn">
      <p className="font-semibold">Assisted desk: filing for {name}</p>
      <p className="text-sm">The record belongs to the resident. Your name is saved as the staff who helped. <Link to="/admin/desk" className="underline">Back to the desk</Link></p>
    </div>
  );
}

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function peso(n: number | null | undefined) {
  return `₱${Number(n ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Download a file from an authenticated API route (CSV exports). */
export async function downloadFile(path: string, filename: string) {
  const { data } = await supabase.auth.getSession();
  const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
  const res = await fetch(`${base}/api${path}`, { headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {} });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? 'Download failed.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
