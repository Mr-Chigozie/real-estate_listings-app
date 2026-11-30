import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorText, Loading, Status } from '../components/ui.jsx';
import { formatDate } from '../format.js';

export default function Account() {
  const { user, setUser, isAdvertiser } = useAuth();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [idError, setIdError] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveProfile(e) {
    e.preventDefault();
    setError('');
    setSaved(false);
    try {
      const form = new FormData(e.currentTarget);
      const body = Object.fromEntries(form);
      if (isAdvertiser) body.whatsapp = form.has('whatsapp');
      const { user } = await api('/auth/me', { method: 'PATCH', body });
      setUser(user);
      setSaved(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitId(e) {
    e.preventDefault();
    setBusy(true);
    setIdError('');
    try {
      const { user } = await api('/auth/me/identity', { method: 'POST', form: new FormData(e.currentTarget) });
      setUser(user);
    } catch (err) {
      setIdError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <h1>Your account</h1>

      <section className="card pad">
        <h2>Identity verification <Status value={user.identity_status} /></h2>
        <p className="fine">
          We check a government ID to confirm you are who you say you are.
          {isAdvertiser && ' Your listings go live only after this check.'} We store only the last 4 digits of your ID
          number; the document is visible only to our verification team.
        </p>
        {user.identity_note && <div className="notice">Reviewer note: {user.identity_note}</div>}
        {['unverified', 'rejected'].includes(user.identity_status) && (
          <form className="form" onSubmit={submitId}>
            <div className="row">
              <label>ID type
                <select name="docType" required>
                  <option value="nin">NIN slip / card</option>
                  <option value="passport">International passport</option>
                  <option value="drivers_licence">Driver's licence</option>
                  <option value="voters_card">Voter's card</option>
                </select>
              </label>
              <label>ID number<input name="docNumber" required minLength={6} maxLength={30} /></label>
            </div>
            <label>Photo or scan of the ID<input type="file" name="document" required accept="image/jpeg,image/png,image/webp,application/pdf" /></label>
            <ErrorText error={idError} />
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Uploading…' : 'Submit for verification'}</button>
          </form>
        )}
        {user.identity_status === 'pending' && <p>Thanks. We're reviewing your document.</p>}
      </section>

      <section className="card pad">
        <h2>Profile</h2>
        <form className="form" onSubmit={saveProfile}>
          <label>Full name<input name="name" defaultValue={user.name} required /></label>
          <label>Phone<input name="phone" defaultValue={user.phone} required /></label>
          {isAdvertiser && (
            <>
              <label className="check">
                <input type="checkbox" name="whatsapp" defaultChecked={Boolean(user.whatsapp)} />
                This number is on WhatsApp (show a "Chat on WhatsApp" button on my listings)
              </label>
              <label>Business name<input name="businessName" defaultValue={user.business_name || ''} /></label>
              <label>About you<textarea name="bio" rows={4} defaultValue={user.bio || ''}
                placeholder="Areas you cover, years of experience, how you work with clients" /></label>
            </>
          )}
          <ErrorText error={error} />
          {saved && <p className="ok-text">Saved.</p>}
          <button className="btn">Save profile</button>
        </form>
        {isAdvertiser && <p><Link to={`/agents/${user.id}`}>View your public profile →</Link></p>}
      </section>

      {isAdvertiser && (
        <section className="card pad">
          <h2>Plan</h2>
          <p>
            <strong>{user.plan}</strong>
            {user.plan !== 'free' && user.plan_expires_at && ` · renews or expires ${formatDate(user.plan_expires_at)}`}
          </p>
          <Link className="btn" to="/pricing">See plans</Link>
        </section>
      )}

      <TwoFactorSection />
    </div>
  );
}

// Two-step sign-in with an authenticator app: set up, show backup codes once, turn off.
function TwoFactorSection() {
  const { user, setUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null); // { qr, secret } while setting up
  const [codes, setCodes] = useState(null); // backup codes, shown once
  const [mode, setMode] = useState(null); // 'disable' | 'regenerate'
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadStatus = () => api('/auth/2fa/status').then(setStatus).catch((e) => setError(e.message));
  useEffect(() => { loadStatus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const start = () => run(async () => {
    setCodes(null);
    setSetup(await api('/auth/2fa/setup', { method: 'POST' }));
  });

  const enable = (e) => {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get('code');
    return run(async () => {
      const res = await api('/auth/2fa/enable', { method: 'POST', body: { code } });
      setSetup(null);
      setCodes(res.recoveryCodes);
      setUser(res.user);
      await loadStatus();
    });
  };

  const disable = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    return run(async () => {
      const res = await api('/auth/2fa/disable', { method: 'POST', body: { password: f.get('password'), code: f.get('code') } });
      setMode(null);
      setCodes(null);
      setUser(res.user);
      await loadStatus();
    });
  };

  const regenerate = (e) => {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get('code');
    return run(async () => {
      const res = await api('/auth/2fa/recovery-codes', { method: 'POST', body: { code } });
      setMode(null);
      setCodes(res.recoveryCodes);
      await loadStatus();
    });
  };

  function downloadCodes() {
    const text = `${'9jaListings'} backup codes for ${user.email}\nEach code works once.\n\n${codes.join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '9jalistings-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!status) return <section className="card pad"><h2>Two-step sign-in</h2>{error ? <ErrorText error={error} /> : <Loading />}</section>;

  return (
    <section className="card pad">
      <h2>Two-step sign-in {status.enabled && <span className="badge badge-ok">On</span>}</h2>
      {!status.enabled && !setup && (
        <>
          <p>
            Protect your account with a code from an authenticator app (Google Authenticator, Microsoft Authenticator,
            Authy, 1Password…) as well as your password. Someone who learns your password still can’t sign in.
          </p>
          {user.role === 'admin' && <div className="notice">Strongly recommended for admin accounts.</div>}
          <ErrorText error={error} />
          <button className="btn btn-primary" onClick={start} disabled={busy}>Turn on two-step sign-in</button>
        </>
      )}

      {setup && (
        <div className="twofa-setup">
          <ol>
            <li>Open your authenticator app and add an account by scanning this code.</li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <img src={setup.qr} alt="QR code for your authenticator app" width="220" height="220" />
          <p className="fine">
            Can’t scan? Enter this key in the app instead: <code className="secret">{setup.secret.match(/.{1,4}/g).join(' ')}</code>
          </p>
          <form className="form" onSubmit={enable}>
            <label>Code from the app
              <input name="code" required inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={6} />
            </label>
            <ErrorText error={error} />
            <div className="actions">
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Turn on'}</button>
              <button type="button" className="btn" onClick={() => { setSetup(null); setError(''); }}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {codes && (
        <div className="notice">
          <strong>Save your backup codes now.</strong> Each one lets you sign in once if you lose your phone.
          They won’t be shown again.
          <ul className="backup-codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={downloadCodes}>Download as a file</button>
            <button type="button" className="btn btn-sm" onClick={() => setCodes(null)}>I’ve saved them</button>
          </div>
        </div>
      )}

      {status.enabled && !codes && (
        <>
          <p>
            Signing in asks for a code from your authenticator app. On since {formatDate(status.enabledAt)}.{' '}
            {status.recoveryCodesLeft} backup {status.recoveryCodesLeft === 1 ? 'code' : 'codes'} left.
          </p>
          {status.recoveryCodesLeft <= 3 && <div className="notice">You’re running low on backup codes. Make new ones below.</div>}
          {!mode && (
            <div className="actions">
              <button className="btn" onClick={() => { setMode('regenerate'); setError(''); }}>New backup codes</button>
              <button className="btn btn-danger" onClick={() => { setMode('disable'); setError(''); }}>Turn off</button>
            </div>
          )}
          {mode === 'regenerate' && (
            <form className="form" onSubmit={regenerate}>
              <p className="fine">Your old backup codes will stop working.</p>
              <label>Code from your app<input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={20} /></label>
              <ErrorText error={error} />
              <div className="actions">
                <button className="btn btn-primary" disabled={busy}>Make new codes</button>
                <button type="button" className="btn" onClick={() => setMode(null)}>Cancel</button>
              </div>
            </form>
          )}
          {mode === 'disable' && (
            <form className="form" onSubmit={disable}>
              <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
              <label>Code from your app (or a backup code)<input name="code" required autoComplete="one-time-code" maxLength={20} /></label>
              <ErrorText error={error} />
              <div className="actions">
                <button className="btn btn-danger" disabled={busy}>Turn off two-step sign-in</button>
                <button type="button" className="btn" onClick={() => setMode(null)}>Cancel</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
