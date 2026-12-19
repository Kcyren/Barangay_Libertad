import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, optionalAuth, requireAuth, requireProfile, requireRole, EMERGENCY } from '../middleware/auth.js';
import { badRequest, check, forbidden, HttpError, notFound } from '../lib/errors.js';
import { attachmentUpload, cleanFileName, sniffAttachment } from '../lib/uploads.js';
import { parse } from '../lib/validate.js';
import { audit } from '../lib/audit.js';

export const postsRouter = Router();

const BUCKET = 'post-attachments';
const MAX_ATTACHMENTS = 20;
const SIGNED_URL_SECONDS = 60 * 60;

// ---------------------------------------------------------------------
// Types and helpers
// ---------------------------------------------------------------------
type Feed = { id: string; name: string; slug: string; office_id: string; is_barangay_wide: boolean; sort_order: number };

type PostRow = {
  id: string;
  feed_id: string;
  author_id: string | null;
  title: string;
  body: string;
  category: 'announcement' | 'event' | 'advisory' | 'emergency';
  audience: 'public' | 'residents' | 'officials' | 'youth' | 'parents' | 'seniors' | 'purok' | 'program';
  audience_purok_id: string | null;
  audience_program_id: string | null;
  for_all_barangay: boolean;
  is_pinned: boolean;
  is_emergency: boolean;
  comments_enabled: boolean;
  publish_at: string;
  expires_at: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  delete_reason: string | null;
  created_at: string;
};

type AttachmentRow = {
  id: string;
  post_id: string;
  file_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sort_order: number;
};

async function loadFeeds(): Promise<Feed[]> {
  return check(
    await db.from('feeds').select('id, name, slug, office_id, is_barangay_wide, sort_order').order('sort_order'),
  ) as Feed[];
}

async function audienceLabels() {
  const [puroks, programs] = await Promise.all([
    db.from('puroks').select('id, name'),
    db.from('assistance_programs').select('id, name, short_name'),
  ]);
  const purokName = new Map((check(puroks) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const programName = new Map(
    (check(programs) as { id: string; name: string; short_name: string | null }[]).map((p) => [p.id, p.short_name ?? p.name]),
  );
  return (p: PostRow): string | null => {
    switch (p.audience) {
      case 'public':
        return null;
      case 'residents':
        return 'Residents only';
      case 'officials':
        return 'Officials only';
      case 'youth':
        return 'Youth';
      case 'parents':
        return 'Parents and guardians';
      case 'seniors':
        return 'Senior citizens';
      case 'purok':
        return `${purokName.get(p.audience_purok_id ?? '') ?? 'Purok'} residents`;
      case 'program':
        return `${programName.get(p.audience_program_id ?? '') ?? 'Program'} beneficiaries`;
    }
  };
}

/** Adds feed names, attachments with signed links, comment counts and permissions. */
async function present(req: Request, rows: PostRow[], opts: { admin?: boolean } = {}) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [feeds, labelFor, attachRes, commentRes] = await Promise.all([
    loadFeeds(),
    audienceLabels(),
    db.from('post_attachments').select('*').in('post_id', ids).order('sort_order'),
    db.from('comments').select('post_id').in('post_id', ids).is('deleted_at', null),
  ]);
  const attachments = check(attachRes) as AttachmentRow[];
  const commentCounts = new Map<string, number>();
  for (const c of check(commentRes) as { post_id: string }[]) {
    commentCounts.set(c.post_id, (commentCounts.get(c.post_id) ?? 0) + 1);
  }

  const paths = attachments.map((a) => a.file_path);
  const signed = paths.length ? (check(await db.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)) ?? []) : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  let authors = new Map<string, string>();
  if (opts.admin) {
    const authorIds = [...new Set(rows.map((r) => r.author_id).filter((x): x is string => !!x))];
    if (authorIds.length) {
      const people = check(await db.from('profiles').select('id, full_name').in('id', authorIds)) as { id: string; full_name: string }[];
      authors = new Map(people.map((p) => [p.id, p.full_name]));
    }
  }

  const now = Date.now();
  return rows.map((p) => {
    const feed = feeds.find((f) => f.id === p.feed_id);
    const canManage = !!feed && canManageOffice(req, feed.office_id);
    return {
      id: p.id,
      feed: feed ? { id: feed.id, slug: feed.slug, name: feed.name } : null,
      title: p.title,
      body: p.body,
      category: p.category,
      audience: p.audience,
      audience_purok_id: p.audience_purok_id,
      audience_program_id: p.audience_program_id,
      audience_label: labelFor(p),
      for_all_barangay: p.for_all_barangay,
      is_pinned: p.is_pinned,
      is_emergency: p.is_emergency,
      comments_enabled: p.comments_enabled,
      publish_at: p.publish_at,
      expires_at: p.expires_at,
      edited_at: p.edited_at,
      comment_count: commentCounts.get(p.id) ?? 0,
      attachments: attachments
        .filter((a) => a.post_id === p.id)
        .map((a) => ({
          id: a.id,
          file_name: a.file_name,
          mime_type: a.mime_type,
          size_bytes: a.size_bytes,
          url: urlFor.get(a.file_path) ?? null,
        })),
      can_manage: canManage,
      ...(opts.admin
        ? {
            author_name: p.author_id ? (authors.get(p.author_id) ?? null) : null,
            state: p.deleted_at
              ? 'removed'
              : Date.parse(p.publish_at) > now
                ? 'scheduled'
                : p.expires_at && Date.parse(p.expires_at) <= now
                  ? 'expired'
                  : 'live',
            deleted_at: p.deleted_at,
            delete_reason: p.delete_reason,
          }
        : {}),
    };
  });
}

