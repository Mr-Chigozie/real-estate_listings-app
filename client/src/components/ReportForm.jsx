import { useState } from 'react';
import { api } from '../api.js';
import { REPORT_REASONS } from '../format.js';
import { ErrorText } from './ui.jsx';

export function ReportForm({ listingId, agentId, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const form = new FormData(e.currentTarget);
    if (listingId) form.set('listingId', listingId);
    if (agentId) form.set('agentId', agentId);
    try {
      await api('/reports', { method: 'POST', form });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div>
        <p>Thank you. Our team will review your report. You can follow it under <strong>Dashboard → My reports</strong>.</p>
        <button className="btn" onClick={onDone}>Close</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="form">
      <label>
        What is wrong?
        <select name="reason" required defaultValue="">
          <option value="" disabled>Choose a reason</option>
          {Object.entries(REPORT_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label>
        Details
        <textarea name="details" rows={4} required minLength={20}
          placeholder="What happened? Include dates, amounts and account numbers if you were asked to pay." />
      </label>
      <label>
        Evidence (optional, up to 5 screenshots or PDFs)
        <input type="file" name="evidence" multiple accept="image/jpeg,image/png,image/webp,application/pdf" />
      </label>
      <p className="fine">Evidence is only visible to our moderators.</p>
      <ErrorText error={error} />
      <button className="btn btn-danger" disabled={busy}>{busy ? 'Sending…' : 'Submit report'}</button>
    </form>
  );
}
