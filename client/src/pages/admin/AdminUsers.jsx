import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { Empty, ErrorText, Loading, Modal, Status } from '../../components/ui.jsx';
import { formatDate } from '../../format.js';
import { Pager } from './shared.jsx';

const ROLES = { seeker: 'Renter / buyer', agent: 'Agent', landlord: 'Landlord', admin: 'Admin' };
const SUSPEND_REASONS = ['Fake or misleading listings', 'Asked for payment before inspection', 'Impersonating another person', 'Abusive messages', 'Spam'];

export default function AdminUsers() {
  const { user: me } = useAuth();
  const [filters, setFilters] = useState({ q: '', role: '', status: '', identity: '', page: 1 });
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { type: 'suspend' | 'plan', user }

  const load = useCallback(() => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
    api(`/admin/users?${qs}`).then(setData).catch((e) => setError(e.message));
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  // Debounced search box.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));

  async function act(path, body, method = 'POST') {
    setError('');
    try {
      await api(path, { method, body });
      load();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  function changeRole(u, role) {
    if (role === 'admin' && !window.confirm(`Make ${u.name} an admin? Admins can change every setting and block users.`)) return;
    act(`/admin/users/${u.id}/role`, { role }, 'PATCH');
  }

  return (
    <>
      <h1>Users</h1>
      <div className="admin-filters">
        <input type="search" placeholder="Search name, email, phone or business…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
        <select value={filters.role} onChange={setFilter('role')} aria-label="Role">
          <option value="">All roles</option>
          {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={filters.status} onChange={setFilter('status')} aria-label="Status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <select value={filters.identity} onChange={setFilter('identity')} aria-label="Identity">
          <option value="">Any ID status</option>
          <option value="verified">ID verified</option>
          <option value="pending">ID pending</option>
          <option value="unverified">ID not verified</option>
          <option value="rejected">ID rejected</option>
        </select>
      </div>
      <ErrorText error={error} />

      {!data ? <Loading /> : data.users.length === 0 ? <Empty>No users match.</Empty> : (
        <table className="table admin-table">
          <thead>
            <tr><th>User</th><th>Role</th><th>Status</th><th>ID</th><th>Plan</th><th>Activity</th><th /></tr>
          </thead>
          <tbody>
            {data.users.map((u) => {
              const isMe = u.id === me.id;
              const suspended = u.status === 'suspended';
              const paid = u.plan !== 'free' && u.plan_expires_at && new Date(u.plan_expires_at) > new Date();
              return (
                <tr key={u.id} className={suspended ? 'row-suspended' : ''}>
                  <td>
                    <strong>{u.name}</strong>{isMe && <span className="fine"> (you)</span>}
                    <div className="fine">{u.email} · {u.phone}</div>
                    {u.business_name && <div className="fine">{u.business_name}</div>}
                    <div className="fine">Joined {formatDate(u.created_at)}</div>
                  </td>
                  <td>
                    <select value={u.role} disabled={isMe} onChange={(e) => changeRole(u, e.target.value)} aria-label={`Role for ${u.name}`}>
                      {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td>
                    {suspended ? <span className="status status-rejected">Suspended</span> : <span className="status status-active">Active</span>}
                    {suspended && <div className="fine">{u.suspended_reason}<br />since {formatDate(u.suspended_at)}</div>}
                  </td>
                  <td>
                    <Status value={u.identity_status} />
                    {Number(u.two_factor) === 1 && <div className="fine" title="Uses two-step sign-in">🔐 2-step on</div>}
                  </td>
                  <td>
                    {paid ? <><strong>{u.plan}</strong><div className="fine">until {formatDate(u.plan_expires_at)}</div></> : 'free'}
                  </td>
                  <td className="fine">
                    {['agent', 'landlord'].includes(u.role) ? (
                      <>
                        <Link to={`/agents/${u.id}`}>{u.live_listings} live listing{Number(u.live_listings) === 1 ? '' : 's'}</Link>
                        {Number(u.open_reports) > 0 && <div className="warn">{u.open_reports} open report(s)</div>}
                        {Number(u.upheld_reports) > 0 && <div className="warn">{u.upheld_reports} upheld report(s)</div>}
                      </>
                    ) : '—'}
                  </td>
                  <td className="actions">
                    {!isMe && (suspended ? (
                      <button className="btn btn-sm" onClick={() => act(`/admin/users/${u.id}/unsuspend`)}>Unblock</button>
                    ) : (
                      <button className="btn btn-sm btn-danger" disabled={u.role === 'admin'} title={u.role === 'admin' ? 'Remove the admin role first' : undefined}
                        onClick={() => setModal({ type: 'suspend', user: u })}>Block</button>
                    ))}
                    {['agent', 'landlord'].includes(u.role) && (
                      <button className="btn btn-sm" onClick={() => setModal({ type: 'plan', user: u })}>Plan</button>
                    )}
                    {!isMe && (
                      <button className="btn btn-sm" title="Sign this person out on every device"
                        onClick={() => window.confirm(`Sign ${u.name} out on every device?`) && act(`/admin/users/${u.id}/revoke-sessions`)}>
                        Sign out
                      </button>
                    )}
                    {!isMe && Number(u.two_factor) === 1 && (
                      <button className="btn btn-sm" title="For someone who lost their phone and backup codes. Check who is asking first."
                        onClick={() => window.confirm(`Turn off two-step sign-in for ${u.name}? Only do this after confirming it is really them. They will be signed out everywhere and emailed.`) && act(`/admin/users/${u.id}/reset-2fa`)}>
                        Reset 2-step
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}

      {modal?.type === 'suspend' && (
        <SuspendModal user={modal.user} onClose={() => setModal(null)}
          onSubmit={async (reason) => (await act(`/admin/users/${modal.user.id}/suspend`, { reason })) && setModal(null)} />
      )}
      {modal?.type === 'plan' && (
        <PlanModal user={modal.user} onClose={() => setModal(null)}
          onSubmit={async (body) => (await act(`/admin/users/${modal.user.id}/plan`, body)) && setModal(null)} />
      )}
    </>
  );
}

function SuspendModal({ user, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Block ${user.name}`} onClose={onClose}>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSubmit(reason); setBusy(false); }}>
        <p className="fine">
          They’ll be signed out everywhere and can’t sign in. Their listings are hidden from search until you unblock them,
          and they’ll get an email with the reason.
        </p>
        <div className="suggestions">
          {SUSPEND_REASONS.map((r) => <button type="button" key={r} className="ob-chip-sm" onClick={() => setReason(r)}>{r}</button>)}
        </div>
        <label>Reason (shown to the user)<input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5} maxLength={255} /></label>
        <button className="btn btn-danger" disabled={busy || reason.trim().length < 5}>{busy ? 'Blocking…' : 'Block account'}</button>
      </form>
    </Modal>
  );
}

function PlanModal({ user, onClose, onSubmit }) {
  const [plan, setPlan] = useState('pro');
  const [days, setDays] = useState(30);
  return (
    <Modal title={`Plan for ${user.name}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSubmit({ plan, days }); }}>
        <p className="fine">Give a complimentary plan (for example to launch partners), or move someone back to Free. No payment is taken.</p>
        <label>Plan
          <select value={plan} onChange={(e) => setPlan(e.target.value)}>
            <option value="pro">Pro</option>
            <option value="agency">Agency</option>
            <option value="free">Free (remove paid plan now)</option>
          </select>
        </label>
        {plan !== 'free' && (
          <label>Days<input type="number" min={1} max={366} value={days} onChange={(e) => setDays(Number(e.target.value))} />
            <span className="fine">Added on top of any time left on the same plan.</span>
          </label>
        )}
        <button className="btn btn-primary">Apply</button>
      </form>
    </Modal>
  );
}
