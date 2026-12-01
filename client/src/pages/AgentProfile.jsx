import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ListingCard } from '../components/ListingCard.jsx';
import { ReportForm } from '../components/ReportForm.jsx';
import { TrustBadges } from '../components/TrustBadges.jsx';
import { Empty, ErrorText, Loading, Modal } from '../components/ui.jsx';
import { formatDate, replyTimeLabel } from '../format.js';

export default function AgentProfile() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [eligibility, setEligibility] = useState(null);
  const [reporting, setReporting] = useState(false);

  const load = useCallback(() => api(`/agents/${id}`).then(setData).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (user && String(user.id) !== id) api(`/agents/${id}/can-review`).then(setEligibility).catch(() => {});
  }, [user, id]);

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const { agent, stats, reviews, listings } = data;
  const isMe = user && user.id === agent.id;

  return (
    <>
      <section className="card pad profile-head">
        <div>
          <h1>{agent.business_name || agent.name}</h1>
          <p className="meta">
            {agent.business_name && `${agent.name} · `}{agent.role === 'landlord' ? 'Landlord' : 'Agent'} · Member since {formatDate(agent.created_at)}
          </p>
          <TrustBadges identity={agent.identity_status} compact />
          {agent.bio && <p className="prewrap">{agent.bio}</p>}
        </div>
        <div className="stat-grid">
          <div><strong>{stats.verifiedTransactions}</strong><span>Verified deals</span></div>
          <div><strong>{stats.completedInspections}</strong><span>Inspections done</span></div>
          <div><strong>{stats.avgRating ?? '–'}</strong><span>{stats.reviewCount} reviews</span></div>
          <div className={stats.upheldComplaints ? 'warn' : ''}><strong>{stats.upheldComplaints}</strong><span>Upheld complaints</span></div>
          {stats.responseMinutes != null && (
            <div><strong>⏱</strong><span>{replyTimeLabel(stats.responseMinutes)}</span></div>
          )}
        </div>
      </section>
      <p className="fine">
        Deals count only after the client confirms them. Reviews come only from people with a confirmed deal or a completed inspection.
        Complaints count only after a moderator upholds them.
      </p>

      <h2>Live listings</h2>
      {listings.length ? <div className="grid">{listings.map((l) => <ListingCard key={l.id} listing={l} />)}</div>
        : <Empty>No live listings right now.</Empty>}

      <h2>Reviews</h2>
      {eligibility?.canReview && <ReviewForm agentId={agent.id} onDone={() => { setEligibility(null); load(); }} />}
      {reviews.length === 0 ? <Empty>No reviews yet.</Empty> : reviews.map((r) => (
        <article key={r.id} className="card pad review">
          <div className="row-between">
            <strong>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</strong>
            <span className="fine">
              {r.reviewer_first_name} · {r.basis === 'transaction' ? 'Verified deal' : 'Inspected property'} · {formatDate(r.created_at)}
            </span>
          </div>
          <p className="prewrap">{r.body}</p>
          {r.agent_response && <div className="response"><strong>Response from advertiser:</strong> {r.agent_response}</div>}
          {isMe && !r.agent_response && <ResponseForm reviewId={r.id} onDone={load} />}
        </article>
      ))}

      {!isMe && (
        <p>
          <button className="btn btn-link danger" onClick={() => (user ? setReporting(true) : navigate(`/login?next=/agents/${id}`))}>
            Report this advertiser
          </button>
        </p>
      )}
      {reporting && (
        <Modal title="Report this advertiser" onClose={() => setReporting(false)}>
          <ReportForm agentId={agent.id} onDone={() => setReporting(false)} />
        </Modal>
      )}
    </>
  );
}

function ReviewForm({ agentId, onDone }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(`/agents/${agentId}/reviews`, { method: 'POST', body: f });
      onDone();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="form card pad" onSubmit={submit}>
      <h3>Leave a review</h3>
      <label>Rating
        <select name="rating" defaultValue="5">
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}
        </select>
      </label>
      <label>Your experience<textarea name="body" rows={3} required minLength={20}
        placeholder="Was the property as advertised? Were the fees as listed? How was communication?" /></label>
      <ErrorText error={error} />
      <button className="btn btn-primary">Post review</button>
    </form>
  );
}

function ResponseForm({ reviewId, onDone }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    try {
      await api(`/agents/reviews/${reviewId}/response`, { method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) });
      onDone();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="form inline-form" onSubmit={submit}>
      <textarea name="response" rows={2} required minLength={5} placeholder="Respond publicly to this review (once)" />
      <ErrorText error={error} />
      <button className="btn btn-sm">Post response</button>
    </form>
  );
}
