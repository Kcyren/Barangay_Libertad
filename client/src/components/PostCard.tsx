import { Fragment } from 'react';
import { Link } from 'react-router';
import { CATEGORY_LABELS, type Post, type PostCategory } from '../lib/types';
import { fileSize, formatDateTime, timeAgo } from '../lib/age';

const categoryStyle: Record<PostCategory, string> = {
  announcement: 'bg-brand-soft text-brand',
  event: 'bg-ok-soft text-ok',
  advisory: 'bg-warn-soft text-warn',
  emergency: 'bg-danger text-white',
};

export function CategoryBadge({ category }: { category: PostCategory }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${categoryStyle[category]}`}>
      {CATEGORY_LABELS[category]}
    </span>
  );
}

/** Plain text with line breaks kept and web links made clickable. Never renders HTML. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  return (
    <p className="whitespace-pre-line break-words">
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="text-brand underline">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </p>
  );
}

export function Attachments({ post }: { post: Post }) {
  const images = post.attachments.filter((a) => a.mime_type.startsWith('image/') && a.url);
  const files = post.attachments.filter((a) => !a.mime_type.startsWith('image/'));
  if (!images.length && !files.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {images.map((a) => (
            <a key={a.id} href={a.url!} target="_blank" rel="noreferrer">
              <img src={a.url!} alt={a.file_name} loading="lazy" className="max-h-96 w-full rounded-lg border border-line bg-canvas object-cover" />
            </a>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((a) => (
            <li key={a.id}>
              <a href={a.url ?? '#'} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 hover:bg-brand-soft">
                <span aria-hidden className="rounded bg-danger-soft px-1.5 text-xs font-bold text-danger">PDF</span>
                <span className="font-medium underline">{a.file_name}</span>
                <span className="text-sm text-muted">({fileSize(a.size_bytes)})</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PostMeta({ post }: { post: Post }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
      <CategoryBadge category={post.category} />
      {post.is_pinned && <span className="font-semibold text-brand">📌 Pinned</span>}
      {post.feed && <span className="font-semibold text-ink">{post.feed.name}</span>}
      <span aria-hidden>·</span>
      <time dateTime={post.publish_at} title={formatDateTime(post.publish_at)}>{timeAgo(post.publish_at)}</time>
      {post.edited_at && <span>(edited)</span>}
      {post.audience_label && (
        <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-ink">👥 {post.audience_label}</span>
      )}
    </div>
  );
}

export function PostCard({ post }: { post: Post }) {
  return (
    <article className={`card ${post.category === 'emergency' ? 'border-2 border-danger' : ''}`} aria-labelledby={`post-${post.id}`}>
      <PostMeta post={post} />
      <h3 id={`post-${post.id}`} className="mt-2 text-lg font-bold">
        <Link to={`/posts/${post.id}`} className="hover:underline">{post.title}</Link>
      </h3>
      <div className="mt-1">
        <RichText text={post.body.length > 600 ? `${post.body.slice(0, 600)}…` : post.body} />
        {post.body.length > 600 && <Link to={`/posts/${post.id}`} className="text-sm font-semibold text-brand underline">Read more</Link>}
      </div>
      <Attachments post={post} />
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
        {post.comments_enabled ? (
          <Link to={`/posts/${post.id}#comments`} className="inline-flex min-h-11 items-center font-semibold text-brand">
            💬 {post.comment_count === 0 ? 'Comment' : `${post.comment_count} comment${post.comment_count === 1 ? '' : 's'}`}
          </Link>
        ) : (
          <span className="text-muted">Comments are off</span>
        )}
        {post.expires_at && <span className="text-muted">Until {formatDateTime(post.expires_at)}</span>}
        {post.can_manage && (
          <Link to={`/admin/posts/${post.id}/edit`} className="ml-auto inline-flex min-h-11 items-center font-semibold text-brand underline">
            Edit
          </Link>
        )}
      </div>
    </article>
  );
}
