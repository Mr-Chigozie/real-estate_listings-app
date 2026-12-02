import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ListingCard } from '../components/ListingCard.jsx';
import { Empty, ErrorText, Loading, Modal, Status } from '../components/ui.jsx';
import { REPORT_REASONS, daysSince, formatDate, naira } from '../format.js';
import { useSettings } from '../settings.jsx';
import { useSaved } from '../saved.jsx';
import { startPayment } from './Pricing.jsx';

export default function Dashboard() {
  const { user, isAdvertiser } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = isAdvertiser
    ? [['listings', 'My listings'], ['inspections', 'Inspections'], ['deals', 'Deals'], ['deals-escrow', 'Secure payments'], ['earnings', 'Earnings'], ['billing', 'Billing'], ['saved', 'Saved'], ['reports', 'My reports']]
    : [['saved', 'Saved'], ['inspections', 'Inspections'], ['deals-escrow', 'Secure payments'], ['deals', 'Deals'], ['reports', 'My reports']];
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : tabs[0][0];

  return (
    <>
      <h1>Dashboard</h1>
      {isAdvertiser && user.identity_status !== 'verified' && (
        <div className="notice">
          {user.identity_status === 'pending'
            ? 'Your ID is being checked. Listings go live once it is approved.'
            : <>Verify your identity so your listings can go live. <Link to="/account">Verify now</Link></>}
        </div>
      )}
      <div className="tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''}
            onClick={() => setParams({ tab: key })}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'listings' && <MyListings />}
      {tab === 'inspections' && <Inspections />}
      {tab === 'deals' && <Deals />}
      {tab === 'billing' && <Billing />}
      {tab === 'earnings' && <Earnings />}
      {tab === 'deals-escrow' && <SecurePayments />}
      {tab === 'reports' && <MyReports />}
      {tab === 'saved' && <SavedListings />}
    </>
  );
}

