import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile, RECORDS } from '../middleware/auth.js';
import { badRequest, check, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { removeFiles, saveFile } from '../lib/files.js';
import { attachmentUpload } from '../lib/uploads.js';
import { isStaff } from '../lib/staff.js';

/**
 * Pictures for events, volunteer calls, assemblies, projects, job posts and
 * programs. Files go to the public bucket: these posts are public anyway.
 */
export const photosRouter = Router();

const BUCKET = 'public-docs';
const MAX = 20;
const TYPES = {
  event: { table: 'events', office: true },
  volunteer: { table: 'volunteer_needs', office: true },
  assembly: { table: 'assemblies', office: true },
  program: { table: 'programs', office: true },
  project: { table: 'projects', office: false },
  job: { table: 'job_posts', office: false },
} as const;
type OwnerType = keyof typeof TYPES;
const ownerType = z.enum(Object.keys(TYPES) as [OwnerType, ...OwnerType[]]);

function url(path: string) {
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function assertCanEdit(req: Request, type: OwnerType, id: string) {
  const t = TYPES[type];
  const row = check(await db.from(t.table).select(t.office ? 'id, office_id' : 'id').eq('id', id).maybeSingle()) as { office_id?: string } | null;
  if (!row) throw notFound('Not found.');
  if (t.office) {
    if (!canManageOffice(req, row.office_id!)) throw forbidden('You can only add pictures to your own office\'s posts.');
  } else if (type === 'project') {
    if (!hasRole(req, ...RECORDS)) throw forbidden();
  } else if (!isStaff(req)) throw forbidden();
}

/** Pictures for one or more items: { [id]: [{ id, url }] }. */
photosRouter.get('/photos', async (req, res) => {
  const { type, ids } = parse(z.object({ type: ownerType, ids: z.string().max(4000) }), req.query);
  const list = ids.split(',').map((s) => s.trim()).filter((s) => z.uuid().safeParse(s).success).slice(0, 100);
  const out: Record<string, { id: string; url: string }[]> = {};
  if (list.length) {
    const rows = check(await db.from('content_photos').select('id, owner_id, path').eq('owner_type', type).in('owner_id', list).order('sort_order')) as { id: string; owner_id: string; path: string }[];
    for (const r of rows) (out[r.owner_id] ??= []).push({ id: r.id, url: url(r.path) });
  }
  res.set('Cache-Control', 'no-store').json(out);
});

photosRouter.post('/manage/photos/:type/:id', requireAuth, requireProfile, attachmentUpload.array('photos', MAX), async (req, res) => {
  const { type, id } = parse(z.object({ type: ownerType, id: z.uuid() }), req.params);
  await assertCanEdit(req, type, id);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Choose the pictures to add.');
  const existing = check(await db.from('content_photos').select('sort_order').eq('owner_type', type).eq('owner_id', id).order('sort_order')) as { sort_order: number }[];
  if (existing.length + files.length > MAX) throw badRequest(`At most ${MAX} pictures each.`);
  let next = (existing.at(-1)?.sort_order ?? -1) + 1;
  const saved: string[] = [];
  try {
    for (const f of files) {
      const s = await saveFile(BUCKET, `photos/${type}/${id}`, f, { label: 'Each picture' });
      saved.push(s.path);
    }
    check(await db.from('content_photos').insert(saved.map((path) => ({ owner_type: type, owner_id: id, path, sort_order: next++, created_by: req.auth!.userId }))));
  } catch (err) {
    await removeFiles(BUCKET, saved);
    throw err;
  }
  res.status(201).json({ added: saved.length });
});

photosRouter.delete('/manage/photos/:photoId', requireAuth, requireProfile, async (req, res) => {
  const { photoId } = parse(z.object({ photoId: z.uuid() }), req.params);
  const row = check(await db.from('content_photos').select('owner_type, owner_id, path').eq('id', photoId).maybeSingle()) as { owner_type: OwnerType; owner_id: string; path: string } | null;
  if (!row) throw notFound('Picture not found.');
  await assertCanEdit(req, row.owner_type, row.owner_id);
  check(await db.from('content_photos').delete().eq('id', photoId));
  await removeFiles(BUCKET, [row.path]);
  res.status(204).end();
});
