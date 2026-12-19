import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile } from '../middleware/auth.js';
import { check, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';

/**
 * Messages from the office to a resident about one of their requests, at any
 * step: "Kindly come tomorrow at 9 AM", "Please wait for the announcement".
 * The resident gets a notification and sees the messages on the request.
 */
export const messagesRouter = Router();

const itemType = z.enum(['request', 'resident_id', 'verification', 'registration', 'medicine']);
type ItemType = z.infer<typeof itemType>;
const ref = z.object({ type: itemType, id: z.uuid() });

/** Who the item belongs to, whether the caller may write about it, and what the notification links to. */
async function load(req: Request, type: ItemType, id: string): Promise<{ owner: string; canWrite: boolean; notifyType: string; refId: string; label: string }> {
  if (type === 'request') {
    const r = check(await db.from('document_requests').select('user_id, request_number, request_types(handled_by_office_id, privacy_level, name)').eq('id', id).maybeSingle()) as
      | { user_id: string; request_number: string | null; request_types: { handled_by_office_id: string; privacy_level: string; name: string } | null }
      | null;
    if (!r) throw notFound('Request not found.');
    const t = r.request_types;
    const canWrite = !!t && (t.privacy_level === 'private' ? hasRole(req, 'barangay_admin') : canManageOffice(req, t.handled_by_office_id));
    return { owner: r.user_id, canWrite, notifyType: 'request', refId: id, label: `your ${t?.name ?? 'request'}${r.request_number ? ` (${r.request_number})` : ''}` };
  }
  if (type === 'resident_id') {
    const r = check(await db.from('resident_id_applications').select('user_id').eq('id', id).maybeSingle()) as { user_id: string } | null;
    if (!r) throw notFound('Application not found.');
    return { owner: r.user_id, canWrite: hasRole(req, 'barangay_admin'), notifyType: 'resident_id', refId: id, label: 'your Resident ID' };
  }
  if (type === 'verification') {
    const r = check(await db.from('verification_requests').select('user_id').eq('id', id).maybeSingle()) as { user_id: string } | null;
    if (!r) throw notFound('Not found.');
    return { owner: r.user_id, canWrite: hasRole(req, 'barangay_admin'), notifyType: 'verification', refId: id, label: 'your account' };
  }
  if (type === 'medicine') {
    const r = check(await db.from('medicine_requests').select('user_id, patient_name').eq('id', id).maybeSingle()) as { user_id: string; patient_name: string } | null;
    if (!r) throw notFound('Request not found.');
    return { owner: r.user_id, canWrite: hasRole(req, 'health_admin', 'barangay_admin'), notifyType: 'medicine', refId: id, label: `your medicine request for ${r.patient_name}` };
  }
  const r = check(await db.from('program_registrations').select('user_id, program_id, programs(office_id, title)').eq('id', id).maybeSingle()) as
    | { user_id: string; program_id: string; programs: { office_id: string; title: string } | null }
    | null;
  if (!r) throw notFound('Registration not found.');
  return { owner: r.user_id, canWrite: !!r.programs && canManageOffice(req, r.programs.office_id), notifyType: 'program', refId: r.program_id, label: r.programs?.title ?? 'your registration' };
}

type Row = { id: string; body: string; created_at: string; sender: { full_name: string } | null };
const SELECT = 'id, body, created_at, sender:profiles!request_messages_sender_id_fkey(full_name)';

/** The resident's own messages about one item. */
messagesRouter.get('/messages', requireAuth, requireProfile, async (req, res) => {
  const { type, id } = parse(ref, req.query);
  const rows = check(await db.from('request_messages').select('id, body, created_at').eq('item_type', type).eq('item_id', id).eq('user_id', req.auth!.userId).order('created_at')) as unknown as Row[];
  res.json(rows);
});

messagesRouter.get('/manage/messages', requireAuth, requireProfile, async (req, res) => {
  const { type, id } = parse(ref, req.query);
  const item = await load(req, type, id);
  if (!item.canWrite) throw forbidden();
  const rows = check(await db.from('request_messages').select(SELECT).eq('item_type', type).eq('item_id', id).order('created_at')) as unknown as Row[];
  res.json(rows.map((r) => ({ id: r.id, body: r.body, created_at: r.created_at, sender: r.sender?.full_name ?? null })));
});

messagesRouter.post('/manage/messages', requireAuth, requireProfile, async (req, res) => {
  const { type, id, body } = parse(ref.extend({ body: z.string().trim().min(2, 'Write the message.').max(1000) }), req.body);
  const item = await load(req, type, id);
  if (!item.canWrite) throw forbidden('Only the office handling this can send a message.');
  const row = check(await db.from('request_messages').insert({ item_type: type, item_id: id, user_id: item.owner, sender_id: req.auth!.userId, body }).select('id').single()) as { id: string };
  await notify(item.owner, item.notifyType, `Message about ${item.label}`, body, item.refId);
  await audit(req, 'request.message', { type, id }, { message_id: row.id });
  res.status(201).json(row);
});
