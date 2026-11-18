import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { resetCache } from './store';

const AuthCtx = createContext({ admin: false, ready: false });
const ToastCtx = createContext(() => {});

export const useAuth = () => useContext(AuthCtx);
export const useToast = () => useContext(ToastCtx);

export function Providers({ children }) {
  const [admin, setAdmin] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const timer = useRef();

  const toast = useCallback((msg) => {
    setMessage(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 4000);
  }, []);

  useEffect(() => {
    api.get('me').then((r) => setAdmin(r.admin)).catch(() => {}).finally(() => setReady(true));
    const expired = () => {
      setAdmin(false);
      toast('Sua sessão expirou. Entre novamente.');
    };
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, [toast]);

  const auth = useMemo(
    () => ({
      admin,
      ready,
      login: async (password) => {
        await api.post('login', { password });
        setAdmin(true);
      },
      logout: async () => {
        await api.post('logout');
        setAdmin(false);
        resetCache();
      },
    }),
    [admin, ready],
  );

  return (
    <AuthCtx.Provider value={auth}>
      <ToastCtx.Provider value={toast}>
        {children}
        <div className="toast" role="status" aria-live="polite" hidden={!message}>
          {message}
        </div>
      </ToastCtx.Provider>
    </AuthCtx.Provider>
  );
}
