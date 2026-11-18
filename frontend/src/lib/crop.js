// Geometry for the photo cropper. The user sees the WHOLE photo and moves/resizes a 4:3 box over it.
// A crop is { x, y, w }: left edge, top edge and width as fractions (0..1) of the photo's own
// width/height. The height follows from the 4:3 shape, so only these three numbers are stored.
export const RATIO = 4 / 3;
export const MIN_W = 0.12; // smallest box, as a fraction of the photo width
export const INSET = 0.82; // the box starts this fraction of the biggest possible one, so every side is inside the photo

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Box height (as a fraction of the photo height) per unit of box width (fraction of photo width). */
const k = ({ iw, ih }) => iw / ih / RATIO;

export const maxWidth = (dims) => Math.min(1, 1 / k(dims));
export const heightOf = (c, dims) => c.w * k(dims);

/** Keep the box inside the photo, at a sane size. */
export function clampCrop(c, dims) {
  const max = maxWidth(dims);
  const w = clamp(c.w, Math.min(MIN_W, max), max);
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - w * k(dims)), w };
}

/** Starting point: a 4:3 box a little smaller than the biggest one, centred, with room on every side. */
export function defaultCrop(dims) {
  const w = maxWidth(dims) * INSET;
  return { x: (1 - w) / 2, y: (1 - w * k(dims)) / 2, w };
}

export const moveCrop = (c, dx, dy, dims) => clampCrop({ ...c, x: c.x + dx, y: c.y + dy }, dims);

/** Put the centre of the box at (px, py), both as fractions of the photo. */
export const centreAt = (c, px, py, dims) =>
  clampCrop({ ...c, x: px - c.w / 2, y: py - heightOf(c, dims) / 2 }, dims);

/** Grow/shrink around the box centre. factor > 1 shows more of the photo. */
export function zoomCrop(c, factor, dims) {
  const w = clamp(c.w * factor, Math.min(MIN_W, maxWidth(dims)), maxWidth(dims));
  const cx = c.x + c.w / 2;
  const cy = c.y + heightOf(c, dims) / 2;
  return clampCrop({ x: cx - w / 2, y: cy - (w * k(dims)) / 2, w }, dims);
}

export const setWidth = (c, w, dims) => zoomCrop(c, w / c.w, dims);

/**
 * Drag a corner ('nw' | 'ne' | 'sw' | 'se') to the pointer (px, py, fractions of the photo). The opposite
 * corner stays where it is and the box keeps its 4:3 shape.
 */
export function resizeFromCorner(c, corner, p, dims) {
  const K = k(dims);
  const west = corner.includes('w');
  const north = corner.includes('n');
  const ax = west ? c.x + c.w : c.x;
  const ay = north ? c.y + heightOf(c, dims) : c.y;
  const room = Math.min(west ? ax : 1 - ax, (north ? ay : 1 - ay) / K); // how wide it can get on that side
  const w = clamp(Math.max(Math.abs(p.x - ax), Math.abs(p.y - ay) / K), Math.min(MIN_W, room), room);
  return { x: west ? ax - w : ax, y: north ? ay - w * K : ay, w };
}

/**
 * Drag a side ('n' | 's' | 'e' | 'w'). The opposite side stays put and the box stays centred across the
 * other direction, keeping its 4:3 shape.
 */
export function resizeFromEdge(c, edge, p, dims) {
  const K = k(dims);
  const cx = c.x + c.w / 2;
  const cy = c.y + heightOf(c, dims) / 2;
  const across = (centre) => (2 * Math.min(centre, 1 - centre)); // room left for the perpendicular direction
  let room;
  let raw;
  if (edge === 'e') { room = Math.min(1 - c.x, across(cy) / K); raw = p.x - c.x; }
  else if (edge === 'w') { room = Math.min(c.x + c.w, across(cy) / K); raw = c.x + c.w - p.x; }
  else if (edge === 's') { room = Math.min((1 - c.y) / K, across(cx)); raw = (p.y - c.y) / K; }
  else { const bottom = c.y + heightOf(c, dims); room = Math.min(bottom / K, across(cx)); raw = (bottom - p.y) / K; }
  const w = clamp(raw, Math.min(MIN_W, room), room);
  const h = w * K;
  if (edge === 'e') return { x: c.x, y: cy - h / 2, w };
  if (edge === 'w') return { x: c.x + c.w - w, y: cy - h / 2, w };
  if (edge === 's') return { x: cx - w / 2, y: c.y, w };
  return { x: cx - w / 2, y: c.y + heightOf(c, dims) - h, w };
}

/** Round for storing/sending (4 decimals is far finer than a pixel). */
export const roundCrop = (c) => ({ x: +c.x.toFixed(4), y: +c.y.toFixed(4), w: +c.w.toFixed(4) });

/** Load a picture from a File or a URL. */
export function loadImage(source) {
  return new Promise((resolve, reject) => {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
      reject(new Error('invalid image'));
    };
    img.src = url; // the browser applies the photo's EXIF rotation when showing/drawing it
  });
}

/**
 * The file that is sent to the server: the picture itself, only shrunk when it is huge (phone photos
 * can be 10 MB+). The crop is stored separately, so nothing is cut away here.
 */
export async function prepareUpload(file, img, { maxSide = 2600, maxBytes = 6 * 1024 * 1024 } = {}) {
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  if (long <= maxSide && file.size <= maxBytes) return file;
  const scale = Math.min(1, maxSide / long);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not shrink the photo'))), 'image/jpeg', 0.9),
  );
  return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
}