function MyListings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [promote, setPromote] = useState(null);
  const { features, listings: rules } = useSettings();
  const load = useCallback(() => api('/listings/mine').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function act(path, body) {
    setError('');
    try {
      await api(path, { method: 'POST', body });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <div className="toolbar">
        <span>
          Plan: <strong>{data.plan}</strong> · {data.limit.used} of {data.limit.max} live listings used
          {data.plan === 'free' && <> · <Link to="/pricing">Upgrade for analytics</Link></>}
        </span>
        <Link className="btn btn-primary btn-sm" to="/listings/new">Post a property</Link>
      </div>
      <ErrorText error={error} />
      {data.listings.length === 0 ? (
        <Empty>You haven't posted any properties yet.</Empty>
      ) : (
        <div className="grid">
          {data.listings.map((l) => {
            const due = rules.freshnessDays - daysSince(l.last_confirmed_at);
            return (
              <ListingCard key={l.id} listing={l} saveable={false} footer={
                <div className="stack">
                  {l.review_reason === 'price_check' && (
                    <p className="fine warn">On hold: the price is far below similar listings. Edit it if it was a typo.</p>
                  )}
                  {l.review_reason === 'reports' && <p className="fine warn">Hidden while moderators review reports.</p>}
                  <div className="row-between">
                    <Status value={l.status} />
                    <span className="fine">
                      {l.views !== null && `${l.views} views · `}{l.enquiry_count} enquiries · {l.inspection_count} inspections
                    </span>
                  </div>
                  {l.open_reports > 0 && <div className="warn fine">{l.open_reports} open report(s) on this listing</div>}
                  {['active', 'stale'].includes(l.status) && (
                    <div className={due <= rules.freshnessReminderDays ? 'warn fine' : 'fine'}>
                      {l.status === 'stale' ? 'Hidden from search until you confirm it is still available.'
                        : `Confirm availability within ${Math.max(due, 0)} day(s) to stay visible.`}
                    </div>
                  )}
                  <div className="actions">
                    {['active', 'stale'].includes(l.status) && (
                      <button className="btn btn-sm btn-primary" onClick={() => act(`/listings/${l.id}/confirm`)}>
                        Still available
                      </button>
                    )}
                    {l.status === 'active' && features.promotions && (
                      <button className="btn btn-sm" onClick={() => setPromote(l)}>{l.featured ? 'Extend feature' : 'Feature'}</button>
                    )}
                    <Link className="btn btn-sm" to={`/listings/${l.id}/edit`}>Edit</Link>
                    {['active', 'stale', 'pending_identity'].includes(l.status) && (
                      <select className="btn btn-sm" value="" aria-label="Close listing"
                        onChange={(e) => e.target.value && act(`/listings/${l.id}/close`, { outcome: e.target.value })}>
                        <option value="">Close…</option>
                        <option value={l.listing_type === 'sale' ? 'sold' : 'let'}>{l.listing_type === 'sale' ? 'Sold' : 'Let out'}</option>
                        <option value="withdrawn">Withdraw</option>
                      </select>
                    )}
                  </div>
                </div>
              } />
            );
          })}
        </div>
      )}
      {promote && <PromoteModal listing={promote} onClose={() => setPromote(null)} />}
    </>
  );
}

function PromoteModal({ listing, onClose }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/payments/plans').then((d) => setPlans(d.promotions)); }, []);

  return (
    <Modal title={`Feature "${listing.title}"`} onClose={onClose}>
      <p className="fine">Featured listings appear first in search results for their area.</p>
      {!plans ? <Loading /> : (
        <div className="stack">
          {Object.entries(plans).map(([key, p]) => (
            <button key={key} className="btn plan-btn"
              onClick={() => startPayment('/payments/promotion', { listingId: listing.id, plan: key }).catch((e) => setError(e.message))}>
              <span>{p.label}</span><strong>{naira(p.amount)}</strong>
            </button>
          ))}
        </div>
      )}
      <ErrorText error={error} />
    </Modal>
  );
}

function Inspections() {
  const { isAdvertiser } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/inspections/mine').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function update(id, status, inspection) {
    setError('');
    if (status === 'cancelled' && inspection && lateCancelForfeits(inspection)
      && !window.confirm(`It’s less than 24 hours before the viewing, so the ${naira(inspection.fee_amount)} inspection fee will go to the advertiser. Cancel anyway?`)) return;
    const note = status === 'declined' ? window.prompt('Optional note to the requester') : undefined;
    try {
      await api(`/inspections/${id}`, { method: 'PATCH', body: { status, note: note || undefined } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <ErrorText error={error} />
      {isAdvertiser && (
        <section>
          <h2>Requests on my listings</h2>
          {data.received.length === 0 ? <Empty>No inspection requests yet.</Empty> : (
            <table className="table">
              <thead><tr><th>Property</th><th>Requested by</th><th>When</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.received.map((i) => (
                  <tr key={i.id}>
                    <td><Link to={`/listings/${i.listing_id}`}>{i.listing_title}</Link>{i.message && <div className="fine">“{i.message}”</div>}</td>
                    <td>{i.requester_name}<div className="fine">{i.requester_phone}</div></td>
                    <td>{formatDate(i.preferred_date)}<div className="fine">{i.preferred_time}</div>{i.mode === 'video' && <div className="fine">🎥 Video tour</div>}</td>
                    <td>
                      <Status value={i.status} />
                      {i.fee_status && <FeeSummary inspection={i} />}
                      {i.checkin_code && (
                        <div className="checkin-code" title="Tell the visitor this code at the property; entering it releases your fee">
                          Check-in code <strong>{i.checkin_code}</strong>
                          <span className="fine">Give it to the visitor at the viewing</span>
                        </div>
                      )}
                    </td>
                    <td className="actions">
                      {i.status === 'requested' && <>
                        <button className="btn btn-sm btn-primary" onClick={() => update(i.id, 'confirmed')}>Confirm</button>
                        <button className="btn btn-sm" onClick={() => update(i.id, 'declined')}>Decline</button>
                      </>}
                      {i.status === 'confirmed' && <>
                        <button className="btn btn-sm btn-primary" onClick={() => update(i.id, 'completed')}>Mark done</button>
                        <button className="btn btn-sm" onClick={() => update(i.id, 'no_show')}>No-show</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      <section>
        <h2>Inspections I requested</h2>
        {data.requested.length === 0 ? <Empty>You haven't requested any inspections. <Link to="/">Browse properties</Link></Empty> : (
          <table className="table">
            <thead><tr><th>Property</th><th>When</th><th>Advertiser</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.requested.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={`/listings/${i.listing_id}`}>{i.listing_title}</Link>
                    <div className="fine">{i.address ? `${i.address}, ` : ''}{i.area}, {i.city}</div>
                  </td>
                  <td>{formatDate(i.preferred_date)}<div className="fine">{i.preferred_time}</div>{i.mode === 'video' && <div className="fine">🎥 Video tour</div>}</td>
                  <td>{i.advertiser_name}{i.advertiser_phone && <div className="fine">{i.advertiser_phone}</div>}</td>
                  <td>
                    <Status value={i.status} />{i.advertiser_note && <div className="fine">{i.advertiser_note}</div>}
                    {i.fee_status && <FeeSummary inspection={i} />}
                    {i.fee_status && <VisitorFeeActions inspection={i} onChanged={load} />}
                  </td>
                  <td className="actions">
                    {['requested', 'confirmed'].includes(i.status) && i.fee_status !== 'pending' && (
                      <button className="btn btn-sm" onClick={() => update(i.id, 'cancelled', i)}>Cancel</button>
                    )}
                    {i.status === 'completed' && <Link className="btn btn-sm" to={`/agents/${i.owner_id}`}>Review</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

// Cancelling a confirmed viewing less than 24 hours ahead releases the fee to the advertiser.
function lateCancelForfeits(i) {
  if (i.fee_status !== 'held' || i.status !== 'confirmed') return false;
  return new Date(`${i.preferred_date}T09:00:00`) - Date.now() < 24 * 3600 * 1000;
}

function FeeSummary({ inspection: i }) {
  return (
    <div className="fee-line">
      <span className="fine">Inspection fee {naira(i.fee_amount)}:</span> <Status value={i.fee_status === 'pending' ? 'unpaid' : i.fee_status} />
      {i.fee_status === 'pending' && <div className="fine">Not paid, so the request wasn’t sent. Request again from the listing.</div>}
      {i.fee_status === 'held' && i.fee_release_after && (
        <div className="fine">Goes to the advertiser on {formatDate(i.fee_release_after)} unless the visitor disputes.</div>
      )}
      {i.fee_status === 'disputed' && <div className="fine">Our team is reviewing this and will decide.</div>}
      {i.fee_outcome && ['released', 'refunded'].includes(i.fee_status) && <div className="fine">{i.fee_outcome}</div>}
    </div>
  );
}

// The visitor's side of the escrow: enter the check-in code, release, or dispute.
function VisitorFeeActions({ inspection: i, onChanged }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (i.fee_status !== 'held') return null;

  async function post(action, body) {
    setBusy(true);
    setError('');
    try {
      await api(`/inspection-fees/${i.id}/${action}`, { method: 'POST', body });
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const canCheckIn = ['requested', 'confirmed'].includes(i.status);
  return (
    <div className="fee-actions">
      {canCheckIn && (
        <form className="inline" onSubmit={(e) => { e.preventDefault(); post('checkin', { code }); }}>
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
            placeholder="Check-in code" aria-label="Check-in code from the advertiser" className="code-input" />
          <button className="btn btn-sm btn-primary" disabled={busy || code.length !== 6}>Confirm visit</button>
        </form>
      )}
      {canCheckIn && <span className="fine">At the viewing, ask the advertiser for the code. Entering it pays them the fee.</span>}
      <div className="actions">
        {['confirmed', 'completed', 'no_show'].includes(i.status) && (
          <button className="btn btn-sm" disabled={busy}
            onClick={() => window.confirm(`Release the ${naira(i.fee_amount)} fee to the advertiser now?`) && post('release')}>
            Release fee
          </button>
        )}
        {i.fee_release_after && (
          <button className="btn btn-sm btn-link danger" disabled={busy} onClick={() => {
            const note = window.prompt('What went wrong? (e.g. nobody turned up). Our team will review it.');
            if (note) post('dispute', { note });
          }}>Dispute</button>
        )}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

// Advertisers: inspection fees earned and withdrawals to a bank account.
function Earnings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const load = useCallback(() => api('/inspection-fees/earnings').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function withdraw(e) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      await api('/inspection-fees/payouts', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      setDone(true);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const { balance, fees, deals = [], payouts } = data;
  return (
    <>
      <div className="stat-grid wide">
        <div><strong>{naira(balance.available)}</strong><span>Available to withdraw</span></div>
        <div><strong>{naira(balance.onHold)}</strong><span>Held until viewings happen</span></div>
        <div><strong>{naira(balance.earned)}</strong><span>Earned in total</span></div>
        <div><strong>{naira(balance.withdrawn)}</strong><span>Withdrawn or requested</span></div>
      </div>
      <p className="fine">
        Inspection fees are paid to you once the visitor enters your check-in code at the viewing, releases it themselves,
        or doesn’t dispute after you mark the viewing as done. Set a fee on any listing’s edit page.
      </p>

      <section className="card pad">
        <h2>Withdraw to your bank account</h2>
        {balance.available < 1000 ? (
          <p className="fine">You can withdraw once you have at least ₦1,000 available.</p>
        ) : (
          <form className="form" onSubmit={withdraw}>
            <div className="row">
              <label>Amount (₦)<input type="number" name="amount" min="1000" max={balance.available} defaultValue={balance.available} required /></label>
              <label>Bank<input name="bankName" required placeholder="e.g. GTBank" /></label>
            </div>
            <div className="row">
              <label>Account number<input name="accountNumber" required inputMode="numeric" pattern="\d{10}" maxLength={10} placeholder="10 digits" /></label>
              <label>Account name<input name="accountName" required /></label>
            </div>
            <p className="fine">Payouts are checked and sent by our team, usually within 2 working days. The account should be in your name.</p>
            <ErrorText error={error} />
            {done && <p className="ok-text">Request sent. We’ll let you know when it’s paid.</p>}
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Request payout'}</button>
          </form>
        )}
      </section>

      {payouts.length > 0 && (
        <section>
          <h2>Payouts</h2>
          <table className="table">
            <thead><tr><th>Requested</th><th>Amount</th><th>To</th><th>Status</th></tr></thead>
            <tbody>
              {payouts.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.created_at)}</td>
                  <td>{naira(p.amount)}</td>
                  <td>{p.bank_name} {p.account}<div className="fine">{p.account_name}</div></td>
                  <td><Status value={p.status} />{(p.reference || p.note) && <div className="fine">{p.reference || p.note}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2>Secure payments received</h2>
        {deals.length === 0 ? <Empty>No secure payments yet.</Empty> : (
          <table className="table">
            <thead><tr><th>Property</th><th>Tenant</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id}>
                  <td><Link to={`/deals/${d.id}/receipt`}>{d.listing_title}</Link><div className="fine">{d.reference}</div></td>
                  <td>{d.tenant_name}</td>
                  <td>{naira(d.amount - d.commission)}{d.commission > 0 && <div className="fine">after {naira(d.commission)} commission</div>}</td>
                  <td><Status value={d.status} />{d.outcome && <div className="fine">{d.outcome}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>Inspection fees</h2>
        {fees.length === 0 ? <Empty>No inspection fees yet.</Empty> : (
          <table className="table">
            <thead><tr><th>Property</th><th>Visitor</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {fees.map((f) => (
                <tr key={f.inspection_id}>
                  <td>{f.listing_title}</td>
                  <td>{f.visitor_name}</td>
                  <td>{naira(f.amount - f.platform_fee)}{f.platform_fee > 0 && <div className="fine">after {naira(f.platform_fee)} fee</div>}</td>
                  <td><Status value={f.status} />{f.outcome && <div className="fine">{f.outcome}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

// Deal escrow: tenants confirm moving in; advertisers confirm the handover. Money moves only then.
function SecurePayments() {
  const { dealEscrow } = useSettings();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/deals/mine').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function act(id, action, body, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/deals/${id}/${action}`, { method: 'POST', body });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  function raise(id) {
    const note = window.prompt('What’s the problem? The money stays held while our team looks into it.');
    if (note) act(id, 'dispute', { note });
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const live = (d) => ['held', 'handed_over'].includes(d.status);
  const row = (d, side) => (
    <tr key={d.id}>
      <td>
        <Link to={`/listings/${d.listing_id}`}>{d.listing_title}</Link>
        <div className="fine">{d.reference} · {side === 'paying' ? 'to' : 'from'} {d.other_name}</div>
        {d.move_in_date && <div className="fine">Move-in {formatDate(d.move_in_date)}</div>}
      </td>
      <td>{naira(d.amount)}</td>
      <td>
        <Status value={d.status === 'pending' ? 'unpaid' : d.status} />
        {d.status === 'held' && <div className="fine">{side === 'paying' ? 'Held safely. Waiting for the handover.' : 'Held. Hand over the keys, then confirm here.'}</div>}
        {d.status === 'handed_over' && (
          <div className="fine">
            {side === 'paying'
              ? `Confirm you’ve moved in, or raise a problem. Released to the advertiser on ${formatDate(d.release_after)} if you don’t.`
              : `Waiting for the tenant to confirm. Released automatically on ${formatDate(d.release_after)} if no problem is raised.`}
          </div>
        )}
        {d.status === 'disputed' && <div className="fine">Problem raised: “{d.dispute_note}”. Our team is reviewing it.</div>}
        {d.outcome && ['released', 'refunded'].includes(d.status) && <div className="fine">{d.outcome}</div>}
      </td>
      <td className="actions">
        {d.status !== 'pending' && <Link className="btn btn-sm" to={`/deals/${d.id}/receipt`}>Receipt</Link>}
        {side === 'paying' && live(d) && (
          <button className="btn btn-sm btn-primary" disabled={busy}
            onClick={() => act(d.id, 'confirm', undefined, d.status === 'handed_over'
              ? `Confirm you’ve moved in? This releases ${naira(d.amount)} to the advertiser.`
              : 'Confirm you’ve moved in? The money is released once the advertiser also confirms the handover.')}>
            I’ve moved in
          </button>
        )}
        {side === 'receiving' && d.status === 'held' && (
          <button className="btn btn-sm btn-primary" disabled={busy}
            onClick={() => act(d.id, 'handover', undefined, 'Confirm you’ve handed over the keys? The tenant then has a few days to confirm or raise a problem.')}>
            Keys handed over
          </button>
        )}
        {d.status === 'held' && (
          <button className="btn btn-sm" disabled={busy}
            onClick={() => act(d.id, 'cancel', undefined, `Call off this deal? The tenant gets ${naira(d.amount)} back (the processing charge isn’t refundable).`)}>
            Cancel deal
          </button>
        )}
        {live(d) && <button className="btn btn-sm btn-link danger" disabled={busy} onClick={() => raise(d.id)}>Raise a problem</button>}
      </td>
    </tr>
  );
  const table = (rows, side) => (
    <table className="table">
      <thead><tr><th>Property</th><th>Amount</th><th>Status</th><th /></tr></thead>
      <tbody>{rows.map((d) => row(d, side))}</tbody>
    </table>
  );

  return (
    <>
      <p className="fine">
        Rent, deposit and fees paid through us are held until both sides confirm the handover. After the advertiser confirms,
        the tenant has {dealEscrow.autoReleaseDays} days to confirm or raise a problem. If the handover hasn’t happened within
        {' '}{dealEscrow.handoverGraceDays} days of the agreed move-in date, the tenant is refunded.
      </p>
      <ErrorText error={error} />
      <section>
        <h2>Payments I made</h2>
        {data.paying.length === 0 ? <Empty>None yet. When your offer on a rental is accepted, you can pay securely from the offer.</Empty> : table(data.paying, 'paying')}
      </section>
      {data.receiving.length > 0 && (
        <section>
          <h2>Payments for my listings</h2>
          {table(data.receiving, 'receiving')}
        </section>
      )}
    </>
  );
}

function Deals() {
  const { isAdvertiser } = useAuth();
  const [data, setData] = useState(null);
  const [listings, setListings] = useState([]);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const load = useCallback(() => api('/transactions/mine').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
    if (isAdvertiser) api('/listings/mine').then((d) => setListings(d.listings));
  }, [load, isAdvertiser]);

  async function respond(id, decision) {
    try {
      await api(`/transactions/${id}/respond`, { method: 'POST', body: { decision } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function record(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/transactions', { method: 'POST', body: f });
      setShow(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <p className="fine">
        Deals count toward an advertiser's public reputation only after the client confirms them. Confirmed clients can leave a review.
      </p>
      <ErrorText error={error} />
      {data.asClient.length > 0 && (
        <section>
          <h2>Deals recorded with me</h2>
          <table className="table">
            <thead><tr><th>Advertiser</th><th>Property</th><th>Amount</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.asClient.map((t) => (
                <tr key={t.id}>
                  <td><Link to={`/agents/${t.agent_id}`}>{t.agent_name}</Link></td>
                  <td>{t.listing_title}</td>
                  <td>{naira(t.amount)}</td>
                  <td><Status value={t.status} /></td>
                  <td className="actions">
                    {t.status === 'pending_client' && <>
                      <button className="btn btn-sm btn-primary" onClick={() => respond(t.id, 'confirmed')}>Yes, this happened</button>
                      <button className="btn btn-sm" onClick={() => respond(t.id, 'disputed')}>Dispute</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {isAdvertiser && (
        <section>
          <div className="row-between">
            <h2>Deals I closed</h2>
            <button className="btn btn-sm btn-primary" onClick={() => setShow(true)}>Record a deal</button>
          </div>
          {data.asAgent.length === 0 ? <Empty>No deals recorded yet.</Empty> : (
            <table className="table">
              <thead><tr><th>Client</th><th>Property</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                {data.asAgent.map((t) => (
                  <tr key={t.id}>
                    <td>{t.client_name}</td><td>{t.listing_title}</td><td>{naira(t.amount)}</td><td><Status value={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {!isAdvertiser && data.asClient.length === 0 && <Empty>No deals yet.</Empty>}
      {show && (
        <Modal title="Record a closed deal" onClose={() => setShow(false)}>
          <form className="form" onSubmit={record}>
            <label>Property
              <select name="listingId" required>
                {listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </select>
            </label>
            <label>Client's email (they must have an account)<input type="email" name="clientEmail" required /></label>
            <label>Deal type
              <select name="kind"><option value="rent">Rent</option><option value="sale">Sale</option><option value="shortlet">Shortlet</option></select>
            </label>
            <label>Amount (₦)<input type="number" name="amount" min="1" required /></label>
            <button className="btn btn-primary">Send to client for confirmation</button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Billing() {
  const [payments, setPayments] = useState(null);
  useEffect(() => { api('/payments/mine').then((d) => setPayments(d.payments)); }, []);
  if (!payments) return <Loading />;
  return (
    <>
      <div className="toolbar"><span /><Link className="btn btn-sm" to="/pricing">Plans & pricing</Link></div>
      {payments.length === 0 ? <Empty>No payments yet.</Empty> : (
        <table className="table">
          <thead><tr><th>Date</th><th>Item</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.reference}>
                <td>{formatDate(p.created_at)}</td>
                <td>{p.purpose === 'promotion' ? `Feature: ${p.listing_title}` : p.purpose === 'inspection_fee' ? `Inspection fee: ${p.listing_title}` : `${p.plan} subscription`}</td>
                <td>{naira(p.amount)}</td>
                <td><Status value={p.status} /></td>
                <td className="fine">{p.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function MyReports() {
  const [reports, setReports] = useState(null);
  useEffect(() => { api('/reports/mine').then((d) => setReports(d.reports)); }, []);
  if (!reports) return <Loading />;
  if (!reports.length) return <Empty>You haven't reported anything. Use “Report this listing” on any advert that looks wrong.</Empty>;
  return (
    <table className="table">
      <thead><tr><th>Date</th><th>About</th><th>Reason</th><th>Status</th></tr></thead>
      <tbody>
        {reports.map((r) => (
          <tr key={r.id}>
            <td>{formatDate(r.created_at)}</td>
            <td>{r.listing_title || 'Advertiser'}</td>
            <td>{REPORT_REASONS[r.reason]}</td>
            <td><Status value={r.status} />{r.resolution_note && <div className="fine">{r.resolution_note}</div>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SavedListings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const { ids } = useSaved();

  useEffect(() => {
    api('/listings/saved').then(setData).catch((err) => setError(err.message));
  }, []);

  if (error) return <ErrorText error={error} />;
  if (!data) return <Loading />;
  // Unsaving from a card hides it straight away.
  const listings = data.listings.filter((l) => ids.has(l.id));
  if (!listings.length) {
    return <Empty>No saved listings yet. Tap the ♡ on any listing to keep it here. <Link to="/">Browse listings</Link></Empty>;
  }
  return (
    <div className="grid">
      {listings.map((l) => (
        <div key={l.id} className={l.available ? '' : 'unavailable'}>
          <ListingCard listing={l} footer={!l.available && <span className="fine">No longer available ({STATUS_TEXT[l.status] || 'hidden'})</span>} />
        </div>
      ))}
    </div>
  );
}

const STATUS_TEXT = { let: 'let', sold: 'sold', withdrawn: 'withdrawn', stale: 'awaiting confirmation', under_review: 'under review', removed: 'removed' };
