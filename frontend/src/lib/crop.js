// Geometry for the photo cropper. The "frame" is what a recipe card shows: always 4:3.
// A view is { scale, x, y }: the image is drawn at `scale` (screen px per image px) with its
// top-left corner at (x, y) inside the frame, so x and y are zero or negative.
export const RATIO = 4 / 3;
export const MAX_ZOOM = 4; // times the "just covers the frame" scale
export const OUT_MAX = 1600; // width of the saved photo

const frameHeight = (fw) => fw / RATIO;

/** Smallest scale at which the image still covers the whole frame. */
export function minScale(iw, ih, fw) {
  return Math.max(fw / iw, frameHeight(fw) / ih);
}

/** Keep the image covering the frame: never leave empty bands. */
export function clampOffset(x, y, { iw, ih, fw, scale }) {
  return {
    x: Math.min(0, Math.max(fw - iw * scale, x)),
    y: Math.min(0, Math.max(frameHeight(fw) - ih * scale, y)),
  };
}

/** Starting point: fully zoomed out and centred. */
export function initialView({ iw, ih, fw, zoom = 1 }) {
  const scale = minScale(iw, ih, fw) * Math.min(MAX_ZOOM, Math.max(1, zoom));
  const o = clampOffset((fw - iw * scale) / 2, (frameHeight(fw) - ih * scale) / 2, { iw, ih, fw, scale });
  return { scale, ...o };
}

/** Change the scale while keeping the picture point under (px, py) where it is. */
export function zoomAt(view, { iw, ih, fw }, newScale, px, py) {
  const min = minScale(iw, ih, fw);
  const scale = Math.min(min * MAX_ZOOM, Math.max(min, newScale));
  const ix = (px - view.x) / view.scale;
  const iy = (py - view.y) / view.scale;
  return { scale, ...clampOffset(px - ix * scale, py - iy * scale, { iw, ih, fw, scale }) };
}

export function pan(view, { iw, ih, fw }, dx, dy) {
  return { ...view, ...clampOffset(view.x + dx, view.y + dy, { iw, ih, fw, scale: view.scale }) };
}

/** The part of the original image (in its own pixels) that the frame is showing. */
export function sourceRect(view, { iw, ih, fw }) {
  const sx = Math.max(0, -view.x / view.scale);
  const sy = Math.max(0, -view.y / view.scale);
  return {
    sx,
    sy,
    sw: Math.min(iw - sx, fw / view.scale),
    sh: Math.min(ih - sy, frameHeight(fw) / view.scale),
  };
}

/** 1 (whole picture) .. MAX_ZOOM, for the slider. */
export const zoomFactor = (view, dims) => view.scale / minScale(dims.iw, dims.ih, dims.fw);

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('invalid image'));
    };
    img.src = url; // the browser applies the photo's EXIF rotation when drawing
  });
}

/** Draw the chosen region into a 4:3 JPEG (at most OUT_MAX wide) ready to upload. */
export function cropToBlob(img, { sx, sy, sw, sh }) {
  const w = Math.min(OUT_MAX, Math.round(sw));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = Math.round(w / RATIO);
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not export'))), 'image/jpeg', 0.9),
  );
}
