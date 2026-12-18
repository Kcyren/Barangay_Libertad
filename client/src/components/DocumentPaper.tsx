/**
 * Printable barangay papers, filled in from a request.
 * The Barangay Clearance follows the barangay's own form. A resident's advance
 * copy has no signature and is marked for signing and the dry seal; the
 * official copy (staff, approved requests) carries the Punong Barangay's signature.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { QrImage } from './services';

export type PaperData = {
  layout: 'clearance' | 'letter';
  official: boolean;
  status: string;
  title: string;
  body: string | null;
  settings: { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name: string | null };
  pb_signature_url: string | null;
  person: { name: string; age: number; sex: string | null; birthdate: string };
  form_data: Record<string, string>;
  purposes: string[];
  other_purpose: string | null;
  purpose_options: string[];
  issued_date: string | null;
  valid_until: string | null;
  validity_days: number | null;
  request_number: string;
  verification_code: string | null;
};

const A4_W = 794; // px at 96 dpi
const A4_H = 1123;

/** Shows the A4 page scaled to the screen; prints at true size. */
export function PaperFrame({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / A4_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="paper-frame w-full" style={{ height: A4_H * scale }}>
      <div className="paper-sheet origin-top-left shadow-[0_8px_30px_rgba(16,38,60,0.18)]" style={{ width: A4_W, height: A4_H, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

/** Print rules: only the sheet, true A4 size, no page margins. */
export function PaperPrintStyle() {
  return (
    <style>{`@media print {
      @page { size: A4; margin: 0; }
      html, body { background: #fff !important; }
      body * { visibility: hidden !important; }
      .paper-sheet, .paper-sheet * { visibility: visible !important; }
      .paper-frame { height: auto !important; }
      .paper-sheet { position: fixed !important; left: 0; top: 0; transform: none !important; box-shadow: none !important; width: 210mm !important; height: 297mm !important; }
    }`}</style>
  );
}

const ORD = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

function validityText(days: number | null): string {
  if (!days) return '';
  if (days % 365 === 0) return `${days / 365 === 1 ? 'ONE YEAR' : `${days / 365} YEARS`}`;
  if (days % 30 === 0 || days === 180) {
    const m = Math.round(days / 30);
    const words = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE'];
    return `${words[m] ?? m} MONTH${m === 1 ? '' : 'S'}`;
  }
  return `${days} DAYS`;
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
}

/** A value written on a line, like on the printed form. */
function Blank({ children, width, center }: { children?: ReactNode; width?: number | string; center?: boolean }) {
  return (
    <span className={`inline-block border-b border-black px-1 align-bottom font-[Arial,sans-serif] text-[15px] font-normal leading-[1.35] ${center ? 'text-center' : ''}`} style={{ width, minWidth: width ? undefined : 120 }}>
      {children || ' '}
    </span>
  );
}

function Box({ checked, label }: { checked: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label.toUpperCase()}</span>
      <span className="grid h-[17px] w-[30px] shrink-0 place-items-center border-[1.5px] border-[#2e6db4] text-[14px] font-bold leading-none text-black">{checked ? '✓' : ''}</span>
    </div>
  );
}

function Letterhead({ s }: { s: PaperData['settings'] }) {
  return (
    <div className="relative flex items-center px-[56px] pt-[44px]">
      <img src="/id/seal.png" alt="" className="h-[118px] w-[118px] shrink-0 object-contain" />
      <div className="flex-1 pr-[118px] text-center font-[Arial,sans-serif] text-[15px] font-bold leading-[1.35] text-[#2b2b2b]">
        <p>Republic of the Philippines</p>
        {s.municipality && <p>Municipality of {s.municipality.toUpperCase()}</p>}
        {s.province && <p>Province of {s.province}</p>}
        <p>{s.barangay_name.replace(/^Barangay\s+/i, 'Barangay ').replace(/(Barangay )(.*)/, (_m, a: string, b: string) => a + b.toUpperCase())}</p>
      </div>
    </div>
  );
}

export function ClearancePaper({ d }: { d: PaperData }) {
  const s = d.settings;
  const issued = d.issued_date ? new Date(`${d.issued_date}T00:00:00`) : null;
  const opts = d.purpose_options.length ? d.purpose_options : ['Loan', 'Scholarship', 'Employment', 'Membership', 'Postal ID', 'Bank requirements', 'Renewal of license'];
  const half = Math.ceil(opts.length / 2);
  const cols = [opts.slice(0, half), opts.slice(half)];
  const pb = (s.punong_barangay_name ?? '').toUpperCase();
  const place = [s.barangay_name, s.municipality, s.province].filter(Boolean).join(', ');
  const validity = validityText(d.validity_days);
  const sex = d.person.sex === 'female' ? 'F' : d.person.sex === 'male' ? 'M' : '';

  return (
    <div className="relative h-full w-full overflow-hidden bg-white text-black" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
      <Letterhead s={s} />
      <p className="mt-[6px] pl-[140px] font-[Arial,sans-serif] text-[23px] font-extrabold tracking-[0.01em] text-[#2b2b2b]">OFFICE OF THE PUNONG BARANGAY</p>

      <div className="relative mx-[56px] mt-[22px] h-[860px] border-[3px] border-[#5b9bd5] px-[22px] pt-[26px]">
        {/* faint seal behind the text */}
        <img src="/id/seal.png" alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-[200px] h-[430px] w-[430px] -translate-x-1/2 object-contain opacity-[0.07]" />
        {!d.official && (
          <p aria-hidden className="pointer-events-none absolute left-1/2 top-[380px] -translate-x-1/2 -rotate-[24deg] whitespace-nowrap font-[Arial,sans-serif] text-[54px] font-black tracking-[0.08em] text-[#c0392b] opacity-[0.12]">ADVANCE COPY</p>
        )}

        <h1 className="text-center text-[34px] font-bold tracking-[0.02em] text-[#1f3864]">BARANGAY CLEARANCE</h1>

        <p className="mt-[18px] text-[16px] font-bold">To Whom It May Concern:</p>
        <p className="mt-[14px] text-justify text-[15.5px] font-bold leading-[1.45]" style={{ textIndent: 120 }}>
          This is to certify that the person whose name, signature and right thumbmark appear hereon has obtained/secured a Barangay Clearance from this office.
        </p>
        <p className="mt-[14px] text-justify text-[15.5px] font-bold leading-[1.45]" style={{ textIndent: 120 }}>
          THIS FURTHER CERTIFIES that he/she is a bona fide resident of this barangay, of good moral character, and has no derogatory or criminal record filed in this office against him/her.
        </p>

        <div className="relative mt-[26px] space-y-[7px] text-[16px] font-bold">
          <div className="flex items-end gap-2">
            <span className="w-[92px]">NAME:</span>
            <Blank width={360}>{d.person.name}</Blank>
            <span className="ml-3">AGE:</span>
            <Blank width={70} center>{d.person.age}</Blank>
            <span className="text-[#c0392b]">Y/O</span>
          </div>
          <div className="flex items-end gap-2">
            <span className="w-[92px]">SEX:</span>
            <Blank width={90} center>{sex}</Blank>
            <span className="ml-6">WEIGHT:</span>
            <Blank width={100} center>{d.form_data.weight ? `${d.form_data.weight} kg` : ''}</Blank>
            <span className="ml-4">HEIGHT:</span>
            <Blank width={100} center>{d.form_data.height ? `${d.form_data.height} cm` : ''}</Blank>
          </div>
          <div className="flex items-end gap-2">
            <span className="w-[120px]">BIRTHDATE:</span>
            <Blank width={210}>{shortDate(d.person.birthdate)}</Blank>
          </div>
          <p>PURPOSE/S:</p>
          <div className="grid grid-cols-2 gap-x-[46px] pl-[120px] pr-[40px] text-[15.5px] leading-[1.35]">
            {cols.map((col, i) => (
              <div key={i} className="space-y-[2px]">
                {col.map((o) => <Box key={o} label={o} checked={d.purposes.includes(o)} />)}
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2 pt-[10px]">
            <span className="w-[80px]">Other:</span>
            <Blank width={300}>{d.other_purpose ?? ''}</Blank>
          </div>
        </div>

        <p className="mt-[16px] text-[15.5px] font-bold text-[#c0392b]">For whatever legal and valid intent it may serve.</p>

        <div className="mt-[20px] pl-[150px] text-[16px] font-bold leading-[1.6]">
          <p className="flex items-end gap-2">
            Issued this <Blank width={110} center>{issued ? ORD(issued.getDate()) : ''}</Blank> day of <Blank width={200} center>{issued ? `${MONTHS[issued.getMonth()]} ${issued.getFullYear()}` : ''}</Blank>
          </p>
          <p className="-ml-[150px]">at {place}.</p>
        </div>

        {validity && <p className="mt-[12px] text-center text-[12.5px] font-bold italic tracking-[0.03em] text-[#1f3864]">VALIDITY: {validity} FROM THE DATE ISSUED</p>}

        {/* applicant: signs over the printed name; thumbmark at the left */}
        <div className="mt-[14px] flex items-end justify-between pl-[10px] pr-[20px]">
          <div className="text-center">
            <div className="h-[78px] w-[70px] border border-black" />
            <p className="mt-[3px] text-[11px] font-bold">Right thumbmark</p>
          </div>
          <div className="w-[300px] text-center">
            <p className="border-b border-black font-[Arial,sans-serif] text-[14px] font-normal">{d.person.name}</p>
            <p className="mt-[2px] text-[13px] font-bold">Signature over printed name</p>
          </div>
        </div>

        {/* Punong Barangay */}
        <div className="relative mt-[6px] text-center">
          <div className="mx-auto h-[64px] w-[220px]">
            {d.official && d.pb_signature_url && <img src={d.pb_signature_url} alt="" className="mx-auto h-full object-contain" />}
          </div>
          <p className="text-[17px] font-bold">{pb ? `HON. ${pb}` : '______________________'}</p>
          <p className="text-[16px] font-bold">PUNONG BARANGAY</p>
        </div>

        <div className="absolute inset-x-[22px] bottom-[16px] flex items-end justify-between">
          <p className="text-[12.5px] font-bold italic tracking-[0.03em] text-[#c0392b]">NOTE: NOT VALID WITHOUT DRY SEAL.</p>
          <div className="text-right font-[Arial,sans-serif] text-[10px] leading-tight text-[#555]">
            {d.official && d.verification_code ? (
              <div className="flex items-end gap-2">
                <div>
                  <p>No. {d.request_number}</p>
                  <p>Scan to check</p>
                </div>
                <QrImage value={`${window.location.origin}/verify/${d.verification_code}`} size={64} label="" />
              </div>
            ) : (
              <p>Request no. {d.request_number}</p>
            )}
          </div>
        </div>
      </div>

      {!d.official && (
        <p className="absolute inset-x-[56px] bottom-[34px] text-center font-[Arial,sans-serif] text-[11px] text-[#444]">
          ADVANCE COPY prepared by the resident. Not valid until signed by the Punong Barangay and sealed. Bring it to the barangay hall with a valid ID for signing, the dry seal and the fee (if any).
        </p>
      )}
    </div>
  );
}

/** Other documents: letterhead, title and the filled-in text from the request type's template. */
export function LetterPaper({ d }: { d: PaperData }) {
  const s = d.settings;
  const pb = (s.punong_barangay_name ?? '').toUpperCase();
  return (
    <div className="relative h-full w-full overflow-hidden bg-white text-black" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
      <Letterhead s={s} />
      <p className="mt-[6px] pl-[140px] font-[Arial,sans-serif] text-[23px] font-extrabold text-[#2b2b2b]">OFFICE OF THE PUNONG BARANGAY</p>
      <img src="/id/seal.png" alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-[330px] h-[430px] w-[430px] -translate-x-1/2 object-contain opacity-[0.06]" />
      {!d.official && <p aria-hidden className="pointer-events-none absolute left-1/2 top-[520px] -translate-x-1/2 -rotate-[24deg] whitespace-nowrap font-[Arial,sans-serif] text-[54px] font-black tracking-[0.08em] text-[#c0392b] opacity-[0.12]">ADVANCE COPY</p>}
      <h1 className="mt-[50px] text-center text-[30px] font-bold tracking-[0.02em] text-[#1f3864]">{d.title}</h1>
      <div className="mx-[80px] mt-[36px] whitespace-pre-wrap text-justify text-[16px] leading-[1.9]">{d.body ?? ''}</div>
      <div className="absolute bottom-[150px] right-[80px] w-[280px] text-center">
        <div className="mx-auto h-[64px] w-[220px]">{d.official && d.pb_signature_url && <img src={d.pb_signature_url} alt="" className="mx-auto h-full object-contain" />}</div>
        <p className="text-[17px] font-bold">{pb ? `HON. ${pb}` : '______________________'}</p>
        <p className="text-[15px] font-bold">PUNONG BARANGAY</p>
      </div>
      <div className="absolute bottom-[60px] left-[80px] right-[80px] flex items-end justify-between font-[Arial,sans-serif] text-[10px] text-[#555]">
        <p className="text-[12.5px] font-bold italic text-[#c0392b]" style={{ fontFamily: '"Times New Roman", serif' }}>NOTE: NOT VALID WITHOUT DRY SEAL.</p>
        {d.official && d.verification_code ? <QrImage value={`${window.location.origin}/verify/${d.verification_code}`} size={64} label="" /> : <p>Request no. {d.request_number}</p>}
      </div>
      {!d.official && <p className="absolute inset-x-[56px] bottom-[30px] text-center font-[Arial,sans-serif] text-[11px] text-[#444]">ADVANCE COPY prepared by the resident. Not valid until signed by the Punong Barangay and sealed.</p>}
    </div>
  );
}

export function DocumentPaper({ d }: { d: PaperData }) {
  return d.layout === 'clearance' ? <ClearancePaper d={d} /> : <LetterPaper d={d} />;
}
