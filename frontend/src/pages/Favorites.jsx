import Layout, { Hero } from '../components/Layout';
import { Loading, RecipeCard } from '../components/bits';
import { useData } from '../store';

export default function Favorites() {
  const { data, error, loading } = useData('recipes');
  const favs = (data || []).filter((r) => r.fav);
  return (
    <Layout hero={<Hero kicker={`${favs.length} ${favs.length === 1 ? 'receita' : 'receitas'}`} title="Favoritas" />}>
      <section className="wrap page">
        {loading || (error && !data) ? (
          <Loading error={error && !data} />
        ) : favs.length ? (
          <div className="grid">
            {favs.map((r) => <RecipeCard key={r.id} recipe={r} onlyFavs />)}
          </div>
        ) : (
          <p className="state">Você ainda não favoritou nenhuma receita.</p>
        )}
      </section>
    </Layout>
  );
}
