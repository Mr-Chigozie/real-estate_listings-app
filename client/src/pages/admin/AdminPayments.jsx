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

              <h3>Inspection fees</h3>
              <div className="admin-grid three">
                <Field label="Highest fee an advertiser can set (₦)">
                  <input type="number" min={500} max={200000} value={d.inspectionFees.maxAmount}
                    onChange={(e) => set({ ...d, inspectionFees: { ...d.inspectionFees, maxAmount: num(e.target.value) } })} />
                </Field>
                <Field label="Platform share (%)" hint="Kept from each released fee. 0 means advertisers keep it all.">
                  <input type="number" min={0} max={30} step="0.5" value={d.inspectionFees.platformPercent}
                    onChange={(e) => set({ ...d, inspectionFees: { ...d.inspectionFees, platformPercent: num(e.target.value) } })} />
                </Field>
                <Field label="Auto-release after (hours)" hint="After the advertiser marks a viewing done, unless the visitor disputes.">
                  <input type="number" min={12} max={168} value={d.inspectionFees.autoReleaseHours}
                    onChange={(e) => set({ ...d, inspectionFees: { ...d.inspectionFees, autoReleaseHours: num(e.target.value) } })} />
                </Field>
              </div>

              <h3>Secure payments (deal escrow)</h3>
              <div className="admin-grid three">
                <Field label="Tenant’s review window (days)" hint="After the advertiser confirms handover; released automatically if no problem is raised.">
                  <input type="number" min={1} max={14} value={d.dealEscrow.autoReleaseDays}
                    onChange={(e) => set({ ...d, dealEscrow: { ...d.dealEscrow, autoReleaseDays: num(e.target.value) } })} />
                </Field>
                <Field label="Handover grace (days)" hint="After the agreed move-in date; the tenant is refunded if the handover hasn’t been confirmed.">
                  <input type="number" min={1} max={30} value={d.dealEscrow.handoverGraceDays}
                    onChange={(e) => set({ ...d, dealEscrow: { ...d.dealEscrow, handoverGraceDays: num(e.target.value) } })} />
                </Field>
                <Field label="Platform commission (%)" hint="Kept from the advertiser’s side on release. 0 while testing.">
                  <input type="number" min={0} max={20} step="0.5" value={d.dealEscrow.commissionPercent}
                    onChange={(e) => set({ ...d, dealEscrow: { ...d.dealEscrow, commissionPercent: num(e.target.value) } })} />
                </Field>
              </div>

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

      <DealsAdmin />

      <InspectionFeesAdmin />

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

