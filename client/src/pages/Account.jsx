import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorText, Status } from '../components/ui.jsx';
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
    </div>
  );
}
