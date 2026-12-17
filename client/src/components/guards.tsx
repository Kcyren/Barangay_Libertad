import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import type { RoleName } from '../lib/types';
import { Spinner } from './ui';

/** Logged in. Sends people without a profile (or rejected) to the profile form. */
export function RequireAuth({ children, allowOnboarding = false }: { children: ReactNode; allowOnboarding?: boolean }) {
  const { session, me, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!me) return <Spinner />;
  if (!allowOnboarding && !me.profile) return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}

/** The interface hides admin screens; the API enforces the same rules. */
export function RequireRole({ roles, children }: { roles: RoleName[]; children: ReactNode }) {
  const { hasRole } = useAuth();
  if (!hasRole(...roles)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function RequireAnyAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}
