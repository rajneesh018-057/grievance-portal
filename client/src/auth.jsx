import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setToken, hasToken } from './api.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(hasToken());

  useEffect(() => {
    if (!hasToken()) return;
    api.get('/auth/me').then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const onExpired = () => { setUser(null); qc.clear(); };
    window.addEventListener('auth-expired', onExpired);
    return () => window.removeEventListener('auth-expired', onExpired);
  }, [qc]);

  const login = useCallback(async (email, password) => {
    const r = await api.post('/auth/login', { email, password });
    setToken(r.token);
    qc.clear();
    setUser(r.user);
    return r.user;
  }, [qc]);
  const signup = useCallback(async (details) => {
    const r = await api.post('/auth/signup', details);
    setToken(r.token);
    qc.clear();
    setUser(r.user);
    return r.user;
  }, [qc]);
  const logout = useCallback(() => { setToken(null); qc.clear(); setUser(null); }, [qc]);

  return <AuthCtx.Provider value={{ user, loading, login, signup, logout }}>{children}</AuthCtx.Provider>;
}
