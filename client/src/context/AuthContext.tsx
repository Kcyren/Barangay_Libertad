import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';
import type { Bootstrap, Me, Preferences, RoleName } from '../lib/types';

const LOCAL_PREFS = 'brgy.preferences';

interface AuthState {
  session: Session | null;
  me: Me | null;
  bootstrap: Bootstrap | null;
  loading: boolean;
  /** True after the user opened a password reset link. */
  recovering: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  hasRole: (...roles: RoleName[]) => boolean;
  isAdmin: boolean;
  /** An office login (System Administrator, Punong Barangay account...): not a resident, no personal details. */
  isOffice: boolean;
  applyPreferences: (prefs: Partial<Preferences>) => void;
}

const AuthContext = createContext<AuthState | null>(null);

function applyToDocument(prefs: Partial<Preferences>) {
  const root = document.documentElement;
  root.dataset.textSize = prefs.text_size ?? 'normal';
  root.dataset.contrast = prefs.high_contrast ? 'high' : 'normal';
  root.dataset.dataSaver = prefs.data_saver ? 'on' : 'off';
  root.dataset.theme = localStorage.getItem('brgy-theme') === 'dark' ? 'dark' : 'light';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);

  const applyPreferences = useCallback((prefs: Partial<Preferences>) => {
    applyToDocument(prefs);
    localStorage.setItem(LOCAL_PREFS, JSON.stringify(prefs));
  }, []);

  const loadMe = useCallback(async (s: Session | null) => {
    if (!s) {
      setMe(null);
      return;
    }
    try {
      const data = await api<Me>('/me');
      setMe(data);
      if (data.preferences) applyPreferences(data.preferences);
    } catch {
      setMe(null);
    }
  }, [applyPreferences]);

  useEffect(() => {
    try {
      applyToDocument(JSON.parse(localStorage.getItem(LOCAL_PREFS) ?? '{}'));
    } catch {
      /* ignore bad saved preferences */
    }
    api<Bootstrap>('/public/bootstrap').then(setBootstrap).catch(() => setBootstrap(null));

    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadMe(data.session);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Sign-in history (the server ignores repeats within 30 minutes).
      if (event === 'SIGNED_IN' && s) setTimeout(() => void api('/me/sessions', { method: 'POST' }).catch(() => undefined), 0);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer: calling Supabase inside this callback can deadlock the auth client.
        setTimeout(() => void loadMe(s), 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadMe]);

  const value = useMemo<AuthState>(() => {
    const roles = me?.roles ?? [];
    // Only the roles a person actually holds. The System Administrator does technical work only.
    const hasRole = (...wanted: RoleName[]) => wanted.some((r) => roles.includes(r));
    return {
      session,
      me,
      bootstrap,
      loading,
      recovering,
      refresh: async () => {
        const { data } = await supabase.auth.getSession();
        await loadMe(data.session);
      },
      signOut: async () => {
        await supabase.auth.signOut();
        setRecovering(false);
        setMe(null);
      },
      hasRole,
      isAdmin: roles.length > 0,
      isOffice: !!me?.office_account,
      applyPreferences,
    };
  }, [session, me, bootstrap, loading, recovering, loadMe, applyPreferences]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
