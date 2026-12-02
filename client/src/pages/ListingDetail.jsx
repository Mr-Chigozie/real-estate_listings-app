import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useSettings } from '../settings.jsx';
import { Cover } from '../components/ListingCard.jsx';
import { ListingLocationMap } from '../components/Map.jsx';
import { PriceBreakdown } from '../components/PriceBreakdown.jsx';
import { ReportForm } from '../components/ReportForm.jsx';
import { TrustBadges } from '../components/TrustBadges.jsx';
import { ErrorText, Loading, Modal, Status } from '../components/ui.jsx';
import {
  FURNISHING, LISTING_TYPES, PERIOD_SUFFIX, PROPERTY_TYPES, TITLE_DOCUMENTS, formatDate, naira, plural, replyTimeLabel,
} from '../format.js';
import { SaveButton } from '../saved.jsx';

export default function ListingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { site, features } = useSettings();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [photo, setPhoto] = useState(0);

  const load = useCallback(() => {
    api(`/listings/${id}`).then(setData).catch((err) => setError(err.message));
  }, [id]);
  useEffect(load, [load]);

  function requireLogin(action) {
    if (!user) return navigate(`/login?next=/listings/${id}`);
    setModal(action);
  }

  if (error) return <ErrorText error={error} />;
  if (!data) return <Loading />;
  const { listing: l, owner, myInspection, isOwner } = data;
  const fee = features.inspectionFees ? Number(l.inspection_fee || 0) : 0;

  return (
    <div className="detail">
      <div className="detail-main">
        <div className="gallery">
          <Cover src={l.images[photo]?.url} alt={l.title} />
          {l.images.length > 1 && (
            <div className="thumbs">
              {l.images.map((img, i) => (
                <button key={img.id} className={i === photo ? 'active' : ''} onClick={() => setPhoto(i)}>
                  <img src={img.url} alt={`Photo ${i + 1}`} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="detail-head">
          <span className="tag-inline">{LISTING_TYPES[l.listing_type]}</span>
          {l.featured && <span className="tag-inline tag-featured">Featured</span>}
          {isOwner && <Status value={l.status} />}
          {isOwner && l.review_reason === 'price_check' && (
            <div className="notice">
              This listing is on hold because its price is far below similar listings nearby. If that’s a typo,
              <Link to={`/listings/${l.id}/edit`}> correct the price</Link> and it goes live straight away. Otherwise a moderator will review it.
            </div>
          )}
          {isOwner && l.review_reason === 'reports' && (
            <div className="notice">This listing is hidden while moderators look into reports about it.</div>
          )}
          <div className="row-between">
            <h1>{l.title}</h1>
            {!isOwner && <SaveButton listingId={l.id} withLabel />}
          </div>
          <p className="meta">
            {l.address ? `${l.address}, ` : ''}{l.area}, {l.city}, {l.state}
          </p>
          {!l.address && <p className="fine">The exact address is shared once the advertiser confirms your inspection.</p>}
          <div className="price big">
            {naira(l.price)}<span className="period">{PERIOD_SUFFIX[l.price_period]}</span>
          </div>
          <TrustBadges identity={owner.identity} authority={l.authority_status} confirmedAt={l.last_confirmed_at} direct={l.direct} />
          {l.under_offer && (
            <p className="notice under-offer">🔒 Under offer: a tenant has paid through {site.name} and the handover is in progress.</p>
          )}
        </div>

        <div className="facts">
          <div><span>Type</span>{PROPERTY_TYPES[l.property_type]}</div>
          {l.bedrooms > 0 && <div><span>Bedrooms</span>{l.bedrooms}</div>}
          {l.bathrooms > 0 && <div><span>Bathrooms</span>{l.bathrooms}</div>}
          {l.furnishing && <div><span>Furnishing</span>{FURNISHING[l.furnishing]}</div>}
          {l.title_document && (
            <div>
              <span>Title</span>{TITLE_DOCUMENTS[l.title_document]}
              {l.title_document !== 'none' && (l.title_checked
                ? <span className="badge badge-ok" title="A moderator has seen this title document">✓ Document checked</span>
                : <span className="badge badge-muted" title="Declared by the advertiser; not yet seen by a moderator">Unverified</span>)}
            </div>
          )}
          <div><span>Listed</span>{formatDate(l.created_at)}</div>
        </div>

        <section>
          <h2>About this property</h2>
          <p className="prewrap">{l.description}</p>
        </section>

        {l.lat != null && l.lng != null && (
          <section>
            <h2>Location</h2>
            <ListingLocationMap lat={l.lat} lng={l.lng} exact={l.exact_location} />
            {!l.exact_location && (
              <p className="fine">Approximate area. The exact location is shared once the advertiser confirms your inspection.</p>
            )}
          </section>
        )}

        {l.direct && (
          <div className="notice notice-ok">
            <strong>No agency fee.</strong> You’ll deal directly with the landlord. If anyone asks you for an agency or
            “inspection” fee for this property, please report it.
          </div>
        )}
        <PriceBreakdown moveIn={l.moveIn} listingType={l.listing_type} />
      </div>

      <aside className="detail-side">
        <div className="card pad">
          <div className="advertiser">
            <div>
              <Link to={`/agents/${owner.id}`} className="advertiser-name">{owner.business || owner.name}</Link>
              <div className="meta">
                {owner.business && `${owner.name} · `}
                {owner.role === 'landlord' ? 'Landlord' : 'Agent'} · on 9jaListings since {new Date(owner.since).getFullYear()}
              </div>
            </div>
          </div>
          <ul className="stats-list">
            <li><strong>{owner.stats.verifiedTransactions}</strong> {plural(owner.stats.verifiedTransactions, 'verified deal')}</li>
            <li><strong>{owner.stats.completedInspections}</strong> {plural(owner.stats.completedInspections, 'completed inspection')}</li>
            <li>
              {owner.stats.avgRating
                ? <><strong>{owner.stats.avgRating}★</strong> from {owner.stats.reviewCount} {plural(owner.stats.reviewCount, 'review')}</>
                : 'No reviews yet'}
            </li>
            {owner.stats.responseMinutes != null && (
              <li>⏱ {replyTimeLabel(owner.stats.responseMinutes)}</li>
            )}
            {owner.stats.upheldComplaints > 0 && (
              <li className="warn"><strong>{owner.stats.upheldComplaints}</strong> {plural(owner.stats.upheldComplaints, 'upheld complaint')}</li>
            )}
          </ul>

          {isOwner ? (
            <div className="stack">
              <Link className="btn btn-primary" to={`/listings/${l.id}/edit`}>Edit listing</Link>
              <Link className="btn" to="/dashboard">Manage in dashboard</Link>
              {l.views !== undefined && <p className="fine">{l.views} views</p>}
              <ListingHistory listingId={l.id} />
            </div>
          ) : (
            <div className="stack">
              {owner.phone && <a className="btn" href={`tel:${owner.phone}`}>Call {owner.phone}</a>}
              <button className="btn btn-primary" onClick={() => requireLogin('message')}>Message advertiser</button>
              {myInspection && ['requested', 'confirmed'].includes(myInspection.status) ? (
                <div className="notice">
                  Inspection <Status value={myInspection.status} /> for {formatDate(myInspection.preferred_date)} ({myInspection.preferred_time})
                </div>
              ) : (
                <button className="btn" onClick={() => requireLogin('inspect')}>
                  Request an inspection{fee > 0 ? ` · ${naira(fee)} fee` : ''}
                </button>
              )}
              {fee > 0 && (
                <p className="fine">
                  🔒 The {naira(fee)} inspection fee is held by {site.name} and only released once your viewing happens.
                  It’s refunded if the advertiser declines or doesn’t show.
                </p>
              )}
              {features.offers && !l.under_offer && (
                <button className="btn" onClick={() => (user ? navigate(`/messages?listing=${l.id}&with=${owner.id}&offer=1`) : requireLogin('message'))}>
                  Make an offer
                </button>
              )}
              {!user && <p className="fine">Sign in to see the phone number and chat with the advertiser.</p>}
            </div>
          )}
        </div>

        <div className="card pad safety">
          <h3>Before you pay anything</h3>
          <ul>
            <li>Inspect the property in person.</li>
            <li>Meet the landlord or see the agent's written mandate.</li>
            <li>Pay only into accounts named on your tenancy or sale agreement.</li>
            <li>Only pay an inspection fee through {site.name}, where it’s held until your viewing happens. Never pay one to a personal account.</li>
          </ul>
          {!isOwner && (
            <button className="btn btn-link danger" onClick={() => requireLogin('report')}>Report this listing</button>
          )}
        </div>
      </aside>

      {modal === 'message' && (
        <Modal title="Message advertiser" onClose={() => setModal(null)}>
          <MessageForm listingId={l.id} ownerId={owner.id} onDone={() => setModal(null)} />
        </Modal>
      )}
      {modal === 'inspect' && (
        <Modal title="Request an inspection" onClose={() => setModal(null)}>
          <InspectionForm listingId={l.id} fee={fee} onDone={() => { setModal(null); load(); }} />
        </Modal>
      )}
      {modal === 'report' && (
        <Modal title="Report this listing" onClose={() => setModal(null)}>
          <ReportForm listingId={l.id} onDone={() => setModal(null)} />
        </Modal>
      )}
    </div>
  );
}

function MessageForm({ listingId, ownerId, onDone }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/messages', { method: 'POST', body: { listingId, body: new FormData(e.currentTarget).get('body') } });
      onDone();
      navigate(`/messages?listing=${listingId}&with=${ownerId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <textarea name="body" rows={4} required defaultValue="Hello, is this property still available? I'd like to know more." />
      <ErrorText error={error} />
      <button className="btn btn-primary" disabled={busy}>Send message</button>
    </form>
  );
}

function InspectionForm({ listingId, fee, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const res = await api('/inspections', {
        method: 'POST',
        body: { listingId, preferredDate: f.get('date'), preferredTime: f.get('time'), mode: f.get('mode'), message: f.get('message') },
      });
      // With an inspection fee, pay first; the advertiser sees the request once it's paid.
      if (res.payment) {
        window.location.href = res.payment.authorizationUrl || `/payment/callback?reference=${encodeURIComponent(res.payment.reference)}`;
        return;
      }
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <fieldset className="choice">
        <legend>How would you like to view it?</legend>
        <label className="check"><input type="radio" name="mode" value="in_person" defaultChecked /> In person</label>
        <label className="check"><input type="radio" name="mode" value="video" /> Live video tour (the advertiser video-calls you from the property)</label>
      </fieldset>
      <label>Preferred date<input type="date" name="date" min={today} required /></label>
      <label>
        Time of day
        <select name="time" required>
          <option value="morning">Morning (9am–12pm)</option>
          <option value="afternoon">Afternoon (12pm–4pm)</option>
          <option value="evening">Evening (4pm–6pm)</option>
        </select>
      </label>
      <label>Note to advertiser (optional)<textarea name="message" rows={3} maxLength={1000} /></label>
      {fee > 0 ? (
        <p className="notice">
          🔒 You’ll pay the <strong>{naira(fee)}</strong> inspection fee next. We hold it until the viewing happens: at the
          property, the advertiser gives you a check-in code to enter here. If they decline or don’t turn up, you get it back.
        </p>
      ) : (
        <p className="fine">You should not be asked to pay an “inspection fee” to a personal account.</p>
      )}
      <ErrorText error={error} />
      <button className="btn btn-primary" disabled={busy}>{fee > 0 ? `Pay ${naira(fee)} & send request` : 'Send request'}</button>
    </form>
  );
}

const EVENT_LABELS = {
  created: 'Listing created',
  updated: 'Details edited',
  photos_added: 'Photos added',
  photo_removed: 'Photo removed',
  confirmed: 'Confirmed still available',
  closed: 'Closed',
  authority_submitted: 'Proof of authority submitted',
  authority_verified: 'Authority verified by moderators',
  authority_rejected: 'Authority rejected by moderators',
  auto_hidden: 'Hidden automatically after reports',
  moderator_removed: 'Removed by moderators',
  moderator_restored: 'Restored by moderators',
};

const FIELD_LABELS = {
  title: 'Title', description: 'Description', listing_type: 'Listing type', property_type: 'Property type',
  bedrooms: 'Bedrooms', bathrooms: 'Bathrooms', furnishing: 'Furnishing', state: 'State', city: 'LGA / city',
  area: 'Area', address: 'Address', lat: 'Map pin (lat)', lng: 'Map pin (lng)', price: 'Price', price_period: 'Price period',
  agency_fee: 'Agency fee', legal_fee: 'Legal fee', caution_deposit: 'Caution deposit', service_charge: 'Service charge',
  other_charges: 'Other charges',
};

// Owner/admin only: everything that has happened to this listing, newest first.
function ListingHistory({ listingId }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  function onToggle(e) {
    if (e.currentTarget.open && !events) {
      api(`/listings/${listingId}/history`).then((d) => setEvents(d.events)).catch((err) => setError(err.message));
    }
  }

  return (
    <details onToggle={onToggle}>
      <summary>Listing history</summary>
      <ErrorText error={error} />
      {!events && !error && <Loading />}
      {events && events.length === 0 && <p className="fine">No changes recorded yet.</p>}
      {events && events.length > 0 && (
        <ul className="history">
          {events.map((e) => (
            <li key={e.id}>
              <strong>{EVENT_LABELS[e.action] || e.action}</strong>
              {e.details?.to && ` (${e.details.to})`}
              <div className="fine">
                {formatDate(e.created_at)} · {e.actor_name ? `${e.actor_name}${e.actor_role === 'admin' ? ' (moderator)' : ''}` : 'System'}
                {e.details?.reason && ` · ${e.details.reason}`}
              </div>
              {e.details?.changes && (
                <ul className="changes">
                  {Object.entries(e.details.changes).map(([field, [before, after]]) => (
                    <li key={field}>{FIELD_LABELS[field] || field}: {before ?? '—'} → {after ?? '—'}</li>
                  ))}
                </ul>
              )}
              {e.details?.authorityReset && <div className="fine">Authority check reset (location changed)</div>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
