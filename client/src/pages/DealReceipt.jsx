import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorText, Loading, Status } from '../components/ui.jsx';
import { formatDate, naira } from '../format.js';
import { useSettings } from '../settings.jsx';

const STATUS_NOTES = {
  held: 'Held by us. Not yet paid to the advertiser.',
  handed_over: 'Held by us. The advertiser has confirmed the handover; waiting for the tenant to confirm.',
  disputed: 'Held by us while our team reviews a problem that was raised.',
  released: 'Released to the advertiser.',
  refunded: 'Refunded to the tenant.',
};

// Printable receipt for a deal payment held in escrow.
export default function DealReceipt() {
  const { id } = useParams();
  const { site } = useSettings();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/deals/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <ErrorText error={error} />;
  if (!data) return <Loading />;
  const { deal, listing, payer, payee, payment } = data;
  if (deal.status === 'pending' || deal.status === 'cancelled') {
    return <div className="empty">This payment wasn’t completed, so there’s no receipt. <Link to="/dashboard?tab=deals-escrow">Back</Link></div>;
  }

  return (
    <div className="letter-page">
      <div className="letter-actions no-print">
        <Link to="/dashboard?tab=deals-escrow">← Secure payments</Link>
        <button className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <article className="letter">
        <header className="letter-head">
          <div>
            <div className="letter-brand">{site.name}</div>
            <div className="fine">{site.supportEmail}</div>
          </div>
          <div className="letter-ref">
            <div><strong>Payment receipt</strong></div>
            <div>Ref: {deal.reference}</div>
            {payment && <div>Paid {formatDate(payment.paid_at)}</div>}
          </div>
        </header>

        <div className="receipt-status">
          <Status value={deal.status} /> <span>{STATUS_NOTES[deal.status]}</span>
          {deal.outcome && <div className="fine">{deal.outcome}</div>}
        </div>

        <section className="letter-parties">
          <div>
            <h3>Paid by (tenant)</h3>
            <p><strong>{payer.name}</strong><br />{payer.email}<br />{payer.phone}</p>
          </div>
          <div>
            <h3>Payable to ({payee.role === 'landlord' ? 'landlord' : 'agent'})</h3>
            <p><strong>{payee.business_name || payee.name}</strong>{payee.business_name && <><br />{payee.name}</>}<br />{payee.email}</p>
          </div>
        </section>

        <section>
          <h3>Property</h3>
          <p>{listing.title}<br />{listing.address}, {listing.area}, {listing.city}, {listing.state}</p>
          {deal.move_in_date && <p className="fine">Agreed move-in date: {formatDate(deal.move_in_date)}</p>}
        </section>

        <section>
          <h3>Payment</h3>
          <table className="letter-table">
            <tbody>
              {deal.items.map((item) => (
                <tr key={item.label}><td>{item.label}</td><td className="num">{naira(item.amount)}</td></tr>
              ))}
              <tr><td>Processing charge (not refundable)</td><td className="num">{naira(deal.processing_fee)}</td></tr>
            </tbody>
            <tfoot>
              <tr><td>Total paid</td><td className="num">{naira(Number(deal.amount) + deal.processing_fee)}</td></tr>
            </tfoot>
          </table>
          {payment && <p className="fine">Payment reference: {payment.reference}</p>}
        </section>

        <section className="letter-note">
          <p>
            {site.name} holds this money until both sides confirm the handover. The tenant confirms moving in; if they don’t
            respond within the review period after the advertiser confirms the handover, it is released automatically. If the
            handover doesn’t happen, the tenant is refunded. Either side can raise a problem while the money is held.
          </p>
        </section>
      </article>
    </div>
  );
}
