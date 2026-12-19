import { useRef, useState } from 'react';
import { useLang } from '../../lib/i18n';
import { ResidentIdCard, downloadCardPng, useCardAssets, type CardData, type CardImages, type CardSettings } from '../../components/ResidentIdCard';

export type IdApplication = CardData & {
  login_email?: string | null;
  id: string;
  user_id: string;
  status: 'pending' | 'needs_changes' | 'for_printing' | 'printed' | 'released' | 'rejected' | 'cancelled';
  sex: 'male' | 'female' | null;
  civil_status: string | null;
  purok_id: string | null;
  filled_from: string;
  reference_no?: string | null;
  created_via?: 'account' | 'guest';
  /** Staff only: other applications for the same person (same first and last name and birthdate). */
  duplicates?: { id: string; status: IdApplication['status']; id_number: string | null; reference_no: string | null; created_at: string; middle_name: string | null }[];
  issued_at: string | null;
  reject_reason: string | null;
  change_fields: string[];
  change_note: string | null;
  resubmit_count: number;
  print_count: number;
  printed_at: string | null;
  released_at: string | null;
  created_at: string;
  updated_at: string;
  photo_url: string | null;
  signature_url: string | null;
  pb_signature_url: string | null;
  profile?: { full_name: string; birthdate: string; address: string; status: string } | null;
};

export const STATUS_TEXT: Record<IdApplication['status'], [string, string]> = {
  pending: ['Waiting for review', 'Hinihintay ang pagsusuri'],
  needs_changes: ['Needs changes', 'Kailangang ayusin'],
  for_printing: ['Approved · for printing', 'Aprubado · ipi-print'],
  printed: ['Ready to claim', 'Puwede nang kunin'],
  released: ['Released', 'Naibigay na'],
  rejected: ['Declined', 'Hindi inaprubahan'],
  cancelled: ['Cancelled', 'Kinansela'],
};

const STATUS_STYLE: Record<IdApplication['status'], string> = {
  pending: 'bg-warn-soft text-warn',
  needs_changes: 'bg-[#fdf0e1] text-[#9a5a12]',
  for_printing: 'bg-brand-soft text-brand',
  printed: 'bg-ok-soft text-ok',
  released: 'bg-ok-soft text-ok',
  rejected: 'bg-danger-soft text-danger',
  cancelled: 'bg-canvas text-muted',
};

export function IdStatus({ status }: { status: IdApplication['status'] }) {
  const { t } = useLang();
  const [en, fil] = STATUS_TEXT[status];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>{t(en, fil)}</span>;
}

/** What staff can ask to be fixed (same keys as the server). */
export const CHANGE_GROUPS: { key: string; en: string; fil: string; fields: string[] }[] = [
  { key: 'photo', en: 'Photo (blurry, not white background, not front-facing)', fil: 'Litrato (malabo, hindi puti ang background, hindi nakaharap)', fields: [] },
  { key: 'signature', en: 'Signature', fil: 'Pirma', fields: [] },
  { key: 'name', en: 'Name', fil: 'Pangalan', fields: ['last_name', 'first_name', 'middle_name', 'suffix'] },
  { key: 'birthdate', en: 'Date of birth', fil: 'Petsa ng kapanganakan', fields: ['birthdate'] },
  { key: 'sex', en: 'Sex', fil: 'Kasarian', fields: ['sex'] },
  { key: 'civil_status', en: 'Civil status', fil: 'Civil status', fields: ['civil_status'] },
  { key: 'address', en: 'Address and purok', fil: 'Tirahan at purok', fields: ['address', 'purok_id'] },
  { key: 'tel_no', en: 'Phone number', fil: 'Numero ng telepono', fields: ['tel_no'] },
  { key: 'tin', en: 'TIN', fil: 'TIN', fields: ['tin'] },
  { key: 'weight_height', en: 'Weight and height', fil: 'Timbang at taas', fields: ['weight', 'height'] },
  { key: 'blood_type', en: 'Blood type', fil: 'Blood type', fields: ['blood_type'] },
  { key: 'emergency', en: 'Emergency contact', fil: 'Emergency contact', fields: ['emergency_name', 'emergency_address', 'emergency_tel', 'emergency_relationship'] },
];

