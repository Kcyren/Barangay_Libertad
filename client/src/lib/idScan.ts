import { freshImport } from './freshImport';
/**
 * Reads any ID on the resident's own device to fill in the Resident ID form.
 * Pictures and camera frames are never uploaded.
 *
 * 1. A QR code (National ID, ePhilID and some other IDs) holds the details
 *    exactly: read it from the camera or a picture.
 * 2. Otherwise read the printed text (OCR) and look for the labels IDs use.
 *    OCR can misread letters, so the resident always checks the result.
 *
 * Only details the Resident ID form asks for are kept. Everything else on
 * the card (card numbers, place of birth, issue dates ...) is left out.
 */

export type IdKind = 'national_id' | 'voters_id' | 'other_id';

export type ScannedFields = {
  last_name?: string;
  first_name?: string;
  middle_name?: string;
  suffix?: string;
  birthdate?: string;
  sex?: 'male' | 'female';
  civil_status?: string;
  address?: string;
  blood_type?: string;
  weight?: string;
  height?: string;
  tin?: string;
};

/** Details found on the card that the Resident ID does not need (shown, never copied). */
export type ScanOutcome = { fields: ScannedFields; skipped: string[]; usedQr: boolean; linkOnly?: boolean };


const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SUFFIXES = ['JR', 'SR', 'II', 'III', 'IV', 'V'];

function iso(y: number, m: number, d: number): string | undefined {
  const now = new Date().getFullYear();
  if (y < 1900 || y > now || m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Understands 1990-01-31, 1990/01/31, 01/31/1990, January 31, 1990, 31 JAN 1990, 1990 JAN 31. */
export function parseDate(text: string): string | undefined {
  const s = text.replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
  let m = s.match(/\b(\d{4})[-/ ](\d{1,2})[-/ ](\d{1,2})\b/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (m) return iso(+m[3]!, +m[1]!, +m[2]!); // Philippine IDs use MM/DD/YYYY
  m = s.match(/\b([A-Za-z]{3,9}) (\d{1,2}) (\d{4})\b/);
  if (m) {
    const mo = MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase());
    if (mo >= 0) return iso(+m[3]!, mo + 1, +m[2]!);
  }
  m = s.match(/\b(\d{1,2}) ([A-Za-z]{3,9}) (\d{4})\b/);
  if (m) {
    const mo = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase());
    if (mo >= 0) return iso(+m[3]!, mo + 1, +m[1]!);
  }
  m = s.match(/\b(\d{4}) ([A-Za-z]{3,9}) (\d{1,2})\b/);
  if (m) {
    const mo = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase());
    if (mo >= 0) return iso(+m[1]!, mo + 1, +m[3]!);
  }
  return undefined;
}

