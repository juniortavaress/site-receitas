import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Layout from './components/Layout';
import { useAuth } from './context';
import Categories from './pages/Categories';
import Favorites from './pages/Favorites';
import Home from './pages/Home';
import Recipe from './pages/Recipe';
import RecipeForm from './pages/RecipeForm';
import Shopping from './pages/Shopping';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

const TABS = ['/', '/categorias', '/favoritas', '/lista'];

/** Phone only: swipe left/right on the four main pages to move between them, like the tab bar. */
function SwipeTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const index = TABS.indexOf(pathname);
    if (index < 0) return undefined;
    let start = null;
    // Don't hijack swipes that belong to something else: scrollable rows (category chips), fields, dialogs.
    const blocked = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.matches?.('input, textarea, select, [role="dialog"]')) return true;
        const x = getComputedStyle(n).overflowX;
        if ((x === 'auto' || x === 'scroll') && n.scrollWidth > n.clientWidth) return true;
      }
      return false;
    };
    const onStart = (e) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && !blocked(e.target) ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e) => {
      if (!start || !window.matchMedia('(max-width: 720px)').matches) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      start = null;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return; // short or mostly vertical: a scroll
      const next = TABS[index + (dx < 0 ? 1 : -1)];
      if (next) navigate(next);
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
    };
  }, [pathname, navigate]);
  return null;
}

function RequireAdmin({ children }) {
  const { admin, ready, openLogin } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (ready && !admin) openLogin(() => navigate('/', { replace: true }));
  }, [ready, admin, openLogin, navigate]);
  // Keep the header on screen while we wait, so the page never blanks out.
  return ready && admin ? children : <Layout />;
}

/** Old /entrar links: go home and ask for the password in the dialog. */
function LoginRedirect() {
  const { openLogin } = useAuth();
  useEffect(() => openLogin(), [openLogin]);
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <SwipeTabs />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/receitas/nova" element={<RequireAdmin><RecipeForm /></RequireAdmin>} />
        <Route path="/receitas/:id" element={<Recipe />} />
        <Route path="/receitas/:id/editar" element={<RequireAdmin><RecipeForm /></RequireAdmin>} />
        <Route path="/categorias" element={<Categories />} />
        <Route path="/favoritas" element={<Favorites />} />
        <Route path="/lista" element={<Shopping />} />
        <Route path="/entrar" element={<LoginRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
