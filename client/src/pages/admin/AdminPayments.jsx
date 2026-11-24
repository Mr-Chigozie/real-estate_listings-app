import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Empty, ErrorText, Loading, Status } from '../../components/ui.jsx';
import { formatDate, naira } from '../../format.js';
import { Field, LinesInput, Pager, SettingsCard } from './shared.jsx';

export default function AdminPayments() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ status: '', purpose: '', page: 1 });
  const [data, setData] = useState(null);

  useEffect(() => {
    api('/admin/settings').then(setConfig).catch((e) => setError(e.message));
  }, []);

  const load = useCallback(() => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
    api(`/admin/payments?${qs}`).then(setData).catch((e) => setError(e.message));
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  if (!config) return error ? <ErrorText error={error} /> : <Loading />;
  const { paystack } = config;
  const s = data?.summary;

  return (
    <>
      <h1>Payments</h1>
      <ErrorText error={error} />

      <div className="admin-columns">
        <section className={`card pad paystack ${paystack.live ? 'live' : 'mock'}`}>
          <div className="row-between">
            <h2>Paystack</h2>
            <span className={`status ${paystack.live ? 'status-active' : 'status-pending'}`}>{paystack.live ? 'Live' : 'Test mode'}</span>
          </div>
          {paystack.live ? (
            <p>Real card and transfer payments are on.</p>
          ) : (
            <p>
              {paystack.mockAllowed
                ? 'No secret key is set, so payments are simulated and approved instantly. No real money is taken.'
                : 'No secret key is set, so payments are switched off until one is added.'}
            </p>
          )}
          <Field label="Webhook URL" hint="Paste this into Paystack → Settings → API Keys & Webhooks.">
            <input readOnly value={paystack.webhookUrl} onFocus={(e) => e.target.select()} />
          </Field>
          <p className="fine">
            The secret key is kept in the server’s <code>.env</code> file (<code>PAYSTACK_SECRET_KEY</code>) and is never shown here.
          </p>
        </section>

        <section className="stat-grid wide revenue">
          <div><strong>{s ? naira(s.revenue_30d) : '…'}</strong><span>Revenue, last 30 days</span></div>
          <div><strong>{s ? naira(s.revenue_all) : '…'}</strong><span>Revenue, all time</span></div>
          <div><strong>{s ? naira(s.revenue_subscriptions) : '…'}</strong><span>From subscriptions</span></div>
          <div><strong>{s ? naira(s.revenue_promotions) : '…'}</strong><span>From featured listings</span></div>
          <div><strong>{s?.active_subscribers ?? '…'}</strong><span>Paying subscribers</span></div>
          <div><strong>{s?.featured_now ?? '…'}</strong><span>Listings featured now</span></div>
        </section>
      </div>

      <SettingsCard id="pricing" title="Prices & plans" section="payments"
        description="New prices apply to new purchases straight away. Anything already paid for is unaffected."
        value={config.settings.payments} defaults={config.defaults.payments}
        onSaved={(settings) => setConfig((c) => ({ ...c, settings }))}>
        {(d, set) => {
          const setPromo = (key, patch) => set({ ...d, promotions: { ...d.promotions, [key]: { ...d.promotions[key], ...patch } } });
          const setSub = (key, patch) => set({ ...d, subscriptions: { ...d.subscriptions, [key]: { ...d.subscriptions[key], ...patch } } });
          const num = (v) => (v === '' ? '' : Number(v));
          return (
            <>
              <h3>Featured listings</h3>
              <table className="table plan-table">
                <thead><tr><th>Option</th><th>Name shown to advertisers</th><th>Days</th><th>Price (₦)</th><th>On sale</th></tr></thead>
                <tbody>
                  {Object.entries(d.promotions).map(([key, p]) => (
                    <tr key={key}>
                      <td className="fine">{key}</td>
                      <td><input value={p.label} maxLength={40} onChange={(e) => setPromo(key, { label: e.target.value })} aria-label={`${key} name`} /></td>
                      <td><input type="number" min={1} max={90} value={p.days} onChange={(e) => setPromo(key, { days: num(e.target.value) })} aria-label={`${key} days`} /></td>
                      <td><input type="number" min={1} value={p.amount} onChange={(e) => setPromo(key, { amount: num(e.target.value) })} aria-label={`${key} price`} /></td>
                      <td>
                        <span className="switch">
                          <input type="checkbox" role="switch" checked={p.enabled} onChange={(e) => setPromo(key, { enabled: e.target.checked })} aria-label={`${key} on sale`} />
                          <span className="slider" aria-hidden="true" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="row-between">
                <h3>Subscription plans</h3>
                <label className="inline-field">
                  Billing period
                  <input type="number" min={7} max={366} value={d.subscriptionDays} onChange={(e) => set({ ...d, subscriptionDays: num(e.target.value) })} /> days
                </label>
              </div>
              <div className="plan-editors">
                {Object.entries(d.subscriptions).map(([key, p]) => (
                  <div key={key} className={`plan-editor ${p.enabled ? '' : 'off'}`}>
                    <div className="row-between">
                      <strong className="fine">{key.toUpperCase()}</strong>
                      {key !== 'free' && (
                        <span className="switch" title="On sale">
                          <input type="checkbox" role="switch" checked={p.enabled} onChange={(e) => setSub(key, { enabled: e.target.checked })} aria-label={`${key} on sale`} />
                          <span className="slider" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                    <Field label="Name"><input value={p.label} maxLength={40} onChange={(e) => setSub(key, { label: e.target.value })} /></Field>
                    <div className="admin-grid">
                      <Field label="Price (₦)">
                        <input type="number" min={0} value={p.amount} disabled={key === 'free'} onChange={(e) => setSub(key, { amount: num(e.target.value) })} />
                      </Field>
                      <Field label="Live listings"><input type="number" min={1} value={p.maxListings} onChange={(e) => setSub(key, { maxListings: num(e.target.value) })} /></Field>
                    </div>
                    <Field label="Features listed on the pricing page" hint="One per line">
                      <LinesInput rows={4} value={p.features} onChange={(features) => setSub(key, { features })} />
                    </Field>
                  </div>
                ))}
              </div>
              <p className="fine">
                To stop selling paid plans or featured listings altogether, switch the feature off in <Link to="/admin/settings#features">Settings → Features</Link>.
              </p>
            </>
          );
        }}
      </SettingsCard>

      <section>
        <div className="row-between">
          <h2>Payment history</h2>
          <div className="admin-filters compact">
            <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })} aria-label="Status">
              <option value="">Any status</option>
              <option value="success">Paid</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </select>
            <select value={filters.purpose} onChange={(e) => setFilters({ ...filters, purpose: e.target.value, page: 1 })} aria-label="Type">
              <option value="">All types</option>
              <option value="subscription">Subscriptions</option>
              <option value="promotion">Featured listings</option>
            </select>
          </div>
        </div>
        {!data ? <Loading /> : data.payments.length === 0 ? <Empty>No payments yet.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Customer</th><th>Item</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
            <tbody>
              {data.payments.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.created_at)}</td>
                  <td>{p.user_name}<div className="fine">{p.user_email}</div></td>
                  <td>{p.purpose === 'promotion' ? `Feature: ${p.listing_title || 'listing'}` : `${p.plan} plan`}</td>
                  <td>{naira(p.amount)}</td>
                  <td><Status value={p.status} />{p.provider === 'mock' && <div className="fine">test</div>}</td>
                  <td className="fine">{p.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}
      </section>
    </>
  );
}
