import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorText, Loading } from '../components/ui.jsx';
import { naira } from '../format.js';

export default function PaymentCallback() {
  const [params] = useSearchParams();
  const { refresh } = useAuth();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');
  const started = useRef(false);
  const reference = params.get('reference') || params.get('trxref');

  useEffect(() => {
    if (!reference || started.current) return;
    started.current = true;
    api(`/payments/verify/${encodeURIComponent(reference)}`, { method: 'POST' })
      .then((d) => {
        setPayment(d.payment);
        refresh();
      })
      .catch((e) => setError(e.message));
  }, [reference, refresh]);

  if (!reference) return <ErrorText error="Missing payment reference" />;
  if (error) return <ErrorText error={error} />;
  if (!payment) return <Loading />;

  return (
    <div className="auth-box card pad">
      {payment.status === 'success' && payment.purpose === 'deal' ? (
        <>
          <h1>Payment received and held</h1>
          <p>We’ve received {naira(payment.amount)}. We’re holding it safely; the advertiser doesn’t get it until you confirm you’ve moved in.</p>
          <p className="fine">A receipt has been emailed to you. When you get the keys, confirm in your dashboard under Secure payments.</p>
          {payment.deal_id && <Link className="btn" to={`/deals/${payment.deal_id}/receipt`}>View receipt</Link>}
        </>
      ) : payment.status === 'success' && payment.purpose === 'inspection_fee' ? (
        <>
          <h1>Inspection requested</h1>
          <p>
            We’re holding your {naira(payment.amount)} inspection fee. The advertiser has been told about your request.
          </p>
          <p className="fine">
            At the viewing, ask them for the check-in code and enter it in your dashboard. If they decline or don’t turn up,
            you get your money back.
          </p>
        </>
      ) : payment.status === 'success' ? (
        <>
          <h1>Payment received</h1>
          <p>
            {naira(payment.amount)} for {payment.purpose === 'promotion' ? 'featuring your listing' : `the ${payment.plan} plan`}.
          </p>
        </>
      ) : (
        <>
          <h1>Payment not confirmed yet</h1>
          <p>If you completed payment, it may take a minute to confirm. Check Billing in your dashboard.</p>
        </>
      )}
      <Link className="btn btn-primary" to={payment.purpose === 'inspection_fee' ? '/dashboard?tab=inspections' : payment.purpose === 'deal' ? '/dashboard?tab=deals-escrow' : '/dashboard'}>
        Go to dashboard
      </Link>
    </div>
  );
}
