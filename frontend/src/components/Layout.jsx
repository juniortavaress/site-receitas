import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context';
import { BookIcon, CartIcon, GridIcon, HeartIcon, PlusIcon } from './Icons';

const LINKS = [
  { to: '/', label: 'Receitas', short: 'Receitas', icon: <BookIcon />, end: true },
  { to: '/categorias', label: 'Categorias', short: 'Categorias', icon: <GridIcon /> },
  { to: '/favoritas', label: 'Favoritas', short: 'Favoritas', icon: <HeartIcon size={22} /> },
  { to: '/lista', label: 'Lista de compras', short: 'Lista', icon: <CartIcon /> },
];

/** The browser's "install this app" prompt (Android / desktop Chrome); iOS installs from the share menu. */
function useInstall() {
  const [prompt, setPrompt] = useState(null);
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e); };
    const onInstalled = () => setPrompt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  return prompt && (async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); });
}

/** Dark "chalkboard" band with the header; `hero` renders inside it, `children` on paper below. */
export default function Layout({ hero, children, full }) {
  const { admin, ready, openLogin } = useAuth();
  const install = useInstall();
  return (
    <div className="shell">
      <div className={`band ${full ? 'full' : ''}`}>
        <header className="wrap top">
          <Link to="/" className="logo">
            Minhas <span>Receitas</span>
          </Link>
          <nav className="main-nav" aria-label="Principal">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end}>{l.label}</NavLink>
            ))}
          </nav>
          <div className="top-actions">
            {install && <button type="button" className="install-btn" onClick={install}>Instalar app</button>}
            {admin && (
              <Link to="/receitas/nova" className="btn-gold" aria-label="Nova receita" title="Nova receita">
                <span className="only-mobile"><PlusIcon /></span>
                <span className="only-desktop">Nova receita</span>
              </Link>
            )}
            {ready && !admin && <button type="button" className="login-link" onClick={openLogin}>Entrar</button>}
          </div>
        </header>
        {hero}
      </div>
      <main>{children}</main>
      <nav className="tabbar" aria-label="Menu">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end}>
            {l.icon}
            {l.short}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function Hero({ kicker, title, children }) {
  return (
    <section className="wrap hero-simple">
      {kicker && <p className="kicker">{kicker}</p>}
      <h1 className="title">{title}</h1>
      {children}
    </section>
  );
}
