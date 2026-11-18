import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context';
import Categories from './pages/Categories';
import Favorites from './pages/Favorites';
import Home from './pages/Home';
import Recipe from './pages/Recipe';

const loaders = [() => import('./pages/RecipeForm'), () => import('./pages/Shopping'), () => import('./pages/Login')];
const [RecipeForm, Shopping, Login] = loaders.map((load) => lazy(load));

// Warm the lazy chunks once the first screen is idle, so navigating never shows a blank gap.
const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 800));
idle(() => loaders.forEach((load) => load()));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function RequireAdmin({ children }) {
  const { admin, ready } = useAuth();
  const { pathname } = useLocation();
  if (!ready) return null;
  return admin ? children : <Navigate to={`/entrar?next=${encodeURIComponent(pathname)}`} replace />;
}

export default function App() {
  return (
    <Suspense fallback={null}>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/receitas/nova" element={<RequireAdmin><RecipeForm /></RequireAdmin>} />
        <Route path="/receitas/:id" element={<Recipe />} />
        <Route path="/receitas/:id/editar" element={<RequireAdmin><RecipeForm /></RequireAdmin>} />
        <Route path="/categorias" element={<Categories />} />
        <Route path="/favoritas" element={<Favorites />} />
        <Route path="/lista" element={<Shopping />} />
        <Route path="/entrar" element={<Login />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
