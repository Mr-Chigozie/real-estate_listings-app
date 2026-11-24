import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Empty, ErrorText, Loading } from '../../components/ui.jsx';
import { Pager } from './shared.jsx';

const ACTION_LABELS = {
  'settings.update': '⚙️ Settings changed',
  'user.role': '👤 Role changed',
  'user.suspend': '⛔ User blocked',
  'user.unsuspend': '✅ User unblocked',
  'user.signout_everywhere': '🔒 Signed out everywhere',
  'user.plan': '💳 Plan changed',
  'identity.verified': '🪪 ID approved',
  'identity.rejected': '🪪 ID rejected',
  'authority.verified': '📄 Authority approved',
  'authority.rejected': '📄 Authority rejected',
  'listing.remove': '🗑️ Listing removed',
  'listing.restore': '↩️ Listing restored',
  'report.upheld': '🚩 Report upheld',
  'report.dismissed': '🚩 Report dismissed',
};

export default function AdminAudit() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/admin/audit?page=${page}`).then(setData).catch((e) => setError(e.message));
  }, [page]);

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;

  return (
    <>
      <h1>Audit log</h1>
      <p className="fine">Every admin action, newest first. Entries can’t be edited or deleted from here.</p>
      {data.entries.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
        <table className="table">
          <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>
            {data.entries.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{new Date(e.created_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{e.admin_name}</td>
                <td>
                  <strong>{ACTION_LABELS[e.action] || e.action}</strong>
                  {e.target && <div className="fine">{e.target}</div>}
                </td>
                <td className="prewrap fine">{e.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
    </>
  );
}
