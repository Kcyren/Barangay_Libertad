import type { NextFunction, Request, Response } from 'express';
import { db } from '../supabase.js';
import { notFound } from './errors.js';

let cache: { at: number; flags: Record<string, boolean> } | null = null;

/** Optional modules the Super Admin can switch off. Cached for 30 seconds. */
export async function featureFlags(): Promise<Record<string, boolean>> {
  if (cache && Date.now() - cache.at < 30_000) return cache.flags;
  const { data, error } = await db.from('feature_flags').select('module_name, is_enabled');
  // Before the Phase 5 migration runs, treat every module as on.
  const flags: Record<string, boolean> = {};
  if (!error) for (const f of (data ?? []) as { module_name: string; is_enabled: boolean }[]) flags[f.module_name] = f.is_enabled;
  cache = { at: Date.now(), flags };
  return flags;
}

export function clearFeatureCache() {
  cache = null;
}

export async function isEnabled(name: string) {
  return (await featureFlags())[name] !== false;
}

export function requireFeature(name: string) {
  return async (_req: Request, _res: Response, next: NextFunction) => {
    if (!(await isEnabled(name))) throw notFound('This feature is turned off for this barangay.');
    next();
  };
}
