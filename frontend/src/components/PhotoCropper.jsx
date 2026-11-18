import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_ZOOM, cropToBlob, initialView, loadImage, minScale, pan, sourceRect, zoomAt, zoomFactor,
} from '../lib/crop';

/** Modal to choose which part of a photo shows on the recipe card (a 4:3 window). */
export default function PhotoCropper({ file, onCancel, onConfirm }) {
  const frame = useRef(null);
  const pointers = useRef(new Map());
  const pinch = useRef(0);
  const [img, setImg] = useState(null);
  const [fw, setFw] = useState(0);
  const [view, setView] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    loadImage(file).then((i) => alive && setImg(i), () => alive && setFailed(true));
    return () => { alive = false; };
  }, [file]);

  // Measure the frame (and follow it when the window is resized, e.g. a phone rotating).
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return undefined;
    const measure = () => setFw(el.getBoundingClientRect().width || 400);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dims = img && fw ? { iw: img.naturalWidth, ih: img.naturalHeight, fw } : null;

  // First layout, and keep the same zoom when the frame changes size.
  const keepZoom = useRef(1);
  useEffect(() => {
    if (dims) setView(initialView({ ...dims, zoom: keepZoom.current }));
  }, [img, fw]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view && dims) keepZoom.current = zoomFactor(view, dims);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const local = (e) => {
    const r = frame.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onPointerDown(e) {
    frame.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  }

  function onPointerMove(e) {
    const last = pointers.current.get(e.pointerId);
    if (!last || !view || !dims) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      setView(pan(view, dims, e.clientX - last.x, e.clientY - last.y));
    } else if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = frame.current.getBoundingClientRect();
      setView(zoomAt(view, dims, view.scale * (dist / pinch.current), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top));
      pinch.current = dist;
    }
  }

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };

  function onWheel(e) {
    if (!view || !dims) return;
    const p = local(e);
    setView(zoomAt(view, dims, view.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), p.x, p.y));
  }

  function onKeyDown(e) {
    if (!view || !dims) return;
    const step = 14;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      setView(pan(view, dims, ...moves[e.key]));
    } else if (e.key === '+' || e.key === '-') {
      e.preventDefault();
      setView(zoomAt(view, dims, view.scale * (e.key === '+' ? 1.1 : 1 / 1.1), fw / 2, fw / 1.3333 / 2));
    }
  }

  function onZoom(e) {
    const factor = Number(e.target.value);
    setView(zoomAt(view, dims, minScale(dims.iw, dims.ih, fw) * factor, fw / 2, fw / 1.3333 / 2));
  }

  async function confirm() {
    setBusy(true);
    try {
      onConfirm(await cropToBlob(img, sourceRect(view, dims)));
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  // Rendered on <body>: inside the page, its entrance animation would become the containing block of
  // `position: fixed` and push the dialog off-centre.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal crop-modal" role="dialog" aria-modal="true" aria-labelledby="crop-title">
        <p className="kicker modal-kicker">como vai aparecer</p>
        <h2 id="crop-title" className="h2 sm">Ajustar a foto</h2>
        <div
          ref={frame}
          className="crop-frame"
          tabIndex={0}
          role="group"
          aria-label="Área da foto. Arraste para mover; use as setas para mover e + ou - para aproximar."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
          onKeyDown={onKeyDown}
        >
          {img && view && (
            <img
              src={img.src}
              alt=""
              draggable={false}
              style={{ width: img.naturalWidth * view.scale, height: img.naturalHeight * view.scale, transform: `translate(${view.x}px, ${view.y}px)` }}
            />
          )}
          <span className="crop-grid" aria-hidden="true" />
        </div>
        {failed ? (
          <p className="error" role="alert">Não foi possível abrir essa imagem. Tente outra foto.</p>
        ) : (
          <>
            <label className="crop-zoom" htmlFor="zoom">
              <span>Zoom</span>
              <input id="zoom" type="range" min="1" max={MAX_ZOOM} step="0.01" disabled={!view}
                value={view && dims ? zoomFactor(view, dims) : 1} onChange={onZoom} />
            </label>
            <p className="hint crop-hint">Arraste a foto para escolher a parte que aparece no card.</p>
          </>
        )}
        <div className="row modal-actions">
          <button type="button" className="pill light" onClick={onCancel}>Cancelar</button>
          <button type="button" className="pill dark" onClick={confirm} disabled={!view || busy || failed}>
            Usar esta foto
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
