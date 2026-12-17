import { forwardRef, useEffect, useId, useState } from 'react';

/**
 * The Barangay Resident ID, drawn from the barangay's own template
 * (public/id/seal.png for the front, public/id/back.png for the back).
 * Everything is filled in from the application, so staff never retype it.
 * Units: 800 x 1000 (the template is 1600 x 2000 px).
 */
export type CardData = {
  id_number?: string | null;
  last_name: string;
  first_name: string;
  middle_name?: string | null;
  suffix?: string | null;
  birthdate?: string | null;
  address?: string | null;
  purok_name?: string | null;
  tel_no?: string | null;
  tin?: string | null;
  weight?: string | null;
  height?: string | null;
  blood_type?: string | null;
  emergency_name?: string | null;
  emergency_address?: string | null;
  emergency_tel?: string | null;
  emergency_relationship?: string | null;
  punong_barangay_name?: string | null;
};

export type CardSettings = { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name?: string | null };

export type CardImages = { photo?: string | null; signature?: string | null; pbSignature?: string | null };

const SERIF = "'Liberation Serif', 'Times New Roman', Times, serif";
const SANS = "'Liberation Sans', Arial, Helvetica, sans-serif";

/** Font size that fits `text` into `width` (rough average glyph width). */
function fit(text: string, width: number, base: number, min = 11, glyph = 0.56): number {
  if (!text) return base;
  return Math.max(min, Math.min(base, width / (text.length * glyph)));
}

export function cardName(d: Pick<CardData, 'first_name' | 'middle_name' | 'last_name' | 'suffix'>): string {
  const mi = d.middle_name?.trim() ? `${d.middle_name.trim()[0]}.` : '';
  return [d.first_name, mi, d.last_name, d.suffix].filter((x) => x && String(x).trim()).join(' ').toUpperCase();
}

function longDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

function fullAddress(d: CardData): string {
  const a = d.address?.trim() ?? '';
  if (d.purok_name && !a.toLowerCase().includes(d.purok_name.toLowerCase())) return a ? `${d.purok_name}, ${a}` : d.purok_name;
  return a;
}

function barangayTitle(name: string) {
  return /^barangay\b/i.test(name) ? name : `Barangay ${name}`;
}

type Props = {
  side: 'front' | 'back';
  data: CardData;
  settings: CardSettings;
  images?: CardImages;
  /** Data URLs of the template images, for PNG export. Defaults to the public files. */
  assets?: { seal: string; back: string };
  sample?: boolean;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
};

