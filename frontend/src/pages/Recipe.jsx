import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import Layout from '../components/Layout';
import { CartIcon, HeartIcon, LinkIcon } from '../components/Icons';
import { Loading, Polaroid, Qty, useDeleteRecipe, useToggleFavorite } from '../components/bits';
import { useAuth, useToast } from '../context';
import { NUTRITION, scaleQty } from '../format';
import { useData } from '../store';

function useHave(id) {
  const key = `have:${id}`;
  const [have, setHave] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  });
  const toggle = (k) => setHave((prev) => {
    const next = { ...prev, [k]: !prev[k] };
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
    return next;
  });
  return [have, toggle];
}

/** True once the photo is downloaded (or there is none / it failed), so the page can appear all at once. */
function usePhotoReady(src) {
  const [ready, setReady] = useState(!src);
  useEffect(() => {
    if (!src) { setReady(true); return undefined; }
    setReady(false);
    const img = new Image();
    const done = () => setReady(true);
    img.onload = done;
    img.onerror = done;
    img.src = src;
    if (img.complete) done();
    const t = setTimeout(done, 8000); // never hold the page hostage to a slow photo
    return () => { clearTimeout(t); img.onload = null; img.onerror = null; };
  }, [src]);
  return ready;
}

/** A mouse and a browser tab: open the linked recipe in a new tab. On the phone / installed app there are no tabs. */
const hasTabs = () => typeof window.matchMedia === 'function'
  && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  && !window.matchMedia('(display-mode: standalone)').matches;

/** Link from an ingredient to another recipe. Without tabs it opens in place and the page offers a way back. */
function RecipeRef({ rid, from, name }) {
  const to = `/receitas/${rid}`;
  const label = `Abrir a receita ${name}`;
  if (hasTabs()) {
    return <a href={to} target="_blank" rel="noopener noreferrer" className="ing-link" aria-label={label} title="Abrir a receita em outra aba"><LinkIcon size={16} /></a>;
  }
  return <Link to={to} state={{ from }} className="ing-link" aria-label={label} title="Ver a receita"><LinkIcon size={16} /></Link>;
}

export default function Recipe() {
  const { id } = useParams();
  const { data: r, error, loading } = useData(`recipes/${id}`);
  const photoReady = usePhotoReady(r?.img);
  if (loading || (r && !photoReady)) return <Layout><Loading screen message="Carregando receita…" /></Layout>;
  if (!r) {
    return (
      <Layout>
        <div className="wrap page">
          <Loading error={error && error.status !== 404} empty="Receita não encontrada." />
        </div>
      </Layout>
    );
  }
  return <RecipeView key={r.id} r={r} />;
}

