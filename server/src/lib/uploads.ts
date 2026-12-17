import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { badRequest } from './errors.js';

const MB = 1024 * 1024;

export const idPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * MB, files: 1 },
});

export const officialPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * MB, files: 1 },
});

type ImageKind = { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' };

/** Detect the real image type from the file's first bytes, not the name or browser-sent type. */
export function sniffImage(buf: Buffer): ImageKind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function requireImage(file: Express.Multer.File | undefined, label: string) {
  if (!file) throw badRequest(`${label} is required.`);
  const kind = sniffImage(file.buffer);
  if (!kind) throw badRequest(`${label} must be a JPG, PNG or WebP image.`);
  return { ...kind, buffer: file.buffer, name: `${randomUUID()}.${kind.ext}` };
}

export const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * MB, files: 20 },
});

export type AttachmentKind = { mime: ImageKind['mime'] | 'application/pdf'; ext: ImageKind['ext'] | 'pdf' };

/** Images or PDF, checked by content. */
export function sniffAttachment(buf: Buffer): AttachmentKind | null {
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return sniffImage(buf);
}

/** Keeps a readable, safe display name for downloads. */
export function cleanFileName(name: string, ext: string): string {
  const base = name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 80) || 'file';
  return `${base}.${ext}`;
}
