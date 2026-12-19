import { Router } from 'express';
import { z } from 'zod';
import { db, publicPhotoUrl } from '../supabase.js';
import { hasRole, optionalAuth, RECORDS } from '../middleware/auth.js';
import { check } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { inTerm } from '../lib/terms.js';

/** Search posts (that the viewer may see), officials, and residents (admins only). */
export const searchRouter = Router();

searchRouter.get('/search', optionalAuth, async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().min(2).max(80) }), req.query);
  const safe = q.replace(/[\\%_]/g, (c) => `\\${c}`);
  const pattern = `%${safe}%`;
  const viewer = req.auth?.profile ? req.auth.userId : null;
  const residentsAllowed = !!req.auth?.profile && hasRole(req, ...RECORDS);
  const orSafe = q.replace(/[%_,()\\]/g, ' ');

  const [posts, officials, feeds, residents] = await Promise.all([
    db.rpc('search_posts', { viewer, pattern, max_rows: 20 }),
    db
      .from('official_positions')
      .select('id, display_name, position_title, committee, photo_path, term_start, term_end, offices(name, slug)')
      .or(`display_name.ilike.%${orSafe}%,position_title.ilike.%${orSafe}%,committee.ilike.%${orSafe}%`)
      .limit(20),
    db.from('feeds').select('id, name, slug'),
    residentsAllowed
      ? db.from('profiles').select('id, full_name, status, puroks(name)').or(`full_name.ilike.%${orSafe}%,email.ilike.%${orSafe}%`).order('full_name').limit(20)
      : Promise.resolve({ data: null, error: null }),
  ]);
  const feedName = new Map((check(feeds) as { id: string; name: string }[]).map((f) => [f.id, f.name]));
  type PostRow = { id: string; feed_id: string; title: string; body: string; category: string; publish_at: string };
  type OfficialRow = { id: string; display_name: string; position_title: string; committee: string | null; photo_path: string | null; term_start: string | null; term_end: string | null; offices: { name: string; slug: string } | null };
  type ResidentRow = { id: string; full_name: string; status: string; puroks: { name: string } | null };

  res.json({
    posts: (check(posts) as PostRow[]).map((p) => ({
      id: p.id,
      title: p.title,
      excerpt: p.body.slice(0, 160),
      category: p.category,
      feed: feedName.get(p.feed_id) ?? null,
      publish_at: p.publish_at,
    })),
    officials: (check(officials) as unknown as OfficialRow[])
      .filter((o) => inTerm(o))
      .map((o) => ({
        id: o.id,
        name: o.display_name,
        position: o.position_title,
        committee: o.committee,
        office: o.offices?.name ?? null,
        office_slug: o.offices?.slug ?? null,
        photo_url: publicPhotoUrl(o.photo_path),
      })),
    residents: residentsAllowed
      ? ((check(residents) ?? []) as unknown as ResidentRow[]).map((r) => ({ id: r.id, name: r.full_name, status: r.status, purok: r.puroks?.name ?? null }))
      : null,
  });
});
