import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorText, Loading } from '../components/ui.jsx';
import { LISTING_TYPES, PERIOD_SUFFIX, PROPERTY_TYPES, TITLE_DOCUMENTS, formatDate, naira } from '../format.js';
import { useSettings } from '../settings.jsx';

// Printable record of an accepted offer. Fees come from the snapshot taken at acceptance.
export default function OfferLetter() {
  const { id } = useParams();
  const { site } = useSettings();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/offers/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <ErrorText error={error} />;
  if (!data) return <Loading />;
  const { offer, listing, client, owner } = data;

  if (offer.status !== 'accepted') {
    return (
      <div className="empty">
        This offer is <strong>{offer.status}</strong>, so there’s no offer letter. Letters are created when an offer is accepted.
        <p><Link to={`/messages?listing=${listing.id}&with=${owner.id}`}>Back to the conversation</Link></p>
      </div>
    );
  }

  const period = PERIOD_SUFFIX[offer.terms.pricePeriod] || '';
  const isRent = listing.listing_type === 'rent';
  const ownerLabel = owner.role === 'landlord' ? 'Landlord' : 'Agent';

  return (
    <div className="letter-page">
      <div className="letter-actions no-print">
        <Link to={`/messages?listing=${listing.id}&with=${owner.id}`}>← Back to the conversation</Link>
        <button className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <article className="letter">
        <header className="letter-head">
          <div>
            <div className="letter-brand">{site.name}</div>
            <div className="fine">{site.supportEmail}</div>
          </div>
          <div className="letter-ref">
            <div><strong>Offer letter</strong></div>
            <div>Ref: {offer.reference}</div>
            <div>Accepted {formatDate(offer.responded_at)}</div>
          </div>
        </header>

        <p className="letter-subject">Subject to contract · {LISTING_TYPES[listing.listing_type]}</p>

        <section className="letter-parties">
          <div>
            <h3>{isRent ? 'Prospective tenant' : 'Buyer'}</h3>
            <p><strong>{client.name}</strong><br />{client.email}<br />{client.phone}</p>
          </div>
          <div>
            <h3>{ownerLabel}</h3>
            <p><strong>{owner.business_name || owner.name}</strong>{owner.business_name && <><br />{owner.name}</>}<br />{owner.email}<br />{owner.phone}</p>
          </div>
        </section>

        <section>
          <h3>Property</h3>
          <p>
            {listing.title}<br />
            {listing.address}, {listing.area}, {listing.city}, {listing.state}<br />
            {PROPERTY_TYPES[listing.property_type]}{listing.bedrooms > 0 && ` · ${listing.bedrooms} bedroom${listing.bedrooms === 1 ? '' : 's'}`}
            {listing.title_document && <> · Title: {TITLE_DOCUMENTS[listing.title_document]}</>}
          </p>
        </section>

        <section>
          <h3>Agreed terms</h3>
          <table className="letter-table">
            <tbody>
              {offer.terms.items.map((item, i) => (
                <tr key={item.label}>
                  <td>{i === 0 ? `${item.label} (agreed${offer.terms.askingPrice !== offer.amount ? `; asking was ${naira(offer.terms.askingPrice)}` : ''})` : item.label}</td>
                  <td className="num">{naira(item.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Total payable{isRent ? ' to move in' : ''}</td><td className="num">{naira(offer.terms.total)}</td></tr>
            </tfoot>
          </table>
          <ul className="letter-list">
            <li>Agreed {isRent ? 'rent' : 'price'}: <strong>{naira(offer.amount)}{period}</strong></li>
            {offer.move_in_date && <li>{isRent ? 'Move-in date' : 'Completion date'}: <strong>{formatDate(offer.move_in_date)}</strong></li>}
            {offer.lease_months && <li>Lease length: <strong>{offer.lease_months} months</strong></li>}
            {offer.conditions && <li className="prewrap">Conditions: {offer.conditions}</li>}
          </ul>
        </section>

        <section className="letter-note">
          <p>
            This letter records that the offer above was made and accepted on {site.name}. It is <strong>subject to contract</strong>:
            it is not a tenancy agreement, a deed or a contract of sale, and neither party is bound until a formal agreement is signed.
            {listing.listing_type !== 'rent' && ' Buyers should have a lawyer verify the title documents before paying.'}
          </p>
          <p>Pay only into the account named on the signed agreement, after inspecting the property.</p>
        </section>

        <section className="letter-signatures">
          <div><div className="sig-line" />{client.name}<br /><span className="fine">Date</span></div>
          <div><div className="sig-line" />{owner.business_name || owner.name}<br /><span className="fine">Date</span></div>
        </section>
      </article>
    </div>
  );
}
