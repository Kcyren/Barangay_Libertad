import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';

/** Optional modules the Super Admin can switch off. */
export function useFeature() {
  const { bootstrap } = useAuth();
  const features = bootstrap?.features;
  return useCallback((name: string) => features?.[name] !== false, [features]);
}
