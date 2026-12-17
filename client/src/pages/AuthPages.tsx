import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { Alert } from '../components/ui';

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

function GoogleButton() {
  const [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="btn-secondary w-full"
        onClick={async () => {
          const { error: err } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: window.location.origin },
          });
          if (err) setError(err.message);
        }}
      >
        Continue with Google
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
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) {
      setError(friendly(err.message));
      return;
    }
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from ?? '/', { replace: true });
  }

  return (
    <AuthCard title="Log in">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div>
          <label htmlFor="email" className="field-label">Email</label>
          <input id="email" type="email" autoComplete="email" required className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="password" className="field-label">Password</label>
          <input id="password" type="password" autoComplete="current-password" required className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <div className="my-4 text-center text-sm text-muted">or</div>
      <GoogleButton />
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <Link to="/forgot-password" className="font-medium text-brand underline">Forgot password?</Link>
        <Link to="/signup" className="font-medium text-brand underline">Create an account</Link>
      </div>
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
      <div className="my-4 text-center text-sm text-muted">or</div>
      <GoogleButton />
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