/** Simple drawings for the photo guide. */
export function SamplePerson({ bg = '#ffffff', turned, glasses, cap, className }: { bg?: string; turned?: boolean; glasses?: boolean; cap?: boolean; className?: string }) {
  const hx = turned ? 112 : 100;
  return (
    <svg viewBox="0 0 200 215" className={className} aria-hidden>
      <rect width="200" height="215" fill={bg} />
      <path d="M28 215c4-44 34-62 72-62s68 18 72 62z" fill="#244a66" />
      <path d="M84 150h32v18c-6 8-26 8-32 0z" fill="#e2b48f" />
      <ellipse cx={hx} cy="96" rx={turned ? 32 : 38} ry="46" fill="#edc29d" />
      <path d={`M${hx - 40} 92c0-36 18-54 40-54s40 18 40 54c-6-16-16-26-40-26s-34 10-40 26z`} fill="#2b2118" />
      {!turned && <><circle cx="86" cy="100" r="3.4" fill="#2b2118" /><circle cx="114" cy="100" r="3.4" fill="#2b2118" /><path d="M90 122q10 7 20 0" stroke="#9b5a3c" strokeWidth="3" fill="none" strokeLinecap="round" /></>}
      {turned && <><circle cx="126" cy="100" r="3.4" fill="#2b2118" /><path d="M120 122q8 5 14 0" stroke="#9b5a3c" strokeWidth="3" fill="none" strokeLinecap="round" /></>}
      {glasses && <g fill="#111"><rect x="72" y="92" width="24" height="15" rx="6" /><rect x="104" y="92" width="24" height="15" rx="6" /><rect x="94" y="97" width="12" height="3" /></g>}
      {cap && <path d="M58 72c6-30 26-42 42-42s38 10 44 42h20v10H56z" fill="#c0392b" />}
    </svg>
  );
}

export function samplePhotoDataUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 215"><rect width="200" height="215" fill="#fff"/><path d="M28 215c4-44 34-62 72-62s68 18 72 62z" fill="#244a66"/><path d="M84 150h32v18c-6 8-26 8-32 0z" fill="#e2b48f"/><ellipse cx="100" cy="96" rx="38" ry="46" fill="#edc29d"/><path d="M60 92c0-36 18-54 40-54s40 18 40 54c-6-16-16-26-40-26s-34 10-40 26z" fill="#2b2118"/><circle cx="86" cy="100" r="3.4" fill="#2b2118"/><circle cx="114" cy="100" r="3.4" fill="#2b2118"/><path d="M90 122q10 7 20 0" stroke="#9b5a3c" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function PhotoGuide() {
  const { t } = useLang();
  const items = [
    { ok: true, label: t('Correct', 'Tama'), node: <SamplePerson /> },
    { ok: false, label: t('Colored background', 'May kulay ang background'), node: <SamplePerson bg="#8fb8de" /> },
    { ok: false, label: t('Not facing front', 'Hindi nakaharap'), node: <SamplePerson turned /> },
    { ok: false, label: t('Cap or sunglasses', 'May sombrero o shades'), node: <SamplePerson glasses cap /> },
  ];
  return (
    <ul className="grid grid-cols-4 gap-2" aria-label={t('Photo examples', 'Halimbawa ng litrato')}>
      {items.map((i) => (
        <li key={i.label} className={`overflow-hidden rounded-xl border-2 ${i.ok ? 'border-ok' : 'border-danger/50'}`}>
          {i.node && <div className="aspect-[200/215] w-full [&>svg]:h-full [&>svg]:w-full">{i.node}</div>}
          <p className={`px-1 py-1 text-center text-[0.68rem] font-bold leading-tight ${i.ok ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}>
            {i.ok ? '✓' : '✕'} {i.label}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Front/back tabs with download. */
export function CardPreview({
  data,
  settings,
  images,
  sample,
  allowDownload,
  fileBase = 'resident-id',
}: {
  data: CardData;
  settings: CardSettings;
  images: CardImages;
  sample?: boolean;
  allowDownload?: boolean;
  fileBase?: string;
}) {
  const { t } = useLang();
  const [side, setSide] = useState<'front' | 'back'>('front');
  const loaded = useCardAssets(images);
  const front = useRef<SVGSVGElement>(null);
  const back = useRef<SVGSVGElement>(null);
  const [busy, setBusy] = useState(false);
  const use = loaded ?? { assets: undefined, images };

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div role="tablist" className="inline-flex rounded-full border border-line bg-surface p-1">
          {(['front', 'back'] as const).map((s) => (
            <button key={s} role="tab" type="button" aria-selected={side === s} onClick={() => setSide(s)} className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${side === s ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}>
              {s === 'front' ? t('Front', 'Harap') : t('Back', 'Likod')}
            </button>
          ))}
        </div>
        {allowDownload && (
          <button
            type="button"
            className="btn-secondary min-h-9 px-3 text-xs"
            disabled={!loaded || busy}
            onClick={async () => {
              setBusy(true);
              try {
                if (front.current) await downloadCardPng(front.current, `${fileBase}-front.png`);
                if (back.current) await downloadCardPng(back.current, `${fileBase}-back.png`);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t('Saving…', 'Sine-save…') : t('Download PNG', 'I-download')}
          </button>
        )}
      </div>
      <div className="mx-auto max-w-[340px] overflow-hidden rounded-[18px] shadow-[0_18px_40px_-18px_rgba(16,38,60,0.45)] ring-1 ring-black/5">
        <ResidentIdCard ref={front} side="front" data={data} settings={settings} images={use.images} assets={use.assets} sample={sample} className={`h-auto w-full ${side === 'front' ? 'block' : 'hidden'}`} />
        <ResidentIdCard ref={back} side="back" data={data} settings={settings} images={use.images} assets={use.assets} sample={sample} className={`h-auto w-full ${side === 'back' ? 'block' : 'hidden'}`} />
      </div>
    </div>
  );
}