async function canView(postId: string, viewer: string | null): Promise<boolean> {
  const { data, error } = await db.rpc('post_visible_by_id', { target_post: postId, viewer });
  if (error) throw new HttpError(500, 'Database error.');
  return data === true;
}

async function getPost(id: string): Promise<PostRow | null> {
  return check(await db.from('posts').select('*').eq('id', id).maybeSingle()) as PostRow | null;
}

async function assertCanManagePost(req: Request, post: PostRow) {
  const feed = (await loadFeeds()).find((f) => f.id === post.feed_id);
  // Emergency alerts are sent from the Alerts page by any barangay admin.
  if (feed && post.is_emergency && hasRole(req, ...EMERGENCY)) return feed;
  if (!feed || !canManageOffice(req, feed.office_id)) throw forbidden('Only this feed\'s admin can do this.');
  return feed;
}

// ---------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------
postsRouter.get('/feeds', optionalAuth, async (req, res) => {
  const feeds = await loadFeeds();
  res.json(
    feeds.map((f) => ({
      id: f.id,
      name: f.name,
      slug: f.slug,
      is_barangay_wide: f.is_barangay_wide,
      can_post: !!req.auth?.profile && canManageOffice(req, f.office_id),
    })),
  );
});

const listSchema = z.object({
  scope: z.string().regex(/^[a-z0-9-]{1,40}$/).default('home'),
  category: z.enum(['announcement', 'event', 'advisory', 'emergency']).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
});

postsRouter.get('/posts', optionalAuth, async (req, res) => {
  const { scope, category, before } = parse(listSchema, req.query);
  const viewer = req.auth?.profile ? req.auth.userId : null;
  const pageSize = 15;
  const call = (pinned: boolean, limit: number) =>
    db.rpc('feed_posts', {
      viewer,
      scope,
      category_filter: category ?? null,
      before_ts: pinned ? null : (before ?? null),
      max_rows: limit,
      pinned,
    });

  const [pinnedRes, pageRes] = await Promise.all([
    before ? Promise.resolve({ data: [], error: null }) : call(true, 10),
    call(false, pageSize + 1),
  ]);
  const pinned = check(pinnedRes) as PostRow[];
  const page = check(pageRes) as PostRow[];
  const hasMore = page.length > pageSize;
  const posts = page.slice(0, pageSize);
  res.json({
    pinned: await present(req, pinned),
    posts: await present(req, posts),
    next_before: hasMore ? posts[posts.length - 1]!.publish_at : null,
  });
});

const idParam = z.object({ id: z.uuid() });

postsRouter.get('/posts/:id', optionalAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const viewer = req.auth?.profile ? req.auth.userId : null;
  if (!(await canView(id, viewer))) throw notFound('This post is not available.');
  const post = await getPost(id);
  if (!post) throw notFound('This post is not available.');
  const [presented] = await present(req, [post]);

  type CommentRow = { id: string; user_id: string; body: string; created_at: string; profiles: { full_name: string } | null };
  let comments: unknown[] = [];
  if (viewer) {
    const rows = check(
      await db
        .from('comments')
        .select('id, user_id, body, created_at, profiles!comments_user_id_fkey(full_name)')
        .eq('post_id', id)
        .is('deleted_at', null)
        .order('created_at')
        .limit(300),
    ) as unknown as CommentRow[];
    const moderator = presented!.can_manage;
    comments = rows.map((c) => ({
      id: c.id,
      body: c.body,
      created_at: c.created_at,
      author_name: c.profiles?.full_name ?? 'Resident',
      is_mine: c.user_id === viewer,
      can_delete: c.user_id === viewer || moderator,
    }));
  }
  const canComment =
    !!viewer && req.auth?.profile?.status === 'verified' && post.comments_enabled && !post.deleted_at;
  res.json({ post: presented, comments, can_comment: canComment });
});

