import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth, useConfirm, useToast } from '../context';
import { FRACTION_PARTS } from '../format';
import { forget, refresh, setData, setWhere } from '../store';
import { AlertIcon, HeartIcon, PencilIcon, TrashIcon } from './Icons';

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

/**
 * The cover plus the other photos in an endless row: a copy of the last photo sits before the first and a
 * copy of the first after the last, so there is a photo on both sides from the start. When a swipe lands on
 * a copy, the row jumps (unseen) to the real photo.
 */
function Gallery({ srcs, alt, onAt }) {
  const n = srcs.length;
  const slides = [srcs[n - 1], ...srcs, srcs[0]];
  const track = useRef(null);
  const idle = useRef(null);
  const [at, setAt] = useState(0); // real photo in view, 0..n-1
  const width = () => track.current?.clientWidth || 1;
  const jump = (slide) => { if (track.current) track.current.scrollTo?.({ left: slide * width(), behavior: 'instant' }); };
  useLayoutEffect(() => {
    jump(1); // start on the cover, with a photo on each side
    const onResize = () => jump(Math.round(track.current.scrollLeft / width()) || 1);
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); clearTimeout(idle.current); };
  }, []);
  const go = (slide, e) => {
    e?.preventDefault(); // inside a link (the home cover): the arrows and dots must not open the recipe
    e?.stopPropagation();
    track.current?.scrollTo?.({ left: slide * width(), behavior: 'smooth' });
  };
  const onScroll = () => {
    const el = track.current;
    const slide = Math.round(el.scrollLeft / width());
    const real = ((slide - 1) % n + n) % n;
    setAt(real);
    onAt?.(real);
    // Reaching either copy: move by exactly one lap to the identical real photo. The picture on screen does
    // not change, so this is invisible even in the middle of a swipe.
    const lap = n * width();
    if (el.scrollLeft < 1) el.scrollTo?.({ left: el.scrollLeft + lap, behavior: 'instant' });
    else if (el.scrollLeft > lap + width() - 1) el.scrollTo?.({ left: el.scrollLeft - lap, behavior: 'instant' });
    clearTimeout(idle.current);
    idle.current = setTimeout(() => { // scrolling has stopped: leave a copy for the real photo
      const now = Math.round(track.current.scrollLeft / width());
      if (now === 0) jump(n);
      else if (now === n + 1) jump(1);
    }, 120);
  };
  return (
    <div className="gallery" role="group" aria-roledescription="carrossel" aria-label={`Fotos de ${alt}`}>
      <div className="gallery-track" ref={track} onScroll={onScroll}>
        {slides.map((src, i) => {
          const real = i >= 1 && i <= n;
          return (
            <div className="gallery-slide" key={i} aria-hidden={real ? undefined : true}
              aria-label={real ? `Foto ${i} de ${n}` : undefined}>
              <img className="polaroid-img" src={src} alt={real ? (i === 1 ? alt : `${alt}, foto ${i}`) : ''} decoding="async" draggable={false} />
            </div>
          );
        })}
      </div>
      <button type="button" className="gallery-arrow prev" aria-label="Foto anterior" onClick={(e) => go(at, e)}>‹</button>
      <button type="button" className="gallery-arrow next" aria-label="Próxima foto" onClick={(e) => go(at + 2, e)}>›</button>
      <div className="gallery-dots">
        {srcs.map((src, i) => (
          <button type="button" key={src} className={i === at ? 'on' : ''} aria-label={`Ir para a foto ${i + 1}`}
            aria-current={i === at} onClick={(e) => go(i + 1, e)} />
        ))}
      </div>
    </div>
  );
}

/** '2025-08-15' -> '15/08/2025' (no Date object: that would shift the day with the time zone). */
export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** `dates` lines up with [src, ...more]: the date of each photo (null = unknown), shown for the photo in view. */
export function Polaroid({ src, alt, to, tilt = -1.5, className = '', busy, more = [], dates = [] }) {
  const [at, setAt] = useState(0);
  const when = fmtDate(dates[Math.min(at, more.length)]);
  const inner = (
    <>
      <div className="polaroid-photo">
      {src && more.length ? <Gallery srcs={[src, ...more]} alt={alt} onAt={setAt} />
        : src ? <WaitPhoto src={src} alt={alt} className="polaroid-img" /> : <Photo alt={alt} className="polaroid-img" busy={busy} />}
      {src && when && <span className="photo-date">{when}</span>}
      </div>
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

/** The cover and the other photos side by side (swipe), with dots to switch; no arrows. */
function CardPhotos({ recipe }) {
  const srcs = [recipe.img, ...(recipe.more || [])];
  const track = useRef(null);
  const [at, setAt] = useState(0);
  if (!recipe.img || srcs.length < 2) return <Photo src={recipe.img} alt={recipe.name} className="card-img" loading="lazy" />;
  const width = () => track.current?.clientWidth || 1;
  const onScroll = () => setAt(Math.min(srcs.length - 1, Math.round(track.current.scrollLeft / width())));
  const go = (e, i) => {
    e.preventDefault(); // the card is a link; the dots must not open the recipe
    e.stopPropagation();
    track.current?.scrollTo?.({ left: i * width(), behavior: 'smooth' });
  };
  return (
    <div className="card-photos">
      <div className="card-track" ref={track} onScroll={onScroll}>
        {srcs.map((s, i) => (
          <img key={s} className="card-img" src={s} alt={i === 0 ? recipe.name : `${recipe.name}, foto ${i + 1}`}
            loading="lazy" decoding="async" draggable={false} />
        ))}
      </div>
      <div className="card-dots">
        {srcs.map((s, i) => (
          <button type="button" key={s} className={i === at ? 'on' : ''} aria-label={`Ver a foto ${i + 1} de ${recipe.name}`}
            aria-current={i === at} onClick={(e) => go(e, i)} />
        ))}
      </div>
    </div>
  );
}

export function RecipeCard({ recipe, onlyFavs }) {
  const { admin } = useAuth();
  const del = useDeleteRecipe();
  return (
    <div className="card">
      <Link to={`/receitas/${recipe.id}`} className="card-link">
        <div className="card-media">
          <CardPhotos recipe={recipe} />
          {admin && recipe.missing?.length > 0 && (
            <span className="card-incomplete" role="img" title={`Faltam: ${recipe.missing.join(' e ')}`}
              aria-label={`Receita incompleta, faltam: ${recipe.missing.join(' e ')}`}>
              <AlertIcon />
            </span>
          )}
        </div>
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
