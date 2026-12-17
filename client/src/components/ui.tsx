import type { ReactNode } from 'react';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-10 text-muted">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-brand" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

type Tone = 'info' | 'warn' | 'danger' | 'ok';
const toneClass: Record<Tone, string> = {
  info: 'border-line bg-brand-soft text-ink',
  warn: 'border-warn/40 bg-warn-soft text-warn',
  danger: 'border-danger/40 bg-danger-soft text-danger',
  ok: 'border-ok/40 bg-ok-soft text-ok',
};

export function Alert({ tone = 'info', title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-[10px] border px-4 py-3 ${toneClass[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? 'mt-1 text-sm' : ''}>{children}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="eyebrow mb-2">Barangay Libertad · Community portal</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-[1.65rem]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Avatar({ src, alt, size = 64 }: { src: string | null; alt: string; size?: number }) {
  return (
    <img
      src={src ?? '/default-avatar.svg'}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      className="shrink-0 rounded-full border border-line bg-canvas object-cover"
      style={{ width: size, height: size }}
    />
  );
}

const statusStyle: Record<string, string> = {
  pending: 'bg-warn-soft text-warn',
  verified: 'bg-ok-soft text-ok',
  rejected: 'bg-danger-soft text-danger',
  suspended: 'bg-danger-soft text-danger',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${statusStyle[status] ?? 'bg-canvas'}`}>
      {status}
    </span>
  );
}
