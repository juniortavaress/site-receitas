import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth, useConfirm, useToast } from '../context';
import { FRACTION_PARTS } from '../format';
import { forget, refresh, setData, setWhere } from '../store';
import { HeartIcon, PencilIcon, TrashIcon } from './Icons';

/** The site's bowl-with-steam mark; the steam rises when `steaming` (used while loading). */
export function PotIcon({ size = 44, steaming = false }) {
  return (
    <svg className={steaming ? 'pot steaming' : 'pot'} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h18a0 0 0 0 1 0 0 9 7 0 0 1-9 7 9 7 0 0 1-9-7z" />
      <path className="steam s1" d="M8 8c0-2 2-2 2-4" /><path className="steam s2" d="M13 8c0-2 2-2 2-4" />
    </svg>
  );
}

export function Photo({ src, alt = '', className = '', busy, ...rest }) {
  if (!src) {
    return (
      <div className={`ph ${className}`} role="img" aria-label={alt || 'sem foto'}>
        <PotIcon steaming={busy} />
      </div>
    );
  }
  return <img className={className} src={src} alt={alt} decoding="async" {...rest} />;
}

/** A photo that shows the loading bowl until the picture has actually arrived. */
function WaitPhoto({ src, alt, className }) {
  const [ready, setReady] = useState(false);
  const ref = useRef(null);
  // Layout effect: a cached photo is marked ready before the first paint, so the bowl never flashes.
  useLayoutEffect(() => {
    setReady(!!(ref.current?.complete && ref.current.naturalWidth));
  }, [src]);
  return (
    <div className={`photo-wait ${ready ? 'ready' : ''}`}>
      <img ref={ref} className={className} src={src} alt={alt} decoding="async" onLoad={() => setReady(true)} onError={() => setReady(true)} />
      <div className="ph wait-ph" aria-hidden="true"><PotIcon steaming /></div>
    </div>
  );
}

export function Polaroid({ src, alt, to, tilt = -1.5, className = '', busy }) {
  const inner = (
    <>
      {src ? <WaitPhoto src={src} alt={alt} className="polaroid-img" /> : <Photo alt={alt} className="polaroid-img" busy={busy} />}
      <p className="polaroid-cap">{alt}</p>
    </>
  );
  const style = { '--tilt': `${tilt}deg` };
  return to ? (
    <Link to={to} className={`polaroid ${className}`} style={style}>{inner}</Link>
  ) : (
    <div className={`polaroid ${className}`} style={style}>{inner}</div>
  );
}

/** Optimistic favourite toggle shared by the home, favourites and recipe pages. */
export function useToggleFavorite() {
  const toast = useToast();
  return async (id, fav) => {
    const apply = (value) => {
      setWhere((k) => k === 'recipes' || k.startsWith('recipes?'), (list) =>
        list.map((r) => (r.id === id ? { ...r, fav: value } : r)));
      setData(`recipes/${id}`, (r) => ({ ...r, fav: value }));
    };
    apply(fav);
    try {
      await api.put(`recipes/${id}/favorite`, { fav });
    } catch (e) {
      apply(!fav);
      toast(e.status === 401 ? 'Entre para favoritar receitas.' : 'Não foi possível salvar. Tente de novo.');
    }
  };
}

/** Confirm, delete a recipe and refresh every list that showed it. `onDone` runs before caches refresh. */
export function useDeleteRecipe() {
  const toast = useToast();
  const confirm = useConfirm();
  return async (recipe, onDone) => {
    const yes = await confirm({
      title: `Excluir "${recipe.name}"?`, message: 'A receita será apagada e não dá para desfazer.', confirmLabel: 'Excluir',
    });
    if (!yes) return;
    try {
      await api.del(`recipes/${recipe.id}`);
    } catch {
      toast('Não foi possível excluir.');
      return;
    }
    onDone?.();
    forget(`recipes/${recipe.id}`);
    refresh((k) => k.startsWith('recipes') || k === 'categories' || k === 'shopping');
  };
}

export function FavButton({ recipe, className = '' }) {
  const { admin } = useAuth();
  const toggle = useToggleFavorite();
  if (!admin) return recipe.fav ? <span className={`fav-btn static ${className}`} aria-label="Favorita"><HeartIcon filled /></span> : null;
  const label = recipe.fav ? 'Tirar das favoritas' : 'Marcar como favorita';
  return (
    <button type="button" className={`fav-btn ${className}`} aria-label={label} aria-pressed={recipe.fav} title={label}
      onClick={() => toggle(recipe.id, !recipe.fav)}>
      <HeartIcon filled={recipe.fav} />
    </button>
  );
}

export function RecipeCard({ recipe, onlyFavs }) {
  const { admin } = useAuth();
  const del = useDeleteRecipe();
  return (
    <div className="card">
      <Link to={`/receitas/${recipe.id}`} className="card-link">
        <Photo src={recipe.img} alt={recipe.name} className="card-img" loading="lazy" />
        <span className="card-text">
          <span className="cat-label">{recipe.catName.toLowerCase()}</span>
          <span className="card-title">{recipe.name}</span>
          <span className="card-meta">{[recipe.time, recipe.serves].filter(Boolean).join(' · ')}</span>
        </span>
      </Link>
      <div className="card-actions">
        <FavButton recipe={recipe} className={onlyFavs ? 'is-on' : ''} />
        {admin && (
          <>
            <Link to={`/receitas/${recipe.id}/editar`} className="fav-btn card-act" aria-label={`Editar ${recipe.name}`} title="Editar">
              <PencilIcon />
            </Link>
            <button type="button" className="fav-btn card-act" aria-label={`Excluir ${recipe.name}`} title="Excluir" onClick={() => del(recipe)}>
              <TrashIcon />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function Loading({ error, empty, message = 'Carregando…', screen }) {
  if (error) return <p className="state">Não foi possível carregar. Verifique a conexão e recarregue a página.</p>;
  if (empty) return <p className="state">{empty}</p>;
  return (
    <div className={`loading ${screen ? 'screen' : ''}`} role="status">
      <PotIcon size={64} steaming />
      <p>{message}</p>
    </div>
  );
}

/** A quantity like "1 ½" with the fraction drawn small, numerator over denominator. */
export function Qty({ value }) {
  if (!value) return null;
  const label = value.replace(/[¼½¾⅓⅔]/g, (f) => ` ${FRACTION_PARTS[f].join('/')}`).replace(/\s+/g, ' ').trim();
  return (
    <strong className="qty" aria-label={label}>
      {value.split(/([¼½¾⅓⅔])/).map((part, i) =>
        FRACTION_PARTS[part] ? (
          <span className="frac" key={i} aria-hidden="true">
            <span>{FRACTION_PARTS[part][0]}</span>
            <span>{FRACTION_PARTS[part][1]}</span>
          </span>
        ) : (
          <span key={i} aria-hidden="true">{part}</span>
        ),
      )}
    </strong>
  );
}
