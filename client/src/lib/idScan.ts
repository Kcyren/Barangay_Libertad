/**
 * Reads a National ID / Voter's ID on the resident's own device to fill in
 * the Resident ID form. The pictures are never uploaded.
 *
 * 1. The PhilSys National ID has a QR code with the holder's details:
 *    read it first (exact, instant).
 * 2. Otherwise read the printed text (OCR) and look for the labels each ID
 *    uses. OCR can misread letters, so the resident always checks the result.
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
};

export type ScanResult = { fields: ScannedFields; usedQr: boolean };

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
  address: ['address', 'addr', 'permanentaddress', 'presentaddress'],
};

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
  return out.last_name || out.first_name ? out : null;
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

async function readQr(file: Blob): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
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

const LABEL = /(last ?name|apelyido|given ?names?|first ?name|mga pangalan|middle ?name|gitnang|date of birth|birth ?date|petsa ng kapanganakan|address|tirahan|sex|kasarian|civil status|citizenship|precinct|vin|blood|marital)/i;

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
      if (LABEL.test(v) && v.replace(LABEL, '').trim().length < 3) break;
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

  const sexLine = after(lines, /\b(sex|kasarian)\b/i);
  if (sexLine) out.sex = sexOf(sexLine);
  if (!out.sex) {
    if (lines.some((l) => /\bfemale\b/i.test(l))) out.sex = 'female';
    else if (lines.some((l) => /\bmale\b/i.test(l))) out.sex = 'male';
  }

  const cs = text.match(/\b(single|married|widow(?:ed|er)?|separated|annulled)\b/i)?.[1]?.toLowerCase();
  if (cs) out.civil_status = cs.startsWith('widow') ? 'widowed' : cs;

  const addr = after(lines, /(address|tirahan)/i, 2);
  if (addr) out.address = nameCase(cleanValue(addr));

  for (const k of Object.keys(out) as (keyof ScannedFields)[]) if (!out[k]) delete out[k];
  return out;
}

/**
 * Reads the front and back of an ID. `onStep` reports progress in plain words.
 */
export async function scanId(files: Blob[], onStep: (msg: string, pct?: number) => void): Promise<ScanResult> {
  onStep('Looking for a QR code…');
  for (const f of files) {
    const qr = await readQr(f).catch(() => null);
    const fields = qr ? fieldsFromQr(qr) : null;
    if (fields) return { fields, usedQr: true };
  }

  onStep('Reading the text on your ID…', 0);
  const { createWorker } = await import('tesseract.js');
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
    return { fields: fieldsFromText(text), usedQr: false };
  } finally {
    await worker.terminate();
  }
}