// ---------------------------------------------------------------------
// Writing (feed admins only, checked here and not just in the interface)
// ---------------------------------------------------------------------
const bool = z.preprocess((v) => v === true || v === 'true' || v === 'on', z.boolean());
const blank = (v: unknown) => (v === '' || v === undefined || v === null ? undefined : v);
const optionalDateTime = z.preprocess(blank, z.iso.datetime({ offset: true }).optional());
const optionalUuid = z.preprocess(blank, z.uuid().optional());

const postSchema = z
  .object({
    feed_id: z.uuid(),
    title: z.string().trim().min(3).max(150),
    body: z.string().trim().min(1).max(10000),
    category: z.enum(['announcement', 'event', 'advisory', 'emergency']),
    audience: z.enum(['public', 'residents', 'officials', 'youth', 'parents', 'seniors', 'purok', 'program']),
    audience_purok_id: optionalUuid,
    audience_program_id: optionalUuid,
    for_all_barangay: bool.default(false),
    is_pinned: bool.default(false),
    comments_enabled: bool.default(true),
    publish_at: optionalDateTime,
    expires_at: optionalDateTime,
    remove_attachments: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.audience === 'purok' && !v.audience_purok_id) ctx.addIssue({ code: 'custom', message: 'Choose the purok', path: ['audience_purok_id'] });
    if (v.audience === 'program' && !v.audience_program_id) ctx.addIssue({ code: 'custom', message: 'Choose the program', path: ['audience_program_id'] });
    const start = v.publish_at ? Date.parse(v.publish_at) : Date.now();
    if (v.expires_at && Date.parse(v.expires_at) <= start) {
      ctx.addIssue({ code: 'custom', message: 'The expiry must be after the post goes live', path: ['expires_at'] });
    }
  });

type PostInput = z.infer<typeof postSchema>;

function toRow(input: PostInput, feed: Feed) {
  return {
    feed_id: feed.id,
    title: input.title,
    body: input.body,
    category: input.category,
    audience: input.audience,
    audience_purok_id: input.audience === 'purok' ? input.audience_purok_id : null,
    audience_program_id: input.audience === 'program' ? input.audience_program_id : null,
    for_all_barangay: feed.is_barangay_wide ? false : input.for_all_barangay,
    is_pinned: input.is_pinned,
    comments_enabled: input.comments_enabled,
    expires_at: input.expires_at ?? null,
  };
}

/** Posts go live now or later, never backdated (that would reorder the feed). */
function liveTime(requested: string | undefined): string {
  const now = Date.now();
  return requested && Date.parse(requested) > now ? requested : new Date(now).toISOString();
}

async function resolveFeed(req: Request, feedId: string): Promise<Feed> {
  const feed = (await loadFeeds()).find((f) => f.id === feedId);
  if (!feed) throw badRequest('Choose a feed.');
  if (!canManageOffice(req, feed.office_id)) throw forbidden('You can only post to your own office\'s feed.');
  return feed;
}

/** Validates and stores new files; returns rows to insert. Cleans up if anything fails. */
async function storeFiles(postId: string, files: Express.Multer.File[], startOrder: number): Promise<Omit<AttachmentRow, 'id'>[]> {
  const stored: Omit<AttachmentRow, 'id'>[] = [];
  try {
    for (const [i, file] of files.entries()) {
      const kind = sniffAttachment(file.buffer);
      if (!kind) throw badRequest(`"${file.originalname}" is not a JPG, PNG, WebP or PDF file.`);
      const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const path = `${postId}/${randomUUID()}.${kind.ext}`;
      const { error } = await db.storage.from(BUCKET).upload(path, file.buffer, { contentType: kind.mime });
      if (error) throw new HttpError(500, 'Could not save an attachment. Please try again.');
      stored.push({
        post_id: postId,
        file_path: path,
        file_name: cleanFileName(original, kind.ext),
        mime_type: kind.mime,
        size_bytes: file.size,
        sort_order: startOrder + i,
      });
    }
    return stored;
  } catch (err) {
    if (stored.length) await db.storage.from(BUCKET).remove(stored.map((s) => s.file_path));
    throw err;
  }
}

