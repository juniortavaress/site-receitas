import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import Layout, { Hero } from '../components/Layout';
import { useAuth } from '../context';

export default function Login() {
  const { admin, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next');
  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (admin) return <Navigate to={target} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(password);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err.status === 429 ? 'Muitas tentativas. Aguarde um minuto.' : err.status === 503 ? 'Senha de administrador não configurada no servidor.' : 'Senha incorreta.');
      setBusy(false);
    }
  }

  return (
    <Layout hero={<Hero kicker="área do cozinheiro" title="Entrar" />}>
      <section className="wrap page">
        <form className="panel login" onSubmit={submit}>
          <label htmlFor="senha" className="field-label">Senha</label>
          <input id="senha" type="password" autoComplete="current-password" autoFocus value={password}
            onChange={(e) => setPassword(e.target.value)} className="input" />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="pill dark" disabled={busy || !password}>Entrar</button>
        </form>
      </section>
    </Layout>
  );
}
