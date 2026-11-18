import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  centreAt, clampCrop, defaultCrop, heightOf, loadImage, moveCrop, resizeFromCorner, resizeFromEdge, roundCrop, zoomCrop,
} from '../lib/crop';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const HANDLE_NAMES = {
  nw: 'canto superior esquerdo', n: 'lado de cima', ne: 'canto superior direito', e: 'lado direito',
  se: 'canto inferior direito', s: 'lado de baixo', sw: 'canto inferior esquerdo', w: 'lado esquerdo',
};

/**
 * Shows the whole photo with a 4:3 box over it (everything outside the box is darkened). Drag the box to
 * move it, drag a corner to resize it. `source` is a File or a URL; `initial` is a stored crop.
 */
export default function PhotoCropper({ source, initial, onCancel, onConfirm }) {
  const wrap = useRef(null);
  const stage = useRef(null);
  const drag = useRef(null);
  const [img, setImg] = useState(null);
  const [crop, setCrop] = useState(null);
  const [size, setSize] = useState({ w: 0, h: 0 }); // stage size in screen px
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const dims = img ? { iw: img.naturalWidth, ih: img.naturalHeight } : null;

  useEffect(() => {
    let alive = true;
    loadImage(source).then(
      (i) => {
        if (!alive) return;
        const d = { iw: i.naturalWidth, ih: i.naturalHeight };
        setImg(i);
        setCrop(initial ? clampCrop(initial, d) : defaultCrop(d));
      },
      () => alive && setFailed(true),
    );
    return () => { alive = false; };
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the whole photo in the space available (never taller than ~55% of the screen).
  useLayoutEffect(() => {
    if (!img) return undefined;
    const fit = () => {
      const availW = wrap.current?.getBoundingClientRect().width || 600;
      const availH = Math.max(220, window.innerHeight * 0.55);
      const ar = img.naturalWidth / img.naturalHeight;
      const w = Math.min(availW, availH * ar);
      setSize({ w, h: w / ar });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [img]);

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onCancel]);

  const toPhoto = (e) => {
    const r = stage.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  function onPointerDown(e) {
    if (!crop) return;
    e.preventDefault();
    stage.current.setPointerCapture?.(e.pointerId);
    const corner = e.target.dataset?.corner;
    const p = toPhoto(e);
    if (corner) {
      drag.current = { mode: corner };
    } else {
      const inside = p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + heightOf(crop, dims);
      let start = crop;
      if (!inside) { // clicking outside the box jumps it there
        start = centreAt(crop, p.x, p.y, dims);
        setCrop(start);
      }
      drag.current = { mode: 'move', last: p };
    }
  }

  function onPointerMove(e) {
    const d = drag.current;
    if (!d || !crop) return;
    const p = toPhoto(e);
    if (d.mode === 'move') {
      const dx = p.x - d.last.x; // read now: the state updater below runs later
      const dy = p.y - d.last.y;
      d.last = p;
      setCrop((c) => moveCrop(c, dx, dy, dims));
    } else {
      setCrop((c) => (d.mode.length === 2 ? resizeFromCorner(c, d.mode, p, dims) : resizeFromEdge(c, d.mode, p, dims)));
    }
  }

  const onPointerUp = () => { drag.current = null; };

  function onKeyDown(e) {
    if (!crop) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      setCrop((c) => moveCrop(c, ...moves[e.key], dims));
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault();
      setCrop((c) => zoomCrop(c, e.key === '-' ? 0.93 : 1 / 0.93, dims));
    }
  }

  function confirm() {
    setBusy(true);
    onConfirm(roundCrop(crop), img);
  }

  const box = crop && dims
    ? { left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${heightOf(crop, dims) * 100}%` }
    : null;

  // Rendered on <body>: inside the page, its entrance animation would become the containing block of
  // `position: fixed` and push the dialog off-centre.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal crop-modal" role="dialog" aria-modal="true" aria-labelledby="crop-title">
        <p className="kicker modal-kicker">como vai aparecer</p>
        <h2 id="crop-title" className="h2 sm">Ajustar a foto</h2>
        <div ref={wrap} className="crop-wrap">
          <div
            ref={stage}
            className="crop-stage"
            style={size.w ? { width: size.w, height: size.h } : { aspectRatio: '4 / 3', width: '100%' }}
            tabIndex={0}
            role="group"
            aria-label="Foto inteira. A área clara é a parte que aparece no card. Arraste para mover, puxe os cantos para mudar o tamanho. Setas movem a área; + e - mudam o tamanho."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          >
            {img && <img src={img.src} alt="" draggable={false} />}
            {box && (
              <>
                {/* four dark bands around the box: everything outside the chosen area is dimmed */}
                <span className="crop-shade" style={{ left: 0, right: 0, top: 0, height: box.top }} aria-hidden="true" />
                <span className="crop-shade" style={{ left: 0, right: 0, bottom: 0, top: `${(crop.y + heightOf(crop, dims)) * 100}%` }} aria-hidden="true" />
                <span className="crop-shade" style={{ left: 0, width: box.left, top: box.top, height: box.height }} aria-hidden="true" />
                <span className="crop-shade" style={{ right: 0, left: `${(crop.x + crop.w) * 100}%`, top: box.top, height: box.height }} aria-hidden="true" />
              <div className="crop-box" style={box}>
                <span className="crop-grid" aria-hidden="true" />
                {HANDLES.map((h) => (
                  <span key={h} className={`crop-handle ${h}`} data-corner={h} title={`Puxar o ${HANDLE_NAMES[h]}`} aria-hidden="true" />
                ))}
              </div>
              </>
            )}
          </div>
        </div>
        {failed && <p className="error" role="alert">Não foi possível abrir essa imagem. Tente outra foto.</p>}
        <div className="row modal-actions">
          <button type="button" className="pill light" onClick={onCancel}>Cancelar</button>
          <button type="button" className="pill dark" onClick={confirm} disabled={!crop || busy || failed}>Usar este recorte</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