postsRouter.post('/posts', requireAuth, requireProfile, attachmentUpload.array('attachments', MAX_ATTACHMENTS), async (req, res) => {
  const input = parse(postSchema, req.body);
  const feed = await resolveFeed(req, input.feed_id);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];

  const id = randomUUID();
  const attachments = await storeFiles(id, files, 0);
  try {
    check(
      await db.from('posts').insert({
        id,
        ...toRow(input, feed),
        author_id: req.auth!.userId,
        publish_at: liveTime(input.publish_at),
      }),
    );
    if (attachments.length) check(await db.from('post_attachments').insert(attachments));
  } catch (err) {
    if (attachments.length) await db.storage.from(BUCKET).remove(attachments.map((a) => a.file_path));
    await db.from('posts').delete().eq('id', id);
    throw err;
  }
  await audit(req, 'post.created', { type: 'post', id }, { feed: feed.slug, title: input.title, audience: input.audience });
  const [presented] = await present(req, [(await getPost(id))!], { admin: true });
  res.status(201).json(presented);
});

/**
 * Adds more photos or files to a post. The editor sends big sets in small
 * batches (hosting limits one upload to about 4.5 MB), so this only appends.
 */
postsRouter.post('/posts/:id/attachments', requireAuth, requireProfile, attachmentUpload.array('attachments', MAX_ATTACHMENTS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const post = await getPost(id);
  if (!post || post.deleted_at) throw notFound('Post not found.');
  await assertCanManagePost(req, post);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Choose the files to add.');
  const existing = check(await db.from('post_attachments').select('sort_order').eq('post_id', id).order('sort_order')) as { sort_order: number }[];
  if (existing.length + files.length > MAX_ATTACHMENTS) throw badRequest(`A post can have at most ${MAX_ATTACHMENTS} attachments.`);
  const added = await storeFiles(id, files, (existing.at(-1)?.sort_order ?? -1) + 1);
  try {
    check(await db.from('post_attachments').insert(added));
  } catch (err) {
    await db.storage.from(BUCKET).remove(added.map((a) => a.file_path));
    throw err;
  }
  res.status(201).json({ added: added.length });
});

postsRouter.patch('/posts/:id', requireAuth, requireProfile, attachmentUpload.array('attachments', MAX_ATTACHMENTS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const post = await getPost(id);
  if (!post || post.deleted_at) throw notFound('Post not found.');
  await assertCanManagePost(req, post);
  const input = parse(postSchema, req.body);
  const feed = await resolveFeed(req, input.feed_id);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];

  const existing = check(await db.from('post_attachments').select('*').eq('post_id', id).order('sort_order')) as AttachmentRow[];
  const removeIds = new Set((input.remove_attachments ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  const kept = existing.filter((a) => !removeIds.has(a.id));
  if (kept.length + files.length > MAX_ATTACHMENTS) throw badRequest(`A post can have at most ${MAX_ATTACHMENTS} attachments.`);

  // Edit history: keep the post as it was before this edit.
  check(
    await db.from('post_revisions').insert({
      post_id: id,
      editor_id: req.auth!.userId,
      snapshot: { ...post, attachments: existing.map((a) => a.file_name) },
    }),
  );

  const added = await storeFiles(id, files, (kept.at(-1)?.sort_order ?? -1) + 1);
  try {
    check(
      await db
        .from('posts')
        .update({
          ...toRow(input, feed),
          // A scheduled post can be moved; a live post keeps its original time.
          publish_at: Date.parse(post.publish_at) > Date.now() ? liveTime(input.publish_at) : post.publish_at,
          edited_at: new Date().toISOString(),
        })
        .eq('id', id),
    );
    if (added.length) check(await db.from('post_attachments').insert(added));
  } catch (err) {
    if (added.length) await db.storage.from(BUCKET).remove(added.map((a) => a.file_path));
    throw err;
  }
  const removed = existing.filter((a) => removeIds.has(a.id));
  if (removed.length) {
    check(await db.from('post_attachments').delete().in('id', removed.map((a) => a.id)));
    await db.storage.from(BUCKET).remove(removed.map((a) => a.file_path));
  }

  await audit(req, 'post.edited', { type: 'post', id }, { title: input.title, removed_attachments: removed.length, added_attachments: added.length });
  const [presented] = await present(req, [(await getPost(id))!], { admin: true });
  res.json(presented);
});

/** Soft delete: the post disappears for everyone but stays for the Super Admin to check. */
postsRouter.delete('/posts/:id', requireAuth, requireProfile, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body ?? {});
  const post = await getPost(id);
  if (!post || post.deleted_at) throw notFound('Post not found.');
  await assertCanManagePost(req, post);
  check(
    await db
      .from('posts')
      .update({ deleted_at: new Date().toISOString(), deleted_by: req.auth!.userId, delete_reason: reason || null, is_pinned: false })
      .eq('id', id),
  );
  await audit(req, 'post.removed', { type: 'post', id }, { title: post.title, reason: reason ?? null });
  res.json({ ok: true });
});

