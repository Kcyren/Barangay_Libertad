import { useEffect, useRef, useState } from 'react';
import { useLang } from '../lib/i18n';

/** Sign with a finger, stylus or mouse. Gives back a transparent PNG (or null when cleared). */
export function SignaturePad({ onChange, disabled }: { onChange: (png: Blob | null, url: string | null) => void; disabled?: boolean }) {
  const { t } = useLang();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current!;
    c.width = 900;
    c.height = 300;
    const ctx = c.getContext('2d')!;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#111';
  }, []);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 900, y: ((e.clientY - r.top) / r.height) * 300 };
  };

  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    const c = canvas.current!;
    c.toBlob((b) => onChange(b, b ? URL.createObjectURL(b) : null), 'image/png');
  };

  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null, null);
  };

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border border-dashed border-[#b9c5cd] bg-white">
        <canvas
          ref={canvas}
          aria-label={t('Signature pad: sign here', 'Lagdaan dito')}
          className={`block aspect-[3/1] w-full touch-none ${disabled ? 'pointer-events-none opacity-50' : 'cursor-crosshair'}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            last.current = point(e);
            setEmpty(false);
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const p = point(e);
            const ctx = canvas.current!.getContext('2d')!;
            ctx.beginPath();
            ctx.moveTo(last.current.x, last.current.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            last.current = p;
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
          onPointerLeave={finish}
        />
        {empty && <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted">{t('Sign here with your finger', 'Pumirma dito gamit ang daliri')}</p>}
        <div className="pointer-events-none absolute inset-x-8 bottom-[22%] border-b border-[#d5dde2]" />
      </div>
      <button type="button" className="btn-secondary mt-2 min-h-9 px-3 text-xs" onClick={clear} disabled={disabled || empty}>
        {t('Clear signature', 'Burahin ang pirma')}
      </button>
    </div>
  );
}
