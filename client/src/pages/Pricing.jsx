import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorText, Loading } from '../components/ui.jsx';
import { naira } from '../format.js';

// Starts a payment: Paystack checkout when live, or the mock flow in development.
export async function startPayment(path, body) {
  const res = await api(path, { method: 'POST', body });
  if (res.authorizationUrl) window.location.href = res.authorizationUrl;
  else window.location.href = `/payment/callback?reference=${encodeURIComponent(res.reference)}`;
}

export default function Pricing() {
  const { user, isAdvertiser } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api('/payments/plans').then(setPlans).catch((e) => setError(e.message)); }, []);

  function choose(plan) {
    if (!user) return navigate('/register?role=agent&next=/pricing');
    if (!isAdvertiser) return setError('Plans are for agents and landlords. Create an advertiser account to subscribe.');
    startPayment('/payments/subscription', { plan }).catch((e) => setError(e.message));
  }

  if (!plans) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <section className="hero hero-small">
        <h1>Advertise where renters trust what they see</h1>
        <p>Browsing is always free for renters and buyers. Agents and landlords start free and pay only for tools that bring results.</p>
      </section>
      {!plans.live && <div className="notice">Development mode: payments are simulated and approved instantly.</div>}
      <ErrorText error={error} />
      <div className="plans">
        {Object.entries(plans.subscriptions).map(([key, p]) => (
          <div key={key} className={`card pad plan ${key === 'pro' ? 'plan-highlight' : ''}`}>
            <h2>{p.label}</h2>
            <div className="price big">{p.amount ? naira(p.amount) : 'Free'}{p.amount > 0 && <span className="period">/{plans.subscriptionDays === 30 ? 'month' : `${plans.subscriptionDays} days`}</span>}</div>
            <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
            {key === 'free' ? (
              <Link className="btn" to={user ? '/listings/new' : '/register?role=agent'}>Get started</Link>
            ) : (
              <button className={`btn ${key === 'pro' ? 'btn-primary' : ''}`} onClick={() => choose(key)}>
                {user?.plan === key ? `Extend ${plans.subscriptionDays} days` : `Choose ${p.label}`}
              </button>
            )}
          </div>
        ))}
      </div>
      {Object.keys(plans.promotions).length > 0 && (
      <section className="card pad">
        <h2>Featured listings</h2>
        <p>Put a live listing at the top of search results in its area.</p>
        <ul className="inline-list">
          {Object.values(plans.promotions).map((p) => <li key={p.label}>{p.label}: <strong>{naira(p.amount)}</strong></li>)}
        </ul>
        <p className="fine">Feature a listing from your dashboard. Only ID-verified, recently confirmed listings can be featured.</p>
      </section>
      )}
    </>
  );
}