postsRouter.post('/posts/:id/restore', requireAuth, requireProfile, requireRole('super_admin'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(
    await db
      .from('posts')
      .update({ deleted_at: null, deleted_by: null, delete_reason: null })
      .eq('id', id)
      .not('deleted_at', 'is', null)
      .select('id, title')
      .maybeSingle(),
  ) as { title: string } | null;
  if (!row) throw notFound('Removed post not found.');
  await audit(req, 'post.restored', { type: 'post', id }, { title: row.title });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Admin lists: own feeds' posts including scheduled and expired;
// removed posts for the Super Admin.
// ---------------------------------------------------------------------
postsRouter.get('/manage/posts', requireAuth, requireProfile, async (req, res) => {
  const { feed_id, removed } = parse(
    z.object({ feed_id: z.uuid().optional(), removed: z.enum(['true', 'false']).optional() }),
    req.query,
  );
  const feeds = (await loadFeeds()).filter((f) => canManageOffice(req, f.office_id));
  if (!feeds.length) throw forbidden();
  const wantRemoved = removed === 'true';
  if (wantRemoved && !hasRole(req, 'super_admin')) throw forbidden('Only the Super Admin can see removed posts.');

  let query = db
    .from('posts')
    .select('*')
    .in('feed_id', feed_id ? feeds.filter((f) => f.id === feed_id).map((f) => f.id) : feeds.map((f) => f.id))
    .order('created_at', { ascending: false })
    .limit(100);
  query = wantRemoved ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
  const rows = check(await query) as PostRow[];
  res.json(await present(req, rows, { admin: true }));
});

postsRouter.get('/manage/posts/:id/revisions', requireAuth, requireProfile, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const post = await getPost(id);
  if (!post) throw notFound('Post not found.');
  await assertCanManagePost(req, post);
  type Rev = { id: string; created_at: string; snapshot: Record<string, unknown>; profiles: { full_name: string } | null };
  const rows = check(
    await db
      .from('post_revisions')
      .select('id, created_at, snapshot, profiles!post_revisions_editor_id_fkey(full_name)')
      .eq('post_id', id)
      .order('created_at', { ascending: false }),
  ) as unknown as Rev[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      saved_at: r.created_at,
      edited_by: r.profiles?.full_name ?? null,
      title: r.snapshot.title,
      body: r.snapshot.body,
      category: r.snapshot.category,
      audience: r.snapshot.audience,
      attachments: r.snapshot.attachments ?? [],
    })),
  );
});

// ---------------------------------------------------------------------
// Comments: verified residents and officials, where the admin allows it
// ---------------------------------------------------------------------
const commentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
  message: { error: 'You are commenting too fast. Please wait a few minutes.' },
});

postsRouter.post('/posts/:id/comments', requireAuth, requireProfile, commentLimiter, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
  if (req.auth!.profile!.status !== 'verified') throw forbidden('Only verified residents can comment.');
  if (!(await canView(id, req.auth!.userId))) throw notFound('This post is not available.');
  const post = await getPost(id);
  if (!post || post.deleted_at) throw notFound('This post is not available.');
  if (!post.comments_enabled) throw forbidden('Comments are turned off for this post.');
  const row = check(
    await db.from('comments').insert({ post_id: id, user_id: req.auth!.userId, body }).select('id, created_at').single(),
  ) as { id: string; created_at: string };
  res.status(201).json({
    id: row.id,
    body,
    created_at: row.created_at,
    author_name: req.auth!.profile!.full_name,
    is_mine: true,
    can_delete: true,
  });
});

postsRouter.delete('/comments/:id', requireAuth, requireProfile, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const comment = check(
    await db.from('comments').select('id, post_id, user_id, body').eq('id', id).is('deleted_at', null).maybeSingle(),
  ) as { id: string; post_id: string; user_id: string; body: string } | null;
  if (!comment) throw notFound('Comment not found.');
  const own = comment.user_id === req.auth!.userId;
  if (!own) {
    const post = await getPost(comment.post_id);
    if (!post) throw notFound('Comment not found.');
    await assertCanManagePost(req, post);
  }
  check(await db.from('comments').update({ deleted_at: new Date().toISOString(), deleted_by: req.auth!.userId }).eq('id', id));
  if (!own) {
    await audit(req, 'comment.removed', { type: 'comment', id }, { post_id: comment.post_id, author_id: comment.user_id, body: comment.body });
  }
  res.json({ ok: true });
});