// Inspection-fee escrow: money held, disputes to decide, payouts to send.
function InspectionFeesAdmin() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/admin/inspection-fees').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function post(path, body) {
    setError('');
    try {
      await api(path, { method: 'POST', body });
      load();
    } catch (err) {
      setError(err.message);
    }
  }
  function resolve(d, decision) {
    const note = window.prompt(decision === 'release' ? 'Why release it to the advertiser? (shown to both)' : 'Why refund the visitor? (shown to both)');
    if (note) post(`/admin/inspection-fees/${d.inspection_id}/resolve`, { decision, note });
  }
  function paid(p) {
    const reference = window.prompt(`Bank transfer reference for ${naira(p.amount)} to ${p.account_name}:`);
    if (reference) post(`/admin/payouts/${p.id}`, { status: 'paid', reference });
  }
  function reject(p) {
    const note = window.prompt('Why is this payout rejected? (shown to the advertiser; the amount goes back to their balance)');
    if (note) post(`/admin/payouts/${p.id}`, { status: 'rejected', note });
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const s = data.summary;
  return (
    <section className="card pad">
      <h2>Inspection fees</h2>
      <div className="stat-grid wide">
        <div><strong>{naira(s.held)}</strong><span>Held now</span></div>
        <div><strong>{naira(s.disputed)}</strong><span>In dispute</span></div>
        <div><strong>{naira(s.released)}</strong><span>Released to advertisers</span></div>
        <div><strong>{naira(s.refunded)}</strong><span>Refunded to visitors</span></div>
        <div><strong>{naira(s.platform_earned)}</strong><span>Platform share earned</span></div>
        <div><strong>{naira(s.payouts_requested)}</strong><span>Payouts waiting</span></div>
      </div>
      <ErrorText error={error} />

      <h3>Disputes ({data.disputes.length})</h3>
      {data.disputes.length === 0 ? <Empty>No disputes.</Empty> : (
        <table className="table">
          <thead><tr><th>Viewing</th><th>Visitor says</th><th>Advertiser</th><th /></tr></thead>
          <tbody>
            {data.disputes.map((d) => (
              <tr key={d.inspection_id}>
                <td>
                  <Link to={`/listings/${d.listing_id}`}>{d.listing_title}</Link>
                  <div className="fine">{formatDate(d.preferred_date)} · {d.mode === 'video' ? 'video tour' : 'in person'} · {naira(d.amount)}</div>
                  <div className="fine">Marked <Status value={d.inspection_status} /> by the advertiser</div>
                </td>
                <td>{d.visitor_name}<div className="fine prewrap">“{d.dispute_note}”</div></td>
                <td><Link to={`/agents/${d.advertiser_id}`}>{d.advertiser_name}</Link>{d.advertiser_note && <div className="fine">“{d.advertiser_note}”</div>}</td>
                <td className="actions">
                  <button className="btn btn-sm" onClick={() => resolve(d, 'refund')}>Refund visitor</button>
                  <button className="btn btn-sm btn-primary" onClick={() => resolve(d, 'release')}>Pay advertiser</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Payout requests ({data.payouts.length})</h3>
      {data.payouts.length === 0 ? <Empty>No payouts waiting.</Empty> : (
        <table className="table">
          <thead><tr><th>Advertiser</th><th>Amount</th><th>Bank account</th><th /></tr></thead>
          <tbody>
            {data.payouts.map((p) => (
              <tr key={p.id}>
                <td>{p.user_name}<div className="fine">{p.user_email}</div><Status value={p.identity_status} /></td>
                <td>{naira(p.amount)}<div className="fine">requested {formatDate(p.created_at)}</div></td>
                <td>{p.bank_name}<div className="fine">{p.account_number} · {p.account_name}</div></td>
                <td className="actions">
                  <button className="btn btn-sm btn-primary" onClick={() => paid(p)}>Mark paid</button>
                  <button className="btn btn-sm" onClick={() => reject(p)}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="fine">
        Send the money by bank transfer first, then mark it paid with the transfer reference. Check the account name matches
        the advertiser’s verified ID.
      </p>
    </section>
  );
}

// Deal escrow: money held for rentals, and problems to decide.
function DealsAdmin() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/admin/deals').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function resolve(d, decision) {
    const note = window.prompt(decision === 'release' ? 'Why pay the advertiser? (shown to both)' : 'Why refund the tenant? (shown to both)');
    if (!note) return;
    setError('');
    try {
      await api(`/admin/deals/${d.id}/resolve`, { method: 'POST', body: { decision, note } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const s = data.summary;
  return (
    <section className="card pad">
      <h2>Secure payments</h2>
      <div className="stat-grid wide">
        <div><strong>{naira(s.held)}</strong><span>Held now ({s.active_count} deal{s.active_count === 1 ? '' : 's'})</span></div>
        <div><strong>{naira(s.disputed)}</strong><span>In dispute</span></div>
        <div><strong>{naira(s.released)}</strong><span>Released to advertisers</span></div>
        <div><strong>{naira(s.refunded)}</strong><span>Refunded to tenants</span></div>
        <div><strong>{naira(s.commission_earned)}</strong><span>Commission earned</span></div>
      </div>
      <ErrorText error={error} />
      <h3>Problems raised ({data.disputes.length})</h3>
      {data.disputes.length === 0 ? <Empty>No problems raised.</Empty> : (
        <table className="table">
          <thead><tr><th>Deal</th><th>Problem</th><th>Progress</th><th /></tr></thead>
          <tbody>
            {data.disputes.map((d) => (
              <tr key={d.id}>
                <td>
                  <Link to={`/listings/${d.listing_id}`}>{d.listing_title}</Link>
                  <div className="fine">{d.reference} · {naira(d.amount)}</div>
                  <div className="fine">Tenant {d.payer_name} · Advertiser {d.payee_name}</div>
                </td>
                <td className="prewrap fine">
                  <strong>{d.dispute_by === d.payer_id ? d.payer_name : d.payee_name}:</strong> “{d.dispute_note}”
                </td>
                <td className="fine">
                  Paid {formatDate(d.held_at)}<br />
                  {d.handed_over_at ? <>Handover confirmed {formatDate(d.handed_over_at)}</> : 'Handover not confirmed'}<br />
                  {d.payer_confirmed_at ? <>Tenant confirmed {formatDate(d.payer_confirmed_at)}</> : 'Tenant hasn’t confirmed'}
                </td>
                <td className="actions">
                  <button className="btn btn-sm" onClick={() => resolve(d, 'refund')}>Refund tenant</button>
                  <button className="btn btn-sm btn-primary" onClick={() => resolve(d, 'release')}>Pay advertiser</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="fine">Check the chat and the offer letter for both sides before deciding. Every decision is recorded in the audit log.</p>
    </section>
  );
}
