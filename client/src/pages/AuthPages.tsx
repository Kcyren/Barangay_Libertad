import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { Alert } from '../components/ui';
import { api, errorMessage } from '../lib/api';

/** Sign in with an email, or a Resident ID number / application reference. */
export async function signInAny(login: string, password: string): Promise<string | null> {
  const value = login.trim();
  if (value.includes('@')) {
    const { error } = await supabase.auth.signInWithPassword({ email: value, password });
    return error ? friendly(error.message) : null;
  }
  try {
    const t = await api<{ access_token: string; refresh_token: string }>('/api/auth/id-login', { method: 'POST', json: { login: value, password } });
    const { error } = await supabase.auth.setSession(t);
    return error ? friendly(error.message) : null;
  } catch (e) {
    return errorMessage(e);
  }
}

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md">
      <div className="card">
        <h1 className="mb-4 text-2xl font-bold">{title}</h1>
        {children}
      </div>
    </div>
  );
}

function GoogleButton({ label = 'Continue with Google' }: { label?: string }) {
  const [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="btn-secondary w-full gap-3"
        onClick={async () => {
          const { error: err } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: window.location.origin },
          });
          if (err) setError(err.message);
        }}
      >
        <svg aria-hidden viewBox="0 0 48 48" className="h-5 w-5"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        {label}
      </button>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </>
  );
}

const friendly = (message: string) =>
  /invalid login credentials/i.test(message)
    ? 'Wrong email or password.'
    : /email not confirmed/i.test(message)
      ? 'Please confirm your email first. Check your inbox for the link.'
      : message;

export function LoginPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!loading && session) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const err = await signInAny(email, password);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from ?? '/', { replace: true });
  }

  return (
    <AuthCard title="Log in">
      <GoogleButton label="Log in with Google" />
      <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted"><span className="h-px flex-1 bg-line" />or use email or Resident ID<span className="h-px flex-1 bg-line" /></div>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div>
          <label htmlFor="email" className="field-label">Email or Resident ID no.</label>
          <input id="email" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required className="field-input" placeholder="you@gmail.com or 2026-00001" value={email} onChange={(e) => setEmail(e.target.value)} />
          <p className="mt-1 text-xs text-muted">Got your Resident ID at the hall? Sign in with your ID number (for example 2026-00001) and the password on your slip.</p>
        </div>
        <div>
          <label htmlFor="password" className="field-label">Password</label>
          <input id="password" type="password" autoComplete="current-password" required className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <Link to="/forgot-password" className="font-medium text-brand underline">Forgot password?</Link>
        <Link to="/signup" className="font-medium text-brand underline">Create an account</Link>
      </div>
      <p className="mt-4 rounded-xl bg-canvas p-3 text-sm text-muted">
        No account yet? You can also <Link to="/services/resident-id" className="font-semibold text-brand underline">apply for a Resident ID</Link>, no account needed. Once it is approved you are a verified resident and get your password at the hall. Forgot a password and have no email? Ask at the barangay hall.
      </p>
    </AuthCard>
  );
}

export function SignupPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  if (!loading && session) return <Navigate to="/onboarding" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Use at least 8 characters for your password.');
    if (password !== confirm) return setError('The passwords do not match.');
    setBusy(true);
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${window.location.origin}/onboarding` },
    });
    setBusy(false);
    if (err) return setError(err.message);
    if (data.session) navigate('/onboarding', { replace: true });
    else setSent(true);
  }

  if (sent) {
    return (
      <AuthCard title="Check your email">
        <p>We sent a confirmation link to <strong>{email}</strong>. Open it to continue setting up your account.</p>
        <p className="mt-3 text-sm text-muted">No email? Check your spam folder, or ask the barangay hall for help.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create an account">
      <p className="mb-4 text-sm text-muted">
        After this step you will fill in your profile and upload a valid ID. A Barangay Admin will verify your account.
      </p>
      <GoogleButton label="Sign up with Google" />
      <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted"><span className="h-px flex-1 bg-line" />or use email<span className="h-px flex-1 bg-line" /></div>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div>
          <label htmlFor="email" className="field-label">Email</label>
          <input id="email" type="email" autoComplete="email" required className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="password" className="field-label">Password (at least 8 characters)</label>
          <input id="password" type="password" autoComplete="new-password" required minLength={8} className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirm" className="field-label">Confirm password</label>
          <input id="confirm" type="password" autoComplete="new-password" required className="field-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      <p className="mt-5 text-sm">
        Already have an account? <Link to="/login" className="font-medium text-brand underline">Log in</Link>
      </p>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err) setError(err.message);
    else setDone(true);
  }

  return (
    <AuthCard title="Forgot password">
      {done ? (
        <p>If an account uses <strong>{email}</strong>, a reset link is on its way. Open it on this device.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <div>
            <label htmlFor="email" className="field-label">Email</label>
            <input id="email" type="email" autoComplete="email" required className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          <p className="text-sm text-muted">
            Lost access to your email? Visit the barangay hall with a valid ID and a Barangay Admin can help.
          </p>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The passwords do not match.');
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(err.message);
    navigate('/', { replace: true });
  }

  if (!loading && !session) {
    return (
      <AuthCard title="Reset link expired">
        <p>This link is no longer valid. <Link to="/forgot-password" className="text-brand underline">Request a new one</Link>.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Set a new password">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div>
          <label htmlFor="password" className="field-label">New password</label>
          <input id="password" type="password" autoComplete="new-password" required minLength={8} className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirm" className="field-label">Confirm new password</label>
          <input id="confirm" type="password" autoComplete="new-password" required className="field-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </AuthCard>
  );
}
