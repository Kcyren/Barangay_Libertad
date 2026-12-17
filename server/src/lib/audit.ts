import type { Request } from 'express';
import { db } from '../supabase.js';

export async function audit(
  req: Request,
  action: string,
  target: { type: string; id: string | null },
  details: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await db.from('audit_logs').insert({
    actor_id: req.auth?.profile ? req.auth.userId : null,
    action,
    target_type: target.type,
    target_id: target.id,
    details,
    ip_address: req.ip ?? null,
  });
  if (error) console.error('audit log failed', action, error.message);
}

export async function notify(
  userId: string,
  type: string,
  title: string,
  body: string,
  referenceId: string | null = null,
): Promise<void> {
  const { error } = await db
    .from('notifications')
    .insert({ user_id: userId, type, title, body, reference_id: referenceId });
  if (error) console.error('notification failed', type, error.message);
}
