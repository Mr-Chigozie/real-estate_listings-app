import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getToken()));

  const refresh = useCallback(async () => {
    if (!getToken()) return setUser(null);
    try {
      const { user } = await api('/auth/me');
      setUser(user);
    } catch (err) {
      // 401: signed out or session revoked. 403 here means the account was suspended.
      if (err.status === 401 || err.status === 403) setToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  // Returns the user, or { twoFactorTicket } when the account needs an authenticator code next.
  const signIn = useCallback(async (path, body) => {
    const res = await api(path, { method: 'POST', body });
    if (res.twoFactorRequired) return { twoFactorTicket: res.ticket };
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const value = {
    user,
    loading,
    refresh,
    setUser,
    login: (email, password) => signIn('/auth/login', { email, password }),
    verifyTwoFactor: (ticket, code) => signIn('/auth/2fa/verify', { ticket, code }),
    register: (data) => signIn('/auth/register', data),
    logout: () => {
      setToken(null);
      setUser(null);
    },
    isAdvertiser: user && ['agent', 'landlord'].includes(user.role),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
