import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, BUCKET_OFFICIAL_PHOTOS, publicPhotoUrl } from '../supabase.js';
import { canManageOffice, requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, forbidden, notFound } from '../lib/errors.js';
import { officialPhotoUpload, requireImage } from '../lib/uploads.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit } from '../lib/audit.js';
import { inTerm } from '../lib/terms.js';
import { officeMembers } from '../lib/staff.js';

/** Each group's admin manages only their own group; the Super Admin manages all. */
export const officialsRouter = Router();
officialsRouter.use('/manage', requireAuth, requireProfile);

const officeParam = z.object({ officeId: z.uuid() });
const idParam = z.object({ id: z.uuid() });

function assertManager(req: Request, officeId: string) {
  if (!canManageOffice(req, officeId)) throw forbidden('You can only manage your own group.');
}

// Multipart forms send everything as strings; empty strings mean "not set".
const blankToUndefined = (v: unknown) => (v === '' ? undefined : v);
const positionSchema = z.object({
  display_name: z.string().trim().min(2).max(120),
  position_title: z.string().trim().min(2).max(80),
  committee: optionalText(120),
  sort_order: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(9999).default(100)),
  term_start: z.preprocess(blankToUndefined, isoDate.optional()),
  term_end: z.preprocess(blankToUndefined, isoDate.optional()),
  remove_photo: z.string().optional(),
  // The official's own account, for Contact. Empty = not linked.
  user_id: z.preprocess(blankToUndefined, z.uuid().optional()),
  contact_enabled: z.preprocess((v) => v === undefined || v === '' ? undefined : v === 'true' || v === true, z.boolean().default(true)),
});

/** A linked account must be an active member of the office. */
async function checkLinked(officeId: string, userId: string | undefined) {
  if (!userId) return null;
  const members = await officeMembers(officeId);
  if (!members.some((m) => m.id === userId)) throw badRequest('The linked account must be a current member of this office.');
  return userId;
}

function checkTerm(input: { term_start?: string; term_end?: string }) {
  if (input.term_start && input.term_end && input.term_end < input.term_start) {
    throw badRequest('The term cannot end before it starts.');
  }
}

async function uploadPhoto(officeId: string, file: Express.Multer.File | undefined): Promise<string | null> {
  if (!file) return null;
  const photo = requireImage(file, 'Photo');
  const path = `${officeId}/${photo.name}`;
  const { error } = await db.storage
    .from(BUCKET_OFFICIAL_PHOTOS)
    .upload(path, photo.buffer, { contentType: photo.mime, cacheControl: '31536000' });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

type PositionRow = {
  id: string;
  office_id: string;
  photo_path: string | null;
  term_start: string | null;
  term_end: string | null;
  [k: string]: unknown;
};

function present(row: PositionRow) {
  const { photo_path, ...rest } = row;
  return { ...rest, photo_url: publicPhotoUrl(photo_path), is_current: inTerm(row) };
}

officialsRouter.get('/manage/offices/:officeId/positions', async (req, res) => {
  const { officeId } = parse(officeParam, req.params);
  assertManager(req, officeId);
  const rows = check(
    await db
      .from('official_positions')
      .select('id, office_id, user_id, contact_enabled, display_name, position_title, committee, photo_path, sort_order, term_start, term_end')
      .eq('office_id', officeId)
      .order('sort_order')
      .order('display_name'),
  ) as PositionRow[];
  res.json({ positions: rows.map(present), members: await officeMembers(officeId) });
});

officialsRouter.post(
  '/manage/offices/:officeId/positions',
  officialPhotoUpload.single('photo'),
  async (req, res) => {
    const { officeId } = parse(officeParam, req.params);
    assertManager(req, officeId);
    const { remove_photo: _r, ...input } = parse(positionSchema, req.body);
    checkTerm(input);
    const user_id = await checkLinked(officeId, input.user_id);
    const photo_path = await uploadPhoto(officeId, req.file);
    const row = check(
      await db
        .from('official_positions')
        .insert({
          ...input,
          user_id,
          term_start: input.term_start ?? null,
          term_end: input.term_end ?? null,
          office_id: officeId,
          photo_path,
          created_by: req.auth!.userId,
        })
        .select('*')
        .single(),
    ) as PositionRow;
    await audit(req, 'official.created', { type: 'official_position', id: row.id }, { office_id: officeId, ...input });
    res.status(201).json(present(row));
  },
);

officialsRouter.patch('/manage/positions/:id', officialPhotoUpload.single('photo'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const existing = check(await db.from('official_positions').select('*').eq('id', id).maybeSingle()) as PositionRow | null;
  if (!existing) throw notFound('Directory entry not found.');
  assertManager(req, existing.office_id);

  const { remove_photo, ...input } = parse(positionSchema, req.body);
  checkTerm(input);
  const user_id = await checkLinked(existing.office_id, input.user_id);
  const newPhoto = await uploadPhoto(existing.office_id, req.file);
  const photo_path = newPhoto ?? (remove_photo === 'true' ? null : existing.photo_path);

  const row = check(
    await db
      .from('official_positions')
      .update({ ...input, user_id, term_start: input.term_start ?? null, term_end: input.term_end ?? null, photo_path })
      .eq('id', id)
      .select('*')
      .single(),
  ) as PositionRow;
  if (existing.photo_path && existing.photo_path !== photo_path) {
    await db.storage.from(BUCKET_OFFICIAL_PHOTOS).remove([existing.photo_path]);
  }
  await audit(req, 'official.updated', { type: 'official_position', id }, input);
  res.json(present(row));
});

officialsRouter.delete('/manage/positions/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const existing = check(
    await db.from('official_positions').select('id, office_id, display_name, position_title, photo_path').eq('id', id).maybeSingle(),
  ) as (PositionRow & { display_name: string; position_title: string }) | null;
  if (!existing) throw notFound('Directory entry not found.');
  assertManager(req, existing.office_id);
  check(await db.from('official_positions').delete().eq('id', id));
  if (existing.photo_path) await db.storage.from(BUCKET_OFFICIAL_PHOTOS).remove([existing.photo_path]);
  await audit(req, 'official.deleted', { type: 'official_position', id }, {
    office_id: existing.office_id,
    display_name: existing.display_name,
    position_title: existing.position_title,
  });
  res.json({ ok: true });
});

const officeContactSchema = z.object({
  hotline: optionalText(60),
  office_hours: optionalText(120),
});

/** Office contact shown in the directory: hotline and hours, never personal numbers. */
officialsRouter.put('/manage/offices/:officeId', async (req, res) => {
  const { officeId } = parse(officeParam, req.params);
  assertManager(req, officeId);
  const input = parse(officeContactSchema, req.body);
  check(await db.from('offices').update(input).eq('id', officeId));
  await audit(req, 'office.contact_updated', { type: 'office', id: officeId }, input);
  res.json({ ok: true });
});
