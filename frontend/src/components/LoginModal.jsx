import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context';

/** Password dialog that can open on top of any page. Esc or a click outside cancels. */
export default function LoginModal({ onClose }) {
  const { login } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef();

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    input.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(password);
    } catch (err) {
      setError(
        err.status === 429 ? 'Muitas tentativas. Aguarde um minuto.'
          : err.status === 503 ? 'Senha de administrador não configurada no servidor.'
          : err.status === 401 ? 'Senha incorreta.'
          : 'Não foi possível falar com o servidor. Tente de novo em instantes.',
      );
      setBusy(false);
      input.current?.select();
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="login-title" onSubmit={submit}>
        <p className="kicker modal-kicker">área do cozinheiro</p>
        <h2 id="login-title" className="h2 sm">Entrar</h2>
        <label htmlFor="senha" className="field-label">Senha</label>
        <input id="senha" ref={input} type="password" autoComplete="current-password" className="input"
          value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row modal-actions">
          <button type="button" className="pill light" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pill dark" disabled={busy || !password}>Entrar</button>
        </div>
      </form>
    </div>
  );
}