export const ResidentIdCard = forwardRef<SVGSVGElement, Props>(function ResidentIdCard(
  { side, data, settings, images = {}, assets, sample, className, style, title },
  ref,
) {
  const seal = assets?.seal ?? '/id/seal.png';
  const back = assets?.back ?? '/id/back.png';
  const brgy = barangayTitle(settings.barangay_name || 'Barangay');
  const clip = `idclip${useId().replace(/[^a-z0-9]/gi, '')}`;

  const watermark = sample && (
    <g pointerEvents="none">
      <text x="400" y="560" transform="rotate(-30 400 500)" textAnchor="middle" fontFamily={SANS} fontWeight="bold" fontSize="150" fill="#C8102E" opacity="0.16">SAMPLE</text>
    </g>
  );

  if (side === 'front') {
    const name = cardName(data);
    const idNo = data.id_number ?? '';
    return (
      <svg ref={ref} xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink" viewBox="0 0 800 1000" width="800" height="1000" className={className} style={style} role="img" aria-label={title ?? `Resident ID front: ${name}`}>
        <defs>
          <clipPath id={clip}><rect x="42" y="337" width="266" height="286" /></clipPath>
        </defs>
        <rect width="800" height="1000" rx="28" fill="#FAFAF7" />
        <rect x="6" y="6" width="788" height="988" rx="24" fill="none" stroke="#9CA3AF" strokeWidth="2" />
        <path d="M6 30 a24 24 0 0 1 24 -24 h740 a24 24 0 0 1 24 24 v220 h-788 z" fill="#C9CBD3" />
        <image x="22" y="22" width="215" height="215" href={seal} />
        <g fontFamily={SERIF} fontWeight="bold" fill="#111" textAnchor="middle" fontSize="27">
          <text x="520" y="70">Republic of the Philippines</text>
          <text x="520" y="104" fontSize={fit(`Municipality of ${settings.municipality ?? ''}`, 520, 27)}>{settings.municipality ? `Municipality of ${settings.municipality}` : ''}</text>
          <text x="520" y="138" fontSize={fit(`Province of ${settings.province ?? ''}`, 520, 27)}>{settings.province ? `Province of ${settings.province}` : ''}</text>
          <text x="520" y="172">{brgy}</text>
        </g>
        <text x="252" y="226" fontFamily={SERIF} fontWeight="bold" fontSize="33" fill="#C8102E">RESIDENCE IDENTIFICATION</text>

        <image x="235" y="620" width="330" height="330" href={seal} opacity="0.13" />

        <rect x="40" y="335" width="270" height="290" fill="#fff" stroke="#111" strokeWidth="4" />
        {images.photo ? (
          <image x="42" y="337" width="266" height="286" href={images.photo} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
        ) : (
          <text x="175" y="488" fontFamily={SANS} fontSize="20" fill="#9CA3AF" textAnchor="middle">PHOTO</text>
        )}

        <text x="40" y="680" fontFamily={SANS} fontWeight="bold" fontSize="22" fill="#111">I.D. No.</text>
        <line x1="132" y1="684" x2="330" y2="684" stroke="#111" strokeWidth="2" />
        <text x="138" y="678" fontFamily={SANS} fontWeight="bold" fontSize={fit(idNo, 188, 24)} fill="#0b2a4a">{idNo}</text>

        {images.signature ? (
          <image x="430" y="404" width="260" height="84" href={images.signature} preserveAspectRatio="xMidYMax meet" />
        ) : (
          <text x="560" y="478" fontFamily={SANS} fontSize="16" fill="#9CA3AF" textAnchor="middle">Signature</text>
        )}
        <line x1="430" y1="490" x2="690" y2="490" stroke="#D1D5DB" strokeWidth="1.5" strokeDasharray="6 6" />

        <text x="557" y="519" fontFamily={SANS} fontWeight="bold" fontSize={fit(name, 395, 30, 13)} fill="#111" textAnchor="middle">{name}</text>
        <line x1="355" y1="530" x2="760" y2="530" stroke="#111" strokeWidth="2.5" />
        <text x="557" y="568" fontFamily={SANS} fontWeight="bold" fontSize="28" fill="#111" textAnchor="middle">NAME</text>

        <g fontFamily={SERIF} fontStyle="italic" fontWeight="bold" fontSize="28" fill="#111" textAnchor="middle">
          <text x="400" y="810">The cardholder is a bonafide</text>
          <text x="400" y="848" fontSize={fit(`resident of ${brgy.toUpperCase()}`, 700, 28)}>resident of {brgy.toUpperCase()}</text>
        </g>
        {watermark}
      </svg>
    );
  }

  const v = (x: number, y: number, text: string | null | undefined, width: number, base = 22) =>
    text ? <text x={x} y={y} fontFamily={SANS} fontSize={fit(text, width, base, 11)} fill="#0b2a4a">{text}</text> : null;
  /** Long text goes on two lines instead of becoming tiny. */
  const v2 = (x: number, y: number, text: string | null | undefined, width: number) => {
    if (!text) return null;
    if (fit(text, width, 22) >= 15) return v(x, y, text, width);
    const words = text.split(' ');
    let best = 1;
    for (let i = 1; i < words.length; i++) {
      if (Math.abs(words.slice(0, i).join(' ').length - text.length / 2) < Math.abs(words.slice(0, best).join(' ').length - text.length / 2)) best = i;
    }
    const a = words.slice(0, best).join(' ');
    const b = words.slice(best).join(' ');
    const size = Math.min(fit(a, width, 17, 10), fit(b, width, 17, 10));
    return (
      <text x={x} fontFamily={SANS} fontSize={size} fill="#0b2a4a">
        <tspan x={x} y={y - size + 1}>{a}</tspan>
        <tspan x={x} y={y + 1}>{b}</tspan>
      </text>
    );
  };
  const pb = data.punong_barangay_name ?? settings.punong_barangay_name ?? '';
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink" viewBox="0 0 800 1000" width="800" height="1000" className={className} style={style} role="img" aria-label={title ?? 'Resident ID back'}>
      <image x="0" y="0" width="800" height="1000" href={back} />
      {v(100, 81, data.tin, 405)}
      {v(257, 146, longDate(data.birthdate), 248)}
      {v2(178, 213, fullAddress(data), 328)}
      {v(158, 276, data.tel_no, 348)}
      {v(158, 341, data.weight, 348)}
      {v(158, 406, data.height, 348)}
      {v(218, 471, data.blood_type, 288)}
      {v(158, 626, data.emergency_name, 578)}
      {v2(183, 688, data.emergency_address, 553)}
      {v(183, 746, data.emergency_tel, 553)}
      {v(233, 806, data.emergency_relationship, 503)}
      {images.pbSignature && <image x="285" y="838" width="230" height="74" href={images.pbSignature} preserveAspectRatio="xMidYMax meet" />}
      {pb && <text x="400" y="907" fontFamily={SANS} fontWeight="bold" fontSize={fit(pb.toUpperCase(), 336, 24, 13)} fill="#111" textAnchor="middle">{pb.toUpperCase()}</text>}
      {watermark}
    </svg>
  );
});

