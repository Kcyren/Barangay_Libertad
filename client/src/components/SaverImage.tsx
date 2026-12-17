import { useState } from 'react';

/** With data-saver on, images wait for a tap so text loads fast on mobile data. */
export function SaverImage({ src, alt, className, href }: { src: string; alt: string; className?: string; href?: string }) {
  const saver = typeof document !== 'undefined' && document.documentElement.dataset.dataSaver === 'on';
  const [show, setShow] = useState(!saver);
  if (!show) {
    return (
      <button type="button" className="flex min-h-24 w-full items-center justify-center rounded-lg border border-dashed border-line bg-canvas px-3 text-sm text-muted" onClick={() => setShow(true)}>
        Photo hidden to save data · tap to load
      </button>
    );
  }
  const img = <img src={src} alt={alt} loading="lazy" className={className} />;
  return href ? <a href={href} target="_blank" rel="noreferrer">{img}</a> : img;
}
