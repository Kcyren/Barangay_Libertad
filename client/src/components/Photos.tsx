import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { fitPhoto } from '../lib/image';
import { SaverImage } from './SaverImage';

/** Things that can carry pictures (announcements and alerts use post attachments). */
export type PhotoOwner = 'event' | 'volunteer' | 'assembly' | 'project' | 'job' | 'program';
export type Photo = { id: string; url: string };

export const MAX_PHOTOS = 20;
// Hosting accepts about 4.5 MB per upload, so pictures go up in batches below this size.
const BATCH_BYTES = 3.5 * 1024 * 1024;

/** Shrinks pictures on the device and sends them in small batches. */
export async function uploadPhotos(path: string, field: string, files: File[], onProgress?: (text: string) => void) {
  if (!files.length) return;
  onProgress?.('Preparing pictures…');
  const ready: { blob: Blob; name: string }[] = [];
  for (const f of files) ready.push({ blob: await fitPhoto(f), name: f.name.replace(/\.[^.]+$/, '') + '.jpg' });
  const batches: (typeof ready)[] = [];
  for (const item of ready) {
    const last = batches.at(-1);
    if (last && last.reduce((n, x) => n + x.blob.size, 0) + item.blob.size <= BATCH_BYTES) last.push(item);
    else batches.push([item]);
  }
  for (let i = 0; i < batches.length; i++) {
    onProgress?.(batches.length > 1 ? `Uploading pictures ${i + 1} of ${batches.length}…` : 'Uploading pictures…');
    const form = new FormData();
    for (const item of batches[i]!) form.append(field, item.blob, item.name);
    await api(path, { method: 'POST', form });
  }
  onProgress?.('');
}

export const uploadContentPhotos = (type: PhotoOwner, id: string, files: File[], onProgress?: (text: string) => void) =>
  uploadPhotos(`/manage/photos/${type}/${id}`, 'photos', files, onProgress);

/** "Add pictures" button with previews, for a form that is not saved yet. */
export function PhotoPicker({ files, onChange, max = MAX_PHOTOS, label = 'Pictures (optional)' }: { files: File[]; onChange: (files: File[]) => void; max?: number; label?: string }) {
  const [error, setError] = useState('');
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  function add(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !/^image\/(jpeg|png|webp)$/.test(f.type));
    if (bad) return setError(`"${bad.name}" is not a JPG, PNG or WebP picture.`);
    if (files.length + incoming.length > max) return setError(`At most ${max} pictures.`);
    setError('');
    onChange([...files, ...incoming]);
  }
  return (
    <div>
      <p className="field-label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {previews.map((u, i) => (
          <div key={u} className="relative h-20 w-20 overflow-hidden rounded-lg border border-line">
            <img src={u} alt="" className="h-full w-full object-cover" />
            <button type="button" aria-label="Remove picture" className="absolute right-0.5 top-0.5 rounded-full bg-black/60 px-1.5 text-xs font-bold text-white" onClick={() => onChange(files.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {files.length < max && (
          <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line text-center text-xs font-semibold text-muted hover:border-brand hover:text-brand">
            <span className="text-2xl leading-none">+</span>
            Add pictures
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">Up to {max}. Pictures are made smaller on your device before upload.</p>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}

/** Loads pictures for a list of items in one request. */
export function usePhotos(type: PhotoOwner, ids: string[]) {
  const key = ids.join(',');
  const [map, setMap] = useState<Record<string, Photo[]>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    api<Record<string, Photo[]>>(`/photos?type=${type}&ids=${encodeURIComponent(key)}`)
      .then((m) => alive && setMap(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [type, key, tick]);
  return { photos: map, reload: () => setTick((t) => t + 1) };
}

/** Pictures in a simple grid; tap one to open it full size. */
export function PhotoGallery({ photos, alt = 'Picture' }: { photos?: Photo[]; alt?: string }) {
  if (!photos?.length) return null;
  if (photos.length === 1) return <SaverImage src={photos[0]!.url} href={photos[0]!.url} alt={alt} className="max-h-96 w-full rounded-lg object-cover" />;
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      {photos.map((p) => (
        <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-lg bg-canvas">
          <img src={p.url} alt={alt} loading="lazy" className="h-full w-full object-cover" />
        </a>
      ))}
    </div>
  );
}

/** For staff lists: see, add and remove the pictures of a saved item. */
export function ManagePhotos({ type, id, photos, onChange }: { type: PhotoOwner; id: string; photos?: Photo[]; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const list = photos ?? [];
  async function add(fl: FileList | null) {
    if (!fl?.length) return;
    const files = Array.from(fl);
    if (list.length + files.length > MAX_PHOTOS) return setError(`At most ${MAX_PHOTOS} pictures.`);
    setError('');
    try {
      await uploadContentPhotos(type, id, files, setBusy);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy('');
    onChange();
  }
  async function remove(p: Photo) {
    if (!window.confirm('Remove this picture?')) return;
    await api(`/manage/photos/${p.id}`, { method: 'DELETE' }).catch((e) => setError(errorMessage(e)));
    onChange();
  }
  if (!open) return <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Pictures ({list.length})</button>;
  return (
    <div className="w-full space-y-2 rounded-lg border border-line p-2">
      <div className="flex flex-wrap gap-2">
        {list.map((p) => (
          <div key={p.id} className="relative h-20 w-20 overflow-hidden rounded-lg border border-line">
            <img src={p.url} alt="" className="h-full w-full object-cover" />
            <button type="button" aria-label="Remove picture" className="absolute right-0.5 top-0.5 rounded-full bg-black/60 px-1.5 text-xs font-bold text-white" onClick={() => remove(p)}>×</button>
          </div>
        ))}
        {list.length < MAX_PHOTOS && (
          <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line text-center text-xs font-semibold text-muted hover:border-brand hover:text-brand">
            <span className="text-2xl leading-none">+</span>
            Add
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!busy} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>
      {busy && <p className="text-sm text-muted">{busy}</p>}
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>Done</button>
    </div>
  );
}