function RecipeView({ r }) {
  const { admin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const from = useLocation().state?.from; // set when we got here from an ingredient link in another recipe
  const toggleFav = useToggleFavorite();
  const del = useDeleteRecipe();
  const [serves, setServes] = useState(r.servesN);
  const [have, toggleHave] = useHave(r.id);
  const [adding, setAdding] = useState(false);

  // Counts (4 porções) move by 1, or 2 when there are many; measures (200 ml, 1200 g) move by half the recipe.
  const step = r.servesN >= 100 ? Math.round(r.servesN / 2) : r.servesN >= 8 ? 2 : 1;
  const minServes = r.servesN >= 100 ? step : 1;
  const k = serves / r.servesN;
  const every = useData('recipes'); // an ingredient can link to another recipe, unless that one was deleted
  const exists = new Set((every.data || []).map((x) => x.id));
  const sections = r.sections.map((s, si) => ({
    title: s.title,
    items: s.items.map((it, ii) => ({
      key: `${si}-${ii}`,
      qty: scaleQty(it.q, k, it.t),
      name: it.t,
      rid: exists.has(it.rid) ? it.rid : null,
    })),
  }));
  const missing = sections.flatMap((s) => s.items).filter((i) => !have[i.key]);

  async function addToList() {
    setAdding(true);
    try {
      await api.put(`shopping/recipes/${r.id}`, { items: missing.map((i) => ({ qty: i.qty, name: i.name })) });
      navigate('/lista');
    } catch {
      toast('Não foi possível adicionar à lista.');
      setAdding(false);
    }
  }

  const hero = (
    <section className="wrap hero hero-recipe">
      <div className="hero-text">
        <p className="kicker">{r.catName.toLowerCase()}</p>
        <h1 className="title big">{r.name}</h1>
        <div className="stats">
          {r.time && <span><b>{r.time}</b>preparo</span>}
          <span><b>{r.servesN}</b>{r.servesUnit}</span>
          <span><b>{r.difficulty}</b>dificuldade</span>
        </div>
        {admin && (
          <div className="actions">
            <button type="button" className={`pill ${r.fav ? 'gold' : ''}`} onClick={() => toggleFav(r.id, !r.fav)}>
              <HeartIcon filled={false} size={18} width={2} />
              {r.fav ? 'Favorita' : 'Favoritar'}
            </button>
            <Link to={`/receitas/${r.id}/editar`} className="pill">Editar</Link>
            <button type="button" className="pill danger-dark" onClick={() => del(r, () => navigate('/'))}>Excluir</button>
          </div>
        )}
        {from && <button type="button" className="back-link" onClick={() => navigate(-1)}>← Voltar para {from.name}</button>}
      </div>
      <div className="hero-photo">
        <Polaroid src={r.img} alt={r.name} tilt={1.5} more={(r.photos || []).map((p) => p.img)}
          dates={[r.imgDate, ...(r.photos || []).map((p) => p.date)]} />
      </div>
    </section>
  );

  return (
    <Layout hero={hero} full>
      <section className="wrap page recipe-body">
        <aside className="side">
          <div className="panel">
            <div className="panel-head">
              <h2 className="h2 sm">Ingredientes</h2>
              <div className="stepper">
                <button type="button" aria-label={`Menos ${r.servesUnit}`} onClick={() => setServes((s) => Math.max(minServes, s - step))}>−</button>
                <span>{serves} {r.servesUnit}</span>
                <button type="button" aria-label={`Mais ${r.servesUnit}`} onClick={() => setServes((s) => Math.min(Math.max(40, r.servesN * 4), s + step))}>+</button>
              </div>
            </div>
            <p className="hint">Marque o que você já tem em casa.</p>
            {sections.map((s, si) => (
              <div key={si}>
                {s.title && <p className="group-title">{s.title}</p>}
                {s.items.map((i) => (
                  <label key={i.key} className={`check ${have[i.key] ? 'done' : ''}`}>
                    <input type="checkbox" checked={!!have[i.key]} onChange={() => toggleHave(i.key)} />
                    <span>
                      <Qty value={i.qty} /> {i.name}
                      {i.rid && <RecipeRef rid={i.rid} from={{ id: r.id, name: r.name }} name={i.name} />}
                    </span>
                  </label>
                ))}
              </div>
            ))}
            {admin && missing.length > 0 && (
              <button type="button" className="add-list" onClick={addToList} disabled={adding}>
                <CartIcon size={18} />
                Adicionar {missing.length} {missing.length === 1 ? 'item' : 'itens'} à lista de compras
              </button>
            )}
          </div>
          {r.nutrition && (
            <div className="panel">
              <div className="panel-head tight">
                <h2 className="h2 xs">Tabela nutricional</h2>
                {r.nutrition.serving && <span className="hint inline">por {r.nutrition.serving}</span>}
              </div>
              <dl className="nutri">
                {NUTRITION.filter((n) => r.nutrition.values[n.key]).map((n) => (
                  <div key={n.key}>
                    <dt>{n.label}</dt>
                    <dd>{r.nutrition.values[n.key]} {n.unit}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </aside>
        <div className="steps">
          <h2 className="h2">Modo de preparo</h2>
          {r.steps.map((sec, si) => (
            <div className="step-group" key={si}>
              {sec.title && <p className="group-title">{sec.title}</p>}
              <ol>
                {sec.items.map((s, i) => (
                  <li key={i}>
                    <span className="num">{i + 1}</span>
                    <p>{s}</p>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>
    </Layout>
  );
}