// ------------------------------------------------------------------ images

const cache = new Map<string, Promise<string>>();

/** Turns a URL into a data URL (needed so a card can be saved as a picture). */
export function toDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error('image');
        return r.blob();
      })
      .then(
        (b) =>
          new Promise<string>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result));
            fr.onerror = reject;
            fr.readAsDataURL(b);
          }),
      );
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/** Template images plus the card's own images as data URLs (null while loading). */
export function useCardAssets(images: CardImages) {
  const [state, setState] = useState<{ assets: { seal: string; back: string }; images: CardImages } | null>(null);
  const key = `${images.photo ?? ''}|${images.signature ?? ''}|${images.pbSignature ?? ''}`;
  useEffect(() => {
    let alive = true;
    const opt = (u?: string | null) => (u ? toDataUrl(u).catch(() => null) : Promise.resolve(null));
    Promise.all([toDataUrl('/id/seal.png'), toDataUrl('/id/back.png'), opt(images.photo), opt(images.signature), opt(images.pbSignature)])
      .then(([seal, back, photo, signature, pbSignature]) => {
        if (alive) setState({ assets: { seal, back }, images: { photo, signature, pbSignature } });
      })
      .catch(() => alive && setState(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Saves an SVG card as a 1600 x 2000 PNG. */
export async function downloadCardPng(svg: SVGSVGElement, fileName: string) {
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not draw the card.'));
      img.src = url;
    });
    const c = document.createElement('canvas');
    c.width = 1600;
    c.height = 2000;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1600, 2000);
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not save the card.'))), 'image/png'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A sample filled card, so residents see what they will get. */
export const SAMPLE_CARD: CardData = {
  id_number: '2026-00001',
  last_name: 'Dela Cruz',
  first_name: 'Juan',
  middle_name: 'Santos',
  birthdate: '1990-05-14',
  address: 'Purok 2, Barangay Libertad, Bulan, Sorsogon',
  tel_no: '0917 123 4567',
  tin: '123-456-789-000',
  weight: '65 kg',
  height: '5\'6" (168 cm)',
  blood_type: 'O+',
  emergency_name: 'Maria S. Dela Cruz',
  emergency_address: 'Purok 2, Barangay Libertad, Bulan, Sorsogon',
  emergency_tel: '0918 765 4321',
  emergency_relationship: 'Spouse',
};
