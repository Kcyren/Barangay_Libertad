import { db } from '../supabase.js';

/**
 * Transactional email through Resend's HTTP API (free tier available).
 * Without RESEND_API_KEY and MAIL_FROM, emails are skipped and only in-app
 * notifications are sent.
 */
const apiKey = process.env.RESEND_API_KEY;
const from = process.env.MAIL_FROM;
export const emailEnabled = !!(apiKey && from);

type Mail = { to: string; subject: string; text: string };

async function sendBatch(mails: Mail[]): Promise<void> {
  if (!emailEnabled || mails.length === 0) return;
  for (let i = 0; i < mails.length; i += 100) {
    const chunk = mails.slice(i, i + 100).map((m) => ({ from, to: [m.to], subject: m.subject, text: m.text }));
    try {
      const res = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(chunk),
      });
      if (!res.ok) console.error('email batch failed', res.status, await res.text());
    } catch (err) {
      console.error('email batch failed', err);
    }
  }
}

/** Emails people who have not turned email off. Never throws. */
export async function emailUsers(userIds: string[], subject: string, text: string): Promise<void> {
  if (!emailEnabled || userIds.length === 0) return;
  const mails: Mail[] = [];
  for (let i = 0; i < userIds.length; i += 500) {
    const ids = userIds.slice(i, i + 500);
    const [people, prefs] = await Promise.all([
      db.from('profiles').select('id, email').in('id', ids),
      db.from('user_preferences').select('user_id').in('user_id', ids).eq('email_notifications', false),
    ]);
    const optedOut = new Set((prefs.data ?? []).map((p: { user_id: string }) => p.user_id));
    for (const p of (people.data ?? []) as { id: string; email: string }[]) {
      if (p.email && !optedOut.has(p.id)) mails.push({ to: p.email, subject, text });
    }
  }
  await sendBatch(mails);
}