/** "DELA CRUZ" -> "Dela Cruz" */
export function nameCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function cleanValue(s: string): string {
  return s.replace(/[^\p{L}\p{N} ,.'/#-]/gu, '').replace(/\s+/g, ' ').trim();
}

function splitSuffix(name: string): { name: string; suffix?: string } {
  const parts = name.trim().split(/\s+/);
  const last = parts.at(-1)?.replace(/\./g, '').toUpperCase();
  if (parts.length > 1 && last && SUFFIXES.includes(last)) {
    return { name: parts.slice(0, -1).join(' '), suffix: last === 'JR' || last === 'SR' ? `${last[0]}${last[1]!.toLowerCase()}.` : last };
  }
  return { name };
}

function sexOf(v: string): 'male' | 'female' | undefined {
  const s = v.trim().toLowerCase();
  if (s.startsWith('f') || s === 'babae') return 'female';
  if (s.startsWith('m') || s === 'lalaki') return 'male';
  return undefined;
}

// ------------------------------------------------------------------ QR

const KEYS: Record<keyof ScannedFields, string[]> = {
  first_name: ['fname', 'fn', 'firstname', 'givenname', 'givennames', 'given'],
  middle_name: ['mname', 'mn', 'middlename'],
  last_name: ['lname', 'ln', 'lastname', 'surname', 'familyname'],
  suffix: ['suffix', 'sf', 'sfx', 'extension'],
  birthdate: ['dob', 'dateofbirth', 'birthdate', 'birthday', 'bdate', 'bd'],
  sex: ['sex', 'gender', 's'],
  civil_status: ['civilstatus', 'maritalstatus'],
  address: ['address', 'addr', 'permanentaddress', 'presentaddress', 'residence'],
  blood_type: ['bloodtype', 'blood', 'bt'],
  weight: ['weight', 'wt'],
  height: ['height', 'ht'],
  tin: ['tin', 'tinno', 'tinnumber', 'taxidentificationnumber'],
};

/** Plain names for card details we leave out. */
const SKIP_LABEL: Record<string, string> = {
  pcn: 'Card number (PCN)', psn: 'PhilSys number', idnumber: 'ID number', idno: 'ID number', licenseno: 'License number', licensenumber: 'License number',
  pob: 'Place of birth', placeofbirth: 'Place of birth', doi: 'Date issued', dateissued: 'Date issued', dateofissue: 'Date issued', issued: 'Date issued',
  expiry: 'Expiry date', expirydate: 'Expiry date', validuntil: 'Expiry date', nationality: 'Nationality', citizenship: 'Citizenship',
  precinct: 'Precinct number', precinctno: 'Precinct number', vin: "Voter's number (VIN)", sss: 'SSS number', crn: 'CRN', philhealth: 'PhilHealth number',
  photo: 'Photo', image: 'Photo', bf: 'Fingerprint data', signature: 'Signature', fingerprint: 'Fingerprint', alg: 'Security data', signaturedata: 'Security data', sig: 'Security data',
  issuer: 'Issuer', i: 'Issuer', v: 'Version', version: 'Version', subject: 'Card data',
};
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
function bloodOf(v: string): string | undefined {
  const b = v.toUpperCase().replace(/\s+/g, '').replace('POSITIVE', '+').replace('NEGATIVE', '-').replace('POS', '+').replace('NEG', '-');
  return BLOOD.includes(b) ? b : undefined;
}
function weightOf(v: string): string | undefined {
  const n = v.match(/\d{2,3}(?:\.\d)?/)?.[0];
  return n && +n >= 2 && +n <= 300 ? `${n} kg` : undefined;
}
function heightOf(v: string): string | undefined {
  const n = v.match(/\d{1,3}(?:\.\d{1,2})?/)?.[0];
  if (!n) return undefined;
  if (+n > 0.4 && +n < 2.6) return `${n} m`;
  if (+n >= 40 && +n <= 250) return `${n} cm`;
  return undefined;
}
function tinOf(v: string): string | undefined {
  const d = v.replace(/\D/g, '');
  return d.length >= 9 && d.length <= 14 ? [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9), d.slice(9)].filter(Boolean).join('-') : undefined;
}

function flatten(obj: unknown, out: Record<string, string> = {}): Record<string, string> {
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v && typeof v === 'object') flatten(v, out);
      else if (typeof v === 'string' || typeof v === 'number') {
        const key = k.toLowerCase().replace(/[^a-z]/g, '');
        if (!(key in out)) out[key] = String(v);
      }
    }
  }
  return out;
}

/** The National ID QR holds JSON with the holder's details (key names differ between card versions). */
export function fieldsFromQr(text: string): ScannedFields | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const flat = flatten(json);
  const pick = (f: keyof ScannedFields) => KEYS[f].map((k) => flat[k]).find((v) => v && v.trim());
  const out: ScannedFields = {};
  const ln = pick('last_name');
  const fn = pick('first_name');
  const mn = pick('middle_name');
  if (ln) out.last_name = nameCase(ln);
  if (fn) out.first_name = nameCase(fn);
  if (mn) out.middle_name = nameCase(mn);
  const sf = pick('suffix');
  if (sf) out.suffix = splitSuffix(`X ${sf}`).suffix;
  const dob = pick('birthdate');
  if (dob) out.birthdate = parseDate(dob);
  const sx = pick('sex');
  if (sx) out.sex = sexOf(sx);
  const addr = pick('address');
  if (addr) out.address = nameCase(cleanValue(addr));
  const cs = pick('civil_status');
  if (cs) out.civil_status = civilOf(cs);
  const bt = pick('blood_type');
  if (bt) out.blood_type = bloodOf(bt);
  const wt = pick('weight');
  if (wt) out.weight = weightOf(wt);
  const ht = pick('height');
  if (ht) out.height = heightOf(ht);
  const tn = pick('tin');
  if (tn) out.tin = tinOf(tn);
  for (const k of Object.keys(out) as (keyof ScannedFields)[]) if (!out[k]) delete out[k];
  return out.last_name || out.first_name || out.birthdate ? out : null;
}

function civilOf(v: string): string | undefined {
  const c = v.toLowerCase();
  if (c.startsWith('sing')) return 'single';
  if (c.startsWith('mar')) return 'married';
  if (c.startsWith('wid')) return 'widowed';
  if (c.startsWith('sep')) return 'separated';
  if (c.startsWith('ann')) return 'annulled';
  if (c.includes('live')) return 'live_in';
  return undefined;
}

const USED_KEYS = new Set(Object.values(KEYS).flat());
const NAME_KEYS = /^(name|fullname|holder|holdername)$/;

