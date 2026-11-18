import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import LoginModal from './components/LoginModal';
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
  const [loginOpen, setLoginOpen] = useState(false);
  const onCancel = useRef(null);

  const toast = useCallback((msg) => {
    setMessage(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 4000);
  }, []);

  // Opens the login dialog over the current page; `cancel` (optional) runs if the user dismisses it.
  const openLogin = useCallback((cancel) => {
    onCancel.current = typeof cancel === 'function' ? cancel : null;
    setLoginOpen(true);
  }, []);
  const closeLogin = useCallback(() => {
    setLoginOpen(false);
    const cancel = onCancel.current;
    onCancel.current = null;
    cancel?.();
  }, []);

  useEffect(() => {
    api.get('me').then((r) => setAdmin(r.admin)).catch(() => {}).finally(() => setReady(true));
    const expired = () => {
      setAdmin(false);
      toast('Sua sessão expirou. Entre novamente.');
      openLogin();
    };
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, [toast, openLogin]);

  const auth = useMemo(
    () => ({
      admin,
      ready,
      openLogin,
      login: async (password) => {
        await api.post('login', { password });
        onCancel.current = null;
        setAdmin(true);
        setLoginOpen(false);
      },
      logout: async () => {
        await api.post('logout');
        setAdmin(false);
        resetCache();
      },
    }),
    [admin, ready, openLogin],
  );

  return (
    <AuthCtx.Provider value={auth}>
      <ToastCtx.Provider value={toast}>
        {children}
        {loginOpen && !admin && <LoginModal onClose={closeLogin} />}
        <div className="toast" role="status" aria-live="polite" hidden={!message}>
          {message}
        </div>
      </ToastCtx.Provider>
    </AuthCtx.Provider>
  );
}
