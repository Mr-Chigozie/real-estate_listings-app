import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { PERIOD_SUFFIX, formatDate, naira } from '../format.js';
import { startDealPayment } from '../deals.js';
import { useSettings } from '../settings.jsx';
import { ErrorText, Status } from './ui.jsx';

// Offer card shown in the chat, on the message that made the offer (or counter-offer).
export function OfferCard({ offer, listing, viewerId, onChanged, onCounter }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = offer.senderId === viewerId;
  const { features } = useSettings();
  // The tenant (not the advertiser) pays the agreed move-in money into escrow for a rental.
  const canPaySecurely = features.dealEscrow && listing.listing_type === 'rent' && viewerId !== listing.owner_id;
  const period = PERIOD_SUFFIX[listing.price_period] || '';
  const diff = Number(listing.price) ? Math.round(((offer.amount - listing.price) / listing.price) * 100) : 0;

  async function act(path, body) {
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'POST', body });
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`offer-card offer-${offer.status}`}>
      <div className="row-between">
        <span className="offer-label">📄 {mine ? 'Your offer' : 'Offer'} · {offer.reference}</span>
        <Status value={offer.status === 'pending' ? 'requested' : offer.status} />
      </div>
      <div className="offer-amount">
        {naira(offer.amount)}<span className="period">{period}</span>
      </div>
      <div className="fine">
        Asking {naira(listing.price)}{period}
        {diff !== 0 && <> · {Math.abs(diff)}% {diff < 0 ? 'below' : 'above'} asking</>}
      </div>
      <ul className="offer-terms">
        {offer.moveInDate && <li>Move in: <strong>{formatDate(offer.moveInDate)}</strong></li>}
        {offer.leaseMonths && <li>Lease: <strong>{offer.leaseMonths} months</strong></li>}
        {offer.conditions && <li className="prewrap">Conditions: {offer.conditions}</li>}
      </ul>

      {offer.status === 'pending' && (mine ? (
        <div className="actions">
          <span className="fine">Waiting for a reply · expires {formatDate(offer.expiresAt)}</span>
          <button className="btn btn-sm" disabled={busy} onClick={() => act(`/offers/${offer.id}/withdraw`)}>Withdraw</button>
        </div>
      ) : (
        <div className="actions">
          <button className="btn btn-sm btn-primary" disabled={busy}
            onClick={() => window.confirm(`Accept this offer of ${naira(offer.amount)}${period}? This creates an offer letter for you both.`)
              && act(`/offers/${offer.id}/respond`, { action: 'accept' })}>
            Accept
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => onCounter(offer)}>Counter</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => act(`/offers/${offer.id}/respond`, { action: 'decline' })}>Decline</button>
        </div>
      ))}
      {offer.status === 'accepted' && (
        <div className="actions">
          <Link className="btn btn-sm" to={`/offers/${offer.id}/letter`}>View offer letter</Link>
          {canPaySecurely && (
            <button className="btn btn-sm btn-primary" disabled={busy}
              onClick={() => { setBusy(true); startDealPayment(offer.id).catch((err) => { setError(err.message); setBusy(false); }); }}>
              🔒 Pay securely
            </button>
          )}
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}

// New offer (no `counterTo`) or a counter-offer to an existing one.
export function OfferForm({ listing, counterTo, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const isRent = listing.listing_type === 'rent';
  const start = counterTo || {};

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (counterTo) await api(`/offers/${counterTo.id}/respond`, { method: 'POST', body: { action: 'counter', ...f } });
      else await api('/offers', { method: 'POST', body: { listingId: listing.id, ...f } });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label>
        {counterTo ? 'Your counter-offer' : 'Your offer'} (₦{PERIOD_SUFFIX[listing.price_period]})
        <input type="number" name="amount" min="1" required defaultValue={start.amount || listing.price} />
        <span className="fine">Asking price: {naira(listing.price)}{PERIOD_SUFFIX[listing.price_period]}. Other fees on the listing stay as advertised.</span>
      </label>
      <div className="row">
        <label>{isRent ? 'Move-in date' : 'Completion date'} (optional)
          <input type="date" name="moveInDate" min={today} defaultValue={start.moveInDate || ''} />
        </label>
        {isRent && (
          <label>Lease length in months (optional)
            <input type="number" name="leaseMonths" min="1" max="120" defaultValue={start.leaseMonths || ''} />
          </label>
        )}
      </div>
      <label>Conditions (optional)
        <textarea name="conditions" rows={3} maxLength={1000} defaultValue={start.conditions || ''}
          placeholder="e.g. Repaint before move-in; fix the kitchen tap; pay in two instalments" />
      </label>
      <p className="fine">
        The other person can accept, decline or counter within 7 days. An accepted offer creates a printable offer letter.
        It isn’t a tenancy agreement or a contract of sale.
      </p>
      <ErrorText error={error} />
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : counterTo ? 'Send counter-offer' : 'Send offer'}</button>
    </form>
  );
}
