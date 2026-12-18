import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import ConfirmDialog from './components/ConfirmDialog';
import LoginModal from './components/LoginModal';
import { refresh, resetCache } from './store';

const AuthCtx = createContext({ admin: false, ready: false });
const ToastCtx = createContext(() => {});
const ConfirmCtx = createContext(async () => false);

export const useAuth = () => useContext(AuthCtx);
export const useToast = () => useContext(ToastCtx);
/** `await confirm({ title, message, confirmLabel })` -> true when the user agrees. */
export const useConfirm = () => useContext(ConfirmCtx);

export function Providers({ children }) {
  const [admin, setAdmin] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const timer = useRef();
  const [loginOpen, setLoginOpen] = useState(false);
  const onCancel = useRef(null);
  const [dialog, setDialog] = useState(null); // { options, resolve } while a confirmation is open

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
  const confirm = useCallback((options) => new Promise((resolve) => setDialog({ options, resolve })), []);
  const answer = useCallback((yes) => {
    setDialog((d) => {
      d?.resolve(yes);
      return null;
    });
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
        refresh(() => true); // the owner also sees unfinished recipes, which visitors' lists left out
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
        <ConfirmCtx.Provider value={confirm}>
        {children}
        {dialog && <ConfirmDialog {...dialog.options} onAnswer={answer} />}
        {loginOpen && !admin && <LoginModal onClose={closeLogin} />}
        <div className="toast" role="status" aria-live="polite" hidden={!message}>
          {message}
        </div>
        </ConfirmCtx.Provider>
      </ToastCtx.Provider>
    </AuthCtx.Provider>
  );
}
