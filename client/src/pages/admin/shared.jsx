import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../auth.jsx';
import { api } from '../../api.js';
import { useRefreshSettings } from '../../settings.jsx';
import { ErrorText } from '../../components/ui.jsx';
import './admin.css';

export function AdminLayout() {
  const { user } = useAuth();
  return (
    <div className="admin">
      {!user.two_factor && (
        <div className="notice">
          🔐 Your admin account doesn’t use two-step sign-in yet. Admin accounts can see ID documents and block users,
          so please <Link to="/account">turn it on</Link>.
        </div>
      )}
      <nav className="admin-nav" aria-label="Admin sections">
        <NavLink to="/admin" end>🛡️ Moderation</NavLink>
        <NavLink to="/admin/users">👥 Users</NavLink>
        <NavLink to="/admin/payments">💳 Payments</NavLink>
        <NavLink to="/admin/settings">⚙️ Settings</NavLink>
        <NavLink to="/admin/audit">📜 Audit log</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={`toggle-row ${disabled ? 'disabled' : ''}`}>
      <span className="toggle-text">
        <strong>{label}</strong>
        {description && <span className="fine">{description}</span>}
      </span>
      <span className="switch">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" aria-hidden="true" />
      </span>
    </label>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="admin-field">
      <span className="admin-label">{label}</span>
      {children}
      {hint && <span className="fine">{hint}</span>}
    </label>
  );
}

export const isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const pick = (obj, keys) => (keys ? Object.fromEntries(keys.map((k) => [k, obj[k]])) : obj);

/*
 * One saveable settings card. Keeps its own draft, shows Save/Discard only when
 * something changed, and refreshes the site-wide settings after saving.
 * `keys` limits the card to part of a section, so two cards can share one section
 * without saving over each other's unsaved edits.
 */
export function SettingsCard({ id, title, description, section, value, defaults, keys, onSaved, children }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const refreshPublic = useRefreshSettings();
  const dirty = !isEqual(pick(draft, keys), pick(value, keys));

  // When the saved value changes (e.g. the other card for this section saved), take it
  // in but keep any edits made in this card.
  useEffect(() => setDraft((prev) => ({ ...value, ...pick(prev, keys) })), [value]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body = { ...value, ...pick(draft, keys) };
      const res = await api(`/admin/settings/${section}`, { method: 'PUT', body });
      onSaved(res.settings);
      refreshPublic();
      setNotice(res.changes.length ? `Saved: ${res.changes.length} change${res.changes.length === 1 ? '' : 's'}` : 'Nothing changed');
      setTimeout(() => setNotice(''), 3500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id={id} className={`card settings-card ${dirty ? 'is-dirty' : ''}`}>
      <header className="settings-head">
        <div>
          <h2>{title}</h2>
          {description && <p className="fine">{description}</p>}
        </div>
        {defaults && !isEqual(pick(draft, keys), pick(defaults, keys)) && (
          <button type="button" className="btn btn-link fine" onClick={() => setDraft({ ...draft, ...pick(defaults, keys) })}>
            Restore defaults
          </button>
        )}
      </header>
      <div className="settings-body">{children(draft, setDraft)}</div>
      <footer className="settings-foot">
        <ErrorText error={error} />
        {notice && !dirty && <span className="ok-text">✓ {notice}</span>}
        {dirty && <span className="fine dirty-hint">Unsaved changes</span>}
        <div className="actions">
          {dirty && <button type="button" className="btn btn-sm" onClick={() => { setDraft(value); setError(''); }}>Discard</button>}
          <button type="button" className="btn btn-sm btn-primary" disabled={!dirty || busy} onClick={save}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </footer>
    </section>
  );
}

export function Pager({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages} · {total} total</span>
      <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

// Edits a list as one entry per line; empty lines are ignored.
export function LinesInput({ value, onChange, placeholder, rows = 5 }) {
  const [text, setText] = useState(value.join('\n'));
  useEffect(() => {
    if (!isEqual(text.split('\n').map((s) => s.trim()).filter(Boolean), value)) setText(value.join('\n'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <textarea
      rows={rows}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean));
      }}
    />
  );
}
