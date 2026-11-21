import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { Loading, Polaroid, RecipeCard } from '../components/bits';
import { SearchIcon } from '../components/Icons';
import { useAuth } from '../context';
import { dayIndex, plain } from '../format';
import { useData } from '../store';

export default function Home() {
  const { admin } = useAuth();
  const [params, setParams] = useSearchParams();
  const cat = params.get('c') || '';
  const [text, setText] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const all = useData('recipes');
  const found = useData(q ? `recipes?q=${encodeURIComponent(q)}` : null);
  const cats = useData('categories');

  // Keep showing the previous results while a new search is in flight, so typing never blanks the grid.
  const lastFound = useRef();
  if (found.data) lastFound.current = found.data;
  const base = all.data || [];
  // First search ever: filter the already-loaded list by name until the server answers.
  const local = q && all.data ? all.data.filter((r) => plain(r.name).includes(plain(q))) : undefined;
  const source = q ? found.data || lastFound.current || local : all.data;
  const shown = (source || []).filter((r) => !cat || r.cat === cat);
  // The cover is a photo: only recipes that have one can be "Receita do dia".
  const withPhoto = base.filter((r) => r.img);
  const featured = withPhoto.length ? withPhoto[dayIndex() % withPhoto.length] : null;

  const hero = (
    <section className="wrap hero">
      <div className="hero-text">
        {featured && (
          <div className="hero-feature">
            <p className="kicker">Receita do dia</p>
            <h1 className="title big">{featured.name}</h1>
            <p className="hero-meta">
              {[featured.catName, featured.time, featured.serves].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}
        {!featured && all.loading && (
          <div className="hero-feature">
            <p className="kicker">Receita do dia</p>
            <h1 className="title big">Carregando suas receitas…</h1>
            <p className="hero-meta">&nbsp;</p>
          </div>
        )}
        {!featured && !all.loading && <h1 className="title big">Minhas receitas</h1>}
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}>
          <label htmlFor="busca" className="search-label">O que vamos fazer hoje?</label>
          <div className="search-box">
            <SearchIcon />
            <input id="busca" type="search" placeholder={window.matchMedia?.('(max-width: 720px)').matches ? 'Nome ou ingrediente' : 'Buscar por nome ou ingrediente'} value={text}
              onChange={(e) => setText(e.target.value)} />
            <button type="submit">Buscar</button>
          </div>
        </form>
      </div>
      {featured && (
        <div className="hero-photo">
          <Polaroid to={`/receitas/${featured.id}`} src={featured.img} alt={featured.name} more={featured.more || []}
            dates={[featured.imgDate, ...(featured.moreDates || [])]} />
        </div>
      )}
      {!featured && all.loading && (
        <div className="hero-photo">
          <Polaroid alt="Carregando suas receitas…" busy />
        </div>
      )}
    </section>
  );

  const loading = !source && (q ? found.loading : all.loading);
  return (
    <Layout hero={hero} full>
      <section className="wrap page">
        <div className="section-head">
          <h2 className="h2">{q ? `Resultados para “${q}”` : 'Minhas receitas'}</h2>
          <div className="chips">
            <button type="button" className={!cat ? 'on' : ''} onClick={() => setParams({})}>Todas{all.data ? ` (${base.length})` : ''}</button>
            {(cats.data || []).map((c) => (
              <button type="button" key={c.slug} className={cat === c.slug ? 'on' : ''}
                onClick={() => setParams({ c: c.slug })}>{c.name}</button>
            ))}
          </div>
        </div>
        {loading || (all.error && !all.data) ? (
          <Loading error={all.error && !all.data} />
        ) : shown.length ? (
          <div className="grid">
            {shown.map((r) => <RecipeCard key={r.id} recipe={r} />)}
          </div>
        ) : (
          <p className="state">
            {q || cat ? 'Nenhuma receita encontrada.' : 'Ainda não há receitas. '}
            {!q && !cat && admin && <Link to="/receitas/nova">Criar a primeira</Link>}
          </p>
        )}
      </section>
    </Layout>
  );
}