/** Card details in a QR that the Resident ID does not use: listed for the resident, never copied. */
function skippedFrom(flat: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const k of Object.keys(flat)) {
    if (USED_KEYS.has(k) || NAME_KEYS.test(k)) continue;
    out.add(SKIP_LABEL[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2'));
  }
  return [...out].slice(0, 8);
}

/** vCard / MeCard QR codes: N:Last;First;Middle;;Suffix, BDAY, ADR, GENDER. */
function fieldsFromCard(text: string): ScannedFields | null {
  if (!/^(BEGIN:VCARD|MECARD:)/i.test(text.trim())) return null;
  const get = (key: string) => text.match(new RegExp(`(?:^|[\\n;:])${key}(?:;[^:]*)?:([^\\n;]*(?:;[^\\n;]*)*)`, 'i'))?.[1]?.trim();
  const out: ScannedFields = {};
  const n = get('N');
  if (n) {
    const [last, first, middle, , suffix] = n.split(/[;,]/);
    if (last) out.last_name = nameCase(last);
    if (first) out.first_name = nameCase(first);
    if (middle) out.middle_name = nameCase(middle);
    if (suffix) out.suffix = splitSuffix(`X ${suffix}`).suffix;
  }
  const b = get('BDAY');
  if (b) out.birthdate = parseDate(b.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'));
  const g = get('GENDER') ?? get('X-GENDER');
  if (g) out.sex = sexOf(g);
  const adr = get('ADR');
  if (adr) out.address = nameCase(cleanValue(adr.split(';').filter(Boolean).join(', ')));
  for (const k of Object.keys(out) as (keyof ScannedFields)[]) if (!out[k]) delete out[k];
  return out.last_name || out.first_name ? out : null;
}

/** Any QR content: JSON (National ID), vCard/MeCard, or labelled text. Links carry no details. */
export function readQrText(text: string): ScanOutcome {
  const raw = text.trim();
  if (/^https?:\/\//i.test(raw) && !raw.includes('\n')) return { fields: {}, skipped: [], usedQr: true, linkOnly: true };
  try {
    const flat = flatten(JSON.parse(raw));
    const fields = fieldsFromQr(raw);
    if (fields) return { fields, skipped: skippedFrom(flat), usedQr: true };
  } catch {
    /* not JSON */
  }
  const card = fieldsFromCard(raw);
  if (card) return { fields: card, skipped: [], usedQr: true };
  // "Name: DELA CRUZ, JUAN / DOB: 01/31/1990 ..." or key=value pairs
  const fields = fieldsFromText(raw.replace(/[|&]/g, '\n').replace(/=/g, ': '));
  return { fields, skipped: [], usedQr: true };
}

async function imageData(file: Blob, maxSide: number): Promise<ImageData> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return ctx.getImageData(0, 0, c.width, c.height);
}

export async function readQr(file: Blob): Promise<string | null> {
  const { default: jsQR } = await freshImport(() => import('jsqr'));
  // Try a few sizes: phone photos are large, QR codes are small.
  for (const side of [1400, 2200, 900]) {
    const img = await imageData(file, side);
    const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
    if (code?.data) return code.data;
  }
  return null;
}

// ------------------------------------------------------------------ OCR

async function ocrCanvas(file: Blob): Promise<HTMLCanvasElement> {
  // Grayscale and a sensible size make OCR faster and more accurate.
  const img = await imageData(file, 2000);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

const LABEL = /(last ?name|apelyido|given ?names?|first ?name|mga pangalan|middle ?name|gitnang|date of birth|birth ?date|petsa ng kapanganakan|address|tirahan|\bsex\b|kasarian|civil status|citizenship|nationality|precinct|\bvin\b|blood|marital|licen[sc]e|\btin\b|weight|height|expir|valid until|restriction|agency code|\bid no)/i;

function after(lines: string[], label: RegExp, count = 1): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = line.match(label);
    if (!m) continue;
    // Value on the same line after the label ("Name: DELA CRUZ, JUAN")
    const rest = line.slice((m.index ?? 0) + m[0].length).replace(/^[\s:/.-]+/, '').replace(LABEL, '').trim();
    if (rest.length >= 2 && !LABEL.test(rest)) return rest;
    // Otherwise the next lines that are not labels
    const vals: string[] = [];
    for (let j = i + 1; j < lines.length && vals.length < count; j++) {
      const v = lines[j]!.trim();
      if (!v) continue;
      if (LABEL.test(v) && (v.replace(LABEL, '').trim().length < 3 || v.search(LABEL) < 3)) break;
      vals.push(v.replace(LABEL, '').replace(/^[\s:/.-]+/, '').trim());
    }
    if (vals.length) return vals.map((v) => v.replace(/[,\s]+$/, '')).join(', ');
  }
  return undefined;
}

/** "DELA CRUZ, JUAN SANTOS" -> last / first / middle. The last word after the comma is taken as the middle name. */
function splitCommaName(raw: string): ScannedFields {
  const [lastRaw, restRaw] = raw.split(',', 2);
  const out: ScannedFields = {};
  if (!lastRaw || !restRaw) return out;
  const { name, suffix } = splitSuffix(cleanValue(restRaw));
  const words = name.split(' ').filter(Boolean);
  out.last_name = nameCase(cleanValue(lastRaw));
  if (words.length >= 2) {
    out.middle_name = nameCase(words.at(-1)!);
    out.first_name = nameCase(words.slice(0, -1).join(' '));
  } else if (words.length === 1) out.first_name = nameCase(words[0]!);
  if (suffix) out.suffix = suffix;
  return out;
}

export function fieldsFromText(text: string): ScannedFields {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ScannedFields = {};

  // National ID front: separate labelled lines.
  const ln = after(lines, /(last ?name|apelyido)/i);
  const fn = after(lines, /(given ?names?|mga pangalan|first ?name)/i);
  const mn = after(lines, /(middle ?name|gitnang apelyido)/i);
  if (ln && !ln.includes(',')) out.last_name = nameCase(cleanValue(ln));
  if (fn) {
    const { name, suffix } = splitSuffix(cleanValue(fn));
    out.first_name = nameCase(name);
    if (suffix) out.suffix = suffix;
  }
  if (mn) out.middle_name = nameCase(cleanValue(mn));

  // Voter's ID and others: "LAST, FIRST MIDDLE"
  if (!out.last_name || !out.first_name) {
    const named = after(lines, /\bname\b/i);
    const comma = named && named.includes(',') ? named : lines.find((l) => /^[A-ZÑ .'-]{2,},\s*[A-ZÑ .'-]{2,}$/.test(l));
    if (comma) Object.assign(out, splitCommaName(comma));
  }

  const dobLine = after(lines, /(date of birth|birth ?date|petsa ng kapanganakan|\bdob\b)/i);
  out.birthdate = (dobLine && parseDate(dobLine)) || lines.map((l) => parseDate(l)).find(Boolean);

  const sexShort = text.match(/\b(?:sex|kasarian)\b[\s:/.-]*(male|female|lalaki|babae|[MF])\b/i)?.[1];
  const sexLine = sexShort ?? after(lines, /\b(sex|kasarian)\b/i);
  if (sexLine) out.sex = sexOf(sexLine);
  if (!out.sex) {
    if (lines.some((l) => /\bfemale\b/i.test(l))) out.sex = 'female';
    else if (lines.some((l) => /\bmale\b/i.test(l))) out.sex = 'male';
  }

  const cs = text.match(/\b(single|married|widow(?:ed|er)?|separated|annulled)\b/i)?.[1]?.toLowerCase();
  if (cs) out.civil_status = cs.startsWith('widow') ? 'widowed' : cs;

  const addr = after(lines, /(address|tirahan)/i, 2);
  if (addr) out.address = nameCase(cleanValue(addr));

  const bt = text.match(/blood\s*(?:type)?[\s:.-]*(AB|A|B|O)\s*([+-]|pos|neg)/i);
  if (bt) out.blood_type = bloodOf(bt[1]! + bt[2]!);
  const wt = text.match(/weight[^\d\n]{0,12}(\d{2,3}(?:\.\d)?)/i);
  if (wt) out.weight = weightOf(wt[1]!);
  const ht = text.match(/height[^\d\n]{0,12}(\d{1,3}(?:\.\d{1,2})?)/i);
  if (ht) out.height = heightOf(ht[1]!);
  const tn = text.match(/\bTIN\b[^\d\n]{0,12}(\d{3}[- ]?\d{3}[- ]?\d{3}(?:[- ]?\d{3,5})?)/);
  if (tn) out.tin = tinOf(tn[1]!);

  for (const k of Object.keys(out) as (keyof ScannedFields)[]) if (!out[k]) delete out[k];
  return out;
}

/**
 * Reads the front and back of an ID. `onStep` reports progress in plain words.
 */
export async function scanId(files: Blob[], onStep: (msg: string, pct?: number) => void): Promise<ScanOutcome> {
  onStep('Looking for a QR code…');
  for (const f of files) {
    const qr = await readQr(f).catch(() => null);
    const res = qr ? readQrText(qr) : null;
    if (res && Object.keys(res.fields).length >= 2) return res;
  }

  onStep('Reading the text on your ID…', 0);
  const { createWorker } = await freshImport(() => import('tesseract.js'));
  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onStep('Reading the text on your ID…', Math.round(m.progress * 100));
      else if (m.status.includes('loading')) onStep('Getting the reader ready (first time only)…');
    },
  });
  try {
    let text = '';
    for (const f of files) {
      const { data } = await worker.recognize(await ocrCanvas(f));
      text += `\n${data.text}`;
    }
    return { fields: fieldsFromText(text), skipped: [], usedQr: false };
  } finally {
    await worker.terminate();
  }
}
