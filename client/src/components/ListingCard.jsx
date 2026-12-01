import { Link } from 'react-router-dom';
import { FURNISHING, LISTING_TYPES, PERIOD_SUFFIX, PROPERTY_TYPES, TITLE_DOCUMENTS, naira } from '../format.js';
import { SaveButton } from '../saved.jsx';
import { TrustBadges } from './TrustBadges.jsx';

export function Cover({ src, alt }) {
  if (src) return <img className="cover" src={src} alt={alt} loading="lazy" />;
  return (
    <div className="cover cover-placeholder" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="40" height="40"><path d="M3 11.5 12 4l9 7.5V20h-6v-5H9v5H3z" fill="currentColor" /></svg>
    </div>
  );
}

export function ListingCard({ listing, footer, saveable = true }) {
  const l = listing;
  return (
    <article className="card listing-card">
      {saveable && <SaveButton listingId={l.id} className="save-on-card" />}
      <Link to={`/listings/${l.id}`} className="listing-link">
        <div className="cover-wrap">
          <Cover src={l.cover} alt={l.title} />
          <span className="tag tag-type">{LISTING_TYPES[l.listing_type]}</span>
          {l.featured && <span className="tag tag-featured">Featured</span>}
        </div>
        <div className="listing-body">
          <div className="price">
            {naira(l.price)}
            <span className="period">{PERIOD_SUFFIX[l.price_period]}</span>
          </div>
          {l.moveIn.total > l.price && (
            <div className="move-in">Total to move in: <strong>{naira(l.moveIn.total)}</strong></div>
          )}
          <h3 className="listing-title">{l.title}</h3>
          <div className="meta">
            {l.area}, {l.city}, {l.state}
          </div>
          <div className="meta">
            {PROPERTY_TYPES[l.property_type]}
            {l.bedrooms > 0 && ` · ${l.bedrooms} bed`}
            {l.bathrooms > 0 && ` · ${l.bathrooms} bath`}
            {l.furnishing && ` · ${FURNISHING[l.furnishing]}`}
          </div>
          {l.title_document && (
            <div className="meta">
              Title: {TITLE_DOCUMENTS[l.title_document]}
              {l.title_document !== 'none' && (l.title_checked ? <strong className="ok-text"> · ✓ checked</strong> : ' · unverified')}
            </div>
          )}
          <TrustBadges identity={l.owner_identity} authority={l.authority_status} confirmedAt={l.last_confirmed_at} direct={l.direct} compact />
        </div>
      </Link>
      {footer && <div className="listing-footer">{footer}</div>}
    </article>
  );
}
