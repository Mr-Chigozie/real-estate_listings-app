import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useAuth } from './auth.jsx';

// Which listings the signed-in user has saved, shared by every heart button on the page.
const SavedContext = createContext(null);

export function SavedProvider({ children }) {
  const { user } = useAuth();
  const [ids, setIds] = useState(() => new Set());

  useEffect(() => {
    if (!user) return setIds(new Set());
    api('/listings/saved/ids').then((d) => setIds(new Set(d.ids))).catch(() => {});
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useCallback(async (id) => {
    const wasSaved = ids.has(id);
    const flip = (on) => setIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
    flip(!wasSaved); // optimistic
    try {
      await api(`/listings/${id}/save`, { method: wasSaved ? 'DELETE' : 'POST' });
    } catch (err) {
      flip(wasSaved);
      throw err;
    }
    return !wasSaved;
  }, [ids]);

  return <SavedContext.Provider value={{ ids, toggle }}>{children}</SavedContext.Provider>;
}

export function useSaved() {
  return useContext(SavedContext);
}

// Heart button. Signed-out visitors are sent to sign in and brought back.
export function SaveButton({ listingId, className = '', withLabel = false }) {
  const { user } = useAuth();
  const { ids, toggle } = useSaved();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState('');
  const saved = ids.has(listingId);

  async function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!user) return navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    setError('');
    try {
      await toggle(listingId);
    } catch (err) {
      setError(err.message);
    }
  }

  const label = saved ? 'Remove from saved' : 'Save listing';
  return (
    <button type="button" className={`save-btn ${saved ? 'saved' : ''} ${className}`} onClick={onClick}
      aria-pressed={saved} aria-label={label} title={error || label}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.4 2.5.8-1.3 2.3-2.5 4.4-2.5 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"
          fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {withLabel && <span>{saved ? 'Saved' : 'Save'}</span>}
    </button>
  );
}
