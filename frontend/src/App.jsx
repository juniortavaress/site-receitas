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
