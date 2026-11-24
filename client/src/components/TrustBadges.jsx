import { confirmedAgo, daysSince } from '../format.js';

// Identity ("this person is real") and authority ("they may advertise this property")
// are shown as separate badges on purpose.
export function TrustBadges({ identity, authority, confirmedAt, direct = false, compact = false }) {
  return (
    <div className="badges">
      {direct && (
        <span className="badge badge-direct" title="Advertised by the landlord themselves, with no agency fee">
          🏠 Direct from landlord · No agency fee
        </span>
      )}
      {identity === 'verified' ? (
        <span className="badge badge-ok" title="We checked this advertiser's government ID">✓ ID verified</span>
      ) : (
        <span className="badge badge-muted" title="This advertiser has not completed an ID check">ID not verified</span>
      )}
      {authority === 'verified' ? (
        <span className="badge badge-ok" title="We checked documents showing they may advertise this property">
          ✓ Authority verified
        </span>
      ) : (
        !compact && (
          <span className="badge badge-muted" title="Authority to advertise this property has not been checked">
            {authority === 'pending' ? 'Authority check pending' : 'Authority not verified'}
          </span>
        )
      )}
      {confirmedAt && (
        <span className={`badge ${daysSince(confirmedAt) <= 7 ? 'badge-fresh' : 'badge-muted'}`}>
          {confirmedAgo(confirmedAt)}
        </span>
      )}
    </div>
  );
}
