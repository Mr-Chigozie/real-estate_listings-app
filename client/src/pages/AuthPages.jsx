import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useSettings } from '../settings.jsx';
import { ErrorText } from '../components/ui.jsx';

function safeNext(params) {
  const next = params.get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      await login(f.get('email'), f.get('password'));
      navigate(safeNext(params) || '/dashboard');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-box card pad">
      <h1>Sign in</h1>
      <form className="form" onSubmit={submit}>
        <label>Email<input type="email" name="email" required autoComplete="email" /></label>
        <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
        <ErrorText error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p><Link to="/forgot-password">Forgot your password?</Link></p>
      <p>New here? <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`}>Create an account</Link></p>
    </div>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [role, setRole] = useState(['agent', 'landlord'].includes(params.get('role')) ? params.get('role') : 'seeker');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { features } = useSettings();

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await register({ ...f, role, businessName: f.businessName || undefined });
      navigate(safeNext(params) || (features.onboarding ? '/welcome' : '/'));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (!features.registrations) {
    return (
      <div className="auth-box card pad">
        <h1>Sign-ups are paused</h1>
        <p>We’re not accepting new accounts at the moment. Please check back soon.</p>
        <p>Already have an account? <Link to="/login">Sign in</Link></p>
      </div>
    );
  }

  return (
    <div className="auth-box card pad">
      <h1>Create an account</h1>
      <div className="segmented" role="radiogroup" aria-label="I am">
        {[['seeker', 'Looking for a home'], ['agent', "I'm an agent"], ['landlord', "I'm a landlord"]].map(([value, label]) => (
          <button type="button" key={value} role="radio" aria-checked={role === value}
            className={role === value ? 'active' : ''} onClick={() => setRole(value)}>
            {label}
          </button>
        ))}
      </div>
      <form className="form" onSubmit={submit}>
        <label>Full name<input name="name" required minLength={2} autoComplete="name" /></label>
        {role === 'agent' && <label>Business name (optional)<input name="businessName" /></label>}
        <label>Email<input type="email" name="email" required autoComplete="email" /></label>
        <label>Phone number<input name="phone" required placeholder="08031234567" autoComplete="tel" /></label>
        <label>Password<input type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
        <label className="check">
          <input type="checkbox" required />
          <span>
            I agree to the <Link to="/terms" target="_blank">Terms of Use</Link> and{' '}
            <Link to="/privacy" target="_blank">Privacy Policy</Link>
          </span>
        </label>
        {role !== 'seeker' && (
          <p className="fine">
            After signing up you'll verify your identity. Your listings go live once that check is approved.
          </p>
        )}
        <ErrorText error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      <p>Already have an account? <Link to="/login">Sign in</Link></p>
    </div>
  );
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email: new FormData(e.currentTarget).get('email') } });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-box card pad">
      <h1>Reset your password</h1>
      {sent ? (
        <p>
          If an account exists for that email, we've sent a reset link. It expires in 1 hour.
          Check your spam folder if you don't see it.
        </p>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>Email<input type="email" name="email" required autoComplete="email" /></label>
          <ErrorText error={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
      <p><Link to="/login">Back to sign in</Link></p>
    </div>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('confirm')) return setError('The two passwords do not match');
    setBusy(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password: f.get('password') } });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-box card pad">
      <h1>Choose a new password</h1>
      {done ? (
        <>
          <p>Your password has been changed, and you've been signed out on every device.</p>
          <Link className="btn btn-primary" to="/login">Sign in</Link>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>New password<input type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
          <label>Confirm new password<input type="password" name="confirm" required minLength={8} autoComplete="new-password" /></label>
          <ErrorText error={error} />
          <button className="btn btn-primary" disabled={busy || !token}>{busy ? 'Saving…' : 'Change password'}</button>
          {!token && <p className="fine">This link is incomplete. <Link to="/forgot-password">Request a new one</Link>.</p>}
        </form>
      )}
    </div>
  );
}
