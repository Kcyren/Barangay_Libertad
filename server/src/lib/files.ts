import { randomUUID } from 'node:crypto';
import { db } from '../supabase.js';
import { badRequest, HttpError } from './errors.js';
import { cleanFileName, sniffAttachment, sniffImage } from './uploads.js';

export type Stored = { path: string; name: string; mime: string; size: number };

/** Checks the file's real type and stores it in a private bucket. */
export async function saveFile(
  bucket: string,
  prefix: string,
  file: Express.Multer.File,
  opts: { allowPdf?: boolean; label?: string } = {},
): Promise<Stored> {
  const kind = opts.allowPdf ? sniffAttachment(file.buffer) : sniffImage(file.buffer);
  if (!kind) throw badRequest(`${opts.label ?? 'The file'} must be ${opts.allowPdf ? 'a JPG, PNG, WebP or PDF file' : 'a JPG, PNG or WebP photo'}.`);
  const path = `${prefix}/${randomUUID()}.${kind.ext}`;
  const { error } = await db.storage.from(bucket).upload(path, file.buffer, { contentType: kind.mime });
  if (error) throw new HttpError(500, 'Could not save the file. Please try again.');
  const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
  return { path, name: cleanFileName(original, kind.ext), mime: kind.mime, size: file.size };
}

export async function removeFiles(bucket: string, paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length) await db.storage.from(bucket).remove(list);
}

export async function signedUrls(bucket: string, paths: (string | null | undefined)[], seconds = 3600): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  if (!list.length) return new Map();
  const { data } = await db.storage.from(bucket).createSignedUrls(list, seconds);
  const map = new Map<string, string>();
  for (const d of data ?? []) if (d.path && d.signedUrl) map.set(d.path, d.signedUrl);
  return map;
}
