import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context';
import { BookIcon, CartIcon, GridIcon, HeartIcon, PlusIcon } from './Icons';

const LINKS = [
  { to: '/', label: 'Receitas', short: 'Receitas', icon: <BookIcon />, end: true },
  { to: '/categorias', label: 'Categorias', short: 'Categorias', icon: <GridIcon /> },
  { to: '/favoritas', label: 'Favoritas', short: 'Favoritas', icon: <HeartIcon size={22} /> },
  { to: '/lista', label: 'Lista de compras', short: 'Lista', icon: <CartIcon /> },
];

/** Dark "chalkboard" band with the header; `hero` renders inside it, `children` on paper below. */
export default function Layout({ hero, children }) {
  const { admin, ready, logout } = useAuth();
  return (
    <div className="shell">
      <div className="band">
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
            {admin && (
              <Link to="/receitas/nova" className="btn-gold" aria-label="Nova receita" title="Nova receita">
                <span className="only-mobile"><PlusIcon /></span>
                <span className="only-desktop">Nova receita</span>
              </Link>
            )}
            {ready && !admin && <Link to="/entrar" className="login-link">Entrar</Link>}
          </div>
        </header>
        {hero}
      </div>
      <main>{children}</main>
      <footer className="wrap foot">
        {admin && <button type="button" className="link-btn" onClick={logout}>Sair</button>}
      </footer>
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
