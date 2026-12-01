import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, openPrivateFile } from '../api.js';
import { Empty, ErrorText, Loading } from '../components/ui.jsx';
import { AUTHORITY_TYPES, PERIOD_SUFFIX, REPORT_REASONS, TITLE_DOCUMENTS, formatDate, naira } from '../format.js';

export default function Admin() {
  const [queue, setQueue] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api('/admin/queue').then(setQueue).catch((e) => setError(e.message));
    api('/admin/stats').then((d) => setStats(d.stats)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  async function act(path, body, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError('');
    try {
      await api(path, { method: 'POST', body });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const decide = (path, decision) => {
    const note = decision === 'rejected' ? window.prompt('Reason shown to the user') : undefined;
    if (decision === 'rejected' && note === null) return;
    act(path, { decision, note: note || undefined });
  };

  const view = (name) => openPrivateFile(name).catch((e) => setError(e.message));

  // Approving authority on a listing that declares a title also asks whether the document IS that title.
  const approveAuthority = (l) => {
    const declared = l.title_document && l.title_document !== 'none' ? TITLE_DOCUMENTS[l.title_document] : null;
    const titleChecked = declared
      ? window.confirm(`The advertiser says this property has: ${declared}.\n\nIs the uploaded document that title, and does it check out?\n\nOK = also show "Document checked" to buyers.\nCancel = approve authority only.`)
      : false;
    act(`/admin/listings/${l.id}/authority`, { decision: 'verified', titleChecked });
  };

  if (!queue) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <h1>Moderation</h1>
      {stats && (
        <div className="stat-grid wide">
          <div><strong>{stats.active_listings}</strong><span>Live listings</span></div>
          <div><strong>{stats.stale_listings}</strong><span>Stale</span></div>
          <div><strong>{stats.advertisers}</strong><span>Advertisers</span></div>
          <div><strong>{stats.verified_users}</strong><span>ID-verified users</span></div>
          <div><strong>{stats.inspections}</strong><span>Inspections</span></div>
          <div><strong>{naira(stats.revenue)}</strong><span>Revenue</span></div>
        </div>
      )}
      <ErrorText error={error} />

      <h2>Identity checks ({queue.identities.length})</h2>
      {queue.identities.length === 0 ? <Empty>Nothing waiting.</Empty> : (
        <table className="table">
          <thead><tr><th>User</th><th>Document</th><th>Joined</th><th /></tr></thead>
          <tbody>
            {queue.identities.map((u) => (
              <tr key={u.id}>
                <td>{u.name} ({u.role})<div className="fine">{u.email} · {u.phone}{u.business_name && ` · ${u.business_name}`}</div></td>
                <td>{u.identity_doc_type} ending {u.identity_doc_last4}
                  {u.identity_doc_file && <div><button className="btn btn-link" onClick={() => view(u.identity_doc_file)}>View document</button></div>}
                </td>
                <td>{formatDate(u.created_at)}</td>
                <td className="actions">
                  <button className="btn btn-sm btn-primary" onClick={() => decide(`/admin/users/${u.id}/identity`, 'verified')}>Approve</button>
                  <button className="btn btn-sm" onClick={() => decide(`/admin/users/${u.id}/identity`, 'rejected')}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Authority checks ({queue.authorities.length})</h2>
      {queue.authorities.length === 0 ? <Empty>Nothing waiting.</Empty> : (
        <table className="table">
          <thead><tr><th>Listing</th><th>Advertiser</th><th>Claim</th><th /></tr></thead>
          <tbody>
            {queue.authorities.map((l) => (
              <tr key={l.id}>
                <td><Link to={`/listings/${l.id}`}>{l.title}</Link><div className="fine">{l.address}, {l.area}, {l.city}</div></td>
                <td>{l.owner_name}<div className="fine">ID: {l.owner_identity}</div></td>
                <td>{AUTHORITY_TYPES[l.authority_type]}
                  {l.title_document && <div className="fine">Declared title: {TITLE_DOCUMENTS[l.title_document]}</div>}
                  {l.authority_doc_file && <div><button className="btn btn-link" onClick={() => view(l.authority_doc_file)}>View document</button></div>}
                </td>
                <td className="actions">
                  <button className="btn btn-sm btn-primary" onClick={() => approveAuthority(l)}>Approve</button>
                  <button className="btn btn-sm" onClick={() => decide(`/admin/listings/${l.id}/authority`, 'rejected')}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Open reports ({queue.reports.length})</h2>
      {queue.reports.length === 0 ? <Empty>No open reports.</Empty> : queue.reports.map((r) => (
        <article key={r.id} className="card pad report">
          <div className="row-between">
            <strong>{REPORT_REASONS[r.reason]}</strong>
            <span className="fine">#{r.id} · {formatDate(r.created_at)} · by {r.reporter_name}</span>
          </div>
          <p className="fine">
            {r.listing_id && <>Listing: <Link to={`/listings/${r.listing_id}`}>{r.listing_title}</Link> ({r.listing_status}) · </>}
            Advertiser: {r.agent_id ? <Link to={`/agents/${r.agent_id}`}>{r.agent_name}</Link> : '—'}
            {Number(r.agent_upheld) > 0 && <span className="warn"> · {r.agent_upheld} previously upheld</span>}
          </p>
          <p className="prewrap">{r.details}</p>
          {r.evidence?.length > 0 && (
            <div className="actions">
              {r.evidence.map((f, i) => <button key={f} className="btn btn-sm" onClick={() => view(f)}>Evidence {i + 1}</button>)}
            </div>
          )}
          <div className="actions">
            <button className="btn btn-sm btn-danger" onClick={() => act(`/admin/reports/${r.id}/resolve`,
              { status: 'upheld', removeListing: true, note: window.prompt('Resolution note (shown to reporter)') || undefined },
              r.listing_id ? 'Uphold and remove the listing?' : 'Uphold this complaint?')}>
              Uphold{r.listing_id ? ' & remove listing' : ''}
            </button>
            {r.listing_id && (
              <button className="btn btn-sm" onClick={() => act(`/admin/reports/${r.id}/resolve`,
                { status: 'upheld', note: window.prompt('Resolution note') || undefined })}>Uphold, keep listing</button>
            )}
            <button className="btn btn-sm" onClick={() => act(`/admin/reports/${r.id}/resolve`,
              { status: 'dismissed', note: window.prompt('Resolution note') || undefined })}>Dismiss</button>
          </div>
        </article>
      ))}

      <h2>Possible duplicates ({queue.duplicates.length})</h2>
      {queue.duplicates.length === 0 ? <Empty>None.</Empty> : queue.duplicates.map((d) => (
        <article key={d.id} className="card pad">
          <p>
            <strong>{d.reason === 'same_photo' ? 'Same photo (or an edited copy) used on both listings' : 'Same address listed by different advertisers'}</strong>
            <span className="fine"> · flagged {formatDate(d.created_at)}</span>
          </p>
          <div className="dup-pair">
            {['a', 'b'].map((k) => (
              <div key={k}>
                <Link to={`/listings/${d[`${k}_id`]}`}>#{d[`${k}_id`]} {d[`${k}_title`]}</Link>
                <div className="fine">
                  {d[`${k}_owner`]} · {d[`${k}_status`]} · listed {formatDate(d[`${k}_created`])}
                </div>
                <div className="fine">{d[`${k}_address`]}, {d[`${k}_city`]}</div>
                <button className="btn btn-sm btn-danger" onClick={() => act(`/admin/flags/${d.id}/resolve`,
                  { action: 'remove', removeListingId: d[`${k}_id`] }, `Remove listing #${d[`${k}_id`]}?`)}>
                  Remove #{d[`${k}_id`]}
                </button>
              </div>
            ))}
          </div>
          <div className="actions">
            <button className="btn btn-sm" onClick={() => act(`/admin/flags/${d.id}/resolve`, { action: 'dismiss' })}>Not a duplicate</button>
          </div>
        </article>
      ))}

      <h2>Listings hidden for review ({queue.underReview.length})</h2>
      {queue.underReview.length === 0 ? <Empty>None.</Empty> : (
        <table className="table">
          <tbody>
            {queue.underReview.map((l) => (
              <tr key={l.id}>
                <td>
                  <Link to={`/listings/${l.id}`}>{l.title}</Link><div className="fine">{l.owner_name}</div>
                  {l.review_reason === 'price_check' && (
                    <div className="fine warn">
                      Price check: {naira(l.price)}{PERIOD_SUFFIX[l.price_period]}
                      {l.typical_price ? ` vs typical ${naira(l.typical_price)} for similar listings in ${l.city}` : ' (far below similar listings)'}
                    </div>
                  )}
                  {l.review_reason === 'reports' && <div className="fine warn">Hidden after several reports</div>}
                </td>
                <td className="actions">
                  <button className="btn btn-sm" onClick={() => act(`/admin/listings/${l.id}/moderate`, { status: 'active' })}>Restore</button>
                  <button className="btn btn-sm btn-danger" onClick={() => act(`/admin/listings/${l.id}/moderate`, { status: 'removed' }, 'Remove this listing?')}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
