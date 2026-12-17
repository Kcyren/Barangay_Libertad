import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-lg px-3 font-medium whitespace-nowrap ${
    isActive ? 'bg-brand-soft text-brand' : 'text-ink hover:bg-brand-soft'
  }`;

export function Layout() {
  const { session, me, isAdmin, signOut, bootstrap } = useAuth();
  const navigate = useNavigate();
  const name = bootstrap?.settings.barangay_name ?? 'Barangay';

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2 font-bold text-brand">
            <img src="/favicon.svg" alt="" width={32} height={32} />
            <span className="text-lg">{name}</span>
          </NavLink>
          {session ? (
            <button
              className="btn-secondary"
              onClick={async () => {
                await signOut();
                navigate('/login');
              }}
            >
              Log out
            </button>
          ) : (
            <NavLink to="/login" className="btn-primary">
              Log in
            </NavLink>
          )}
        </div>
        <nav aria-label="Main" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 pb-2">
          <NavLink to="/" end className={linkClass}>
            Home
          </NavLink>
          <NavLink to="/officials" className={linkClass}>
            Officials
          </NavLink>
          {me?.profile && (
            <NavLink to="/settings" className={linkClass}>
              Settings
            </NavLink>
          )}
          {isAdmin && (
            <NavLink to="/admin" className={linkClass}>
              Admin
            </NavLink>
          )}
        </nav>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-6">
        <Outlet />
      </main>
      <footer className="mx-auto max-w-5xl px-4 pb-8 text-sm text-muted">
        <NavLink to="/privacy" className="underline">
          Privacy notice
        </NavLink>{' '}
        ·{' '}
        <NavLink to="/rules" className="underline">
          Community rules
        </NavLink>
      </footer>
    </div>
  );
}
