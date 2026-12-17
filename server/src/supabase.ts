import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

// Service-role client: bypasses RLS, so every route must check access first.
export const db = createClient(env.supabaseUrl, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const BUCKET_ID_DOCS = 'id-documents';
export const BUCKET_OFFICIAL_PHOTOS = 'official-photos';

export function publicPhotoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return db.storage.from(BUCKET_OFFICIAL_PHOTOS).getPublicUrl(path).data.publicUrl;
}
