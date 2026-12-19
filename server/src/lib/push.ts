/**
 * Phone notifications (Web Push). Sent with every in-app notification to the
 * devices the person turned on. Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and
 * VAPID_SUBJECT; without them this quietly does nothing.
 */
import * as webpush from 'web-push';
import { db } from '../supabase.js';

const PUBLIC = process.env.VAPID_PUBLIC_KEY ?? '';
const PRIVATE = process.env.VAPID_PRIVATE_KEY ?? '';
export const pushEnabled = !!(PUBLIC && PRIVATE);
if (pushEnabled) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:barangay@example.com', PUBLIC, PRIVATE);
export const vapidPublicKey = PUBLIC;

/** Where tapping the phone notification opens, by notification type. */
function linkFor(type: string, ref: string | null): string {
  switch (type) {
    case 'request': return ref ? `/requests/${ref}` : '/services';
    case 'report': return ref ? `/reports/${ref}` : '/reports';
    case 'program': return ref ? `/programs/${ref}` : '/programs';
    case 'resident_id': return '/services/resident-id';
    case 'medicine': return '/health/medicines';
    case 'stock': return '/admin/medicines';
    case 'emergency': return '/announcements';
    case 'appointment': return '/appointments';
    case 'lost_found': return '/community/lost-found';
    case 'project': return ref ? `/community/projects/${ref}` : '/community/projects';
    case 'equipment': return '/admin/equipment';
    default: return '/notifications';
  }
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

export async function sendPush(userIds: string[], type: string, title: string, body: string, ref: string | null): Promise<void> {
  if (!pushEnabled || userIds.length === 0) return;
  const subs: Sub[] = [];
  for (let i = 0; i < userIds.length; i += 300) {
    const { data, error } = await db.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', userIds.slice(i, i + 300));
    if (error) return; // table not created yet
    subs.push(...((data ?? []) as Sub[]));
  }
  if (!subs.length) return;
  // Only the title and a short line leave the server; private details stay in the app.
  const payload = JSON.stringify({ title, body: body.length > 140 ? `${body.slice(0, 137)}…` : body, url: linkFor(type, ref), tag: type === 'emergency' ? 'emergency' : undefined });
  const dead: string[] = [];
  const timeout = new Promise<void>((r) => setTimeout(r, 8000));
  await Promise.race([
    Promise.allSettled(
      subs.map((s) =>
        webpush
          .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: type === 'emergency' ? 3600 : 86400, urgency: type === 'emergency' ? 'high' : 'normal' })
          .catch((e: { statusCode?: number }) => {
            if (e.statusCode === 404 || e.statusCode === 410) dead.push(s.id);
          }),
      ),
    ),
    timeout,
  ]);
  if (dead.length) await db.from('push_subscriptions').delete().in('id', dead);
}
