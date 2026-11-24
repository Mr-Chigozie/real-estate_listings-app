import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const KEY = '9jl_onboarding';
export const EMPTY_ONBOARDING = { answers: {}, step: null, completed: false };

export function readLocalOnboarding() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function writeLocal(value) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable: progress still lives in memory (and on the server when signed in).
  }
}

function pushToServer(state) {
  return api('/onboarding', {
    method: 'PUT',
    body: { answers: state.answers, step: state.step, completed: state.completed },
  });
}

/*
 * Progress is always written to this browser. When signed in it is also saved to the
 * account, so it resumes on any device. Anything answered while signed out ("unsynced")
 * is carried into the account the moment the person signs up or signs in.
 */
export function useOnboarding() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [state, setState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle'); // idle | saving | saved | local | error
  // Mirrors state so consecutive saves always build on the latest answers.
  const stateRef = useRef(null);
  const commit = useCallback((next) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);

    (async () => {
      let local = readLocalOnboarding();
      // Never hand one person's answers to another account on a shared device.
      if (local?.userId && local.userId !== userId) local = null;

      let next = local || EMPTY_ONBOARDING;
      if (userId) {
        try {
          if (local && !local.synced) {
            next = (await pushToServer(local)).onboarding;
          } else {
            next = (await api('/onboarding')).onboarding || EMPTY_ONBOARDING;
          }
          next = { ...next, synced: true };
        } catch {
          setSaveStatus('error');
        }
        next = { ...next, userId };
        writeLocal(next);
      }
      if (!cancelled) {
        commit(next);
        setLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, commit]);

  // patch: an object, or a function of the latest state returning one.
  // The browser copy is written immediately; the server copy is debounced so typing doesn't spam requests.
  const pushTimer = useRef(null);
  const save = useCallback(
    (patch) => {
      const changes = typeof patch === 'function' ? patch(stateRef.current) : patch;
      const snapshot = { ...stateRef.current, ...changes, userId, synced: false, updatedAt: new Date().toISOString() };
      commit(snapshot);
      writeLocal(snapshot);
      if (!userId) return setSaveStatus('local');

      setSaveStatus('saving');
      clearTimeout(pushTimer.current);
      pushTimer.current = setTimeout(async () => {
        const latest = stateRef.current;
        try {
          await pushToServer(latest);
          if (stateRef.current === latest) writeLocal({ ...latest, synced: true });
          setSaveStatus('saved');
        } catch {
          setSaveStatus('error');
        }
      }, 500);
    },
    [userId, commit],
  );

  const reset = useCallback(async () => {
    clearTimeout(pushTimer.current);
    const fresh = { ...EMPTY_ONBOARDING, userId, synced: true };
    writeLocal(fresh);
    commit(fresh);
    setSaveStatus('idle');
    if (userId) await api('/onboarding', { method: 'DELETE' }).catch(() => {});
  }, [userId, commit]);

  return { state, loaded, save, reset, saveStatus, userId };
}

// Lightweight read for banners elsewhere in the app.
export function useOnboardingSnapshot() {
  const { user, loading } = useAuth();
  const [snapshot, setSnapshot] = useState(undefined);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      const local = readLocalOnboarding();
      setSnapshot(local && !local.userId ? local : null);
      return;
    }
    api('/onboarding').then((d) => setSnapshot(d.onboarding)).catch(() => setSnapshot(null));
  }, [user, loading]);

  return snapshot;
}
