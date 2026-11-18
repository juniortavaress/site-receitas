import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INSET, MIN_W, RATIO, centreAt, clampCrop, defaultCrop, heightOf, maxWidth, moveCrop, prepareUpload, resizeFromCorner,
  resizeFromEdge, roundCrop, setWidth, zoomCrop,
} from './crop';

const wide = { iw: 3000, ih: 1000 }; // panorama
const tall = { iw: 1000, ih: 3000 }; // portrait phone photo
const same = { iw: 1600, ih: 1200 }; // already 4:3
const SHAPES = [wide, tall, same];

/** Shape of the box in real pixels: must always be 4:3. */
const pixelRatio = (c, d) => (c.w * d.iw) / (heightOf(c, d) * d.ih);
const inside = (c, d) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + heightOf(c, d) <= 1 + 1e-9;

describe('defaultCrop', () => {
  it('is a centred 4:3 box a bit smaller than the biggest one', () => {
    const t = defaultCrop(tall);
    expect(t.w).toBeCloseTo(INSET);
    expect(t.x).toBeCloseTo((1 - INSET) / 2);
    expect(t.y).toBeCloseTo((1 - INSET * 0.25) / 2); // tall photo: height is a quarter of the width fraction
    const w = defaultCrop(wide);
    expect(w.w).toBeCloseTo(0.4444 * INSET, 3);
    expect(heightOf(w, wide)).toBeCloseTo(INSET);
    expect(defaultCrop(same)).toEqual({ x: (1 - INSET) / 2, y: (1 - INSET) / 2, w: INSET });
  });
  it('leaves room on all four sides', () => {
    for (const d of SHAPES) {
      const c = defaultCrop(d);
      expect(c.x).toBeGreaterThan(0.02);
      expect(c.y).toBeGreaterThan(0.02);
      expect(1 - (c.x + c.w)).toBeGreaterThan(0.02);
      expect(1 - (c.y + heightOf(c, d))).toBeGreaterThan(0.02);
    }
  });
  it('is always 4:3 and inside the photo', () => {
    for (const d of SHAPES) {
      expect(pixelRatio(defaultCrop(d), d)).toBeCloseTo(RATIO, 5);
      expect(inside(defaultCrop(d), d)).toBe(true);
    }
  });
});

describe('clampCrop / moveCrop', () => {
  it('pulls a box that sticks out back inside', () => {
    for (const d of SHAPES) {
      const c = clampCrop({ x: 2, y: -3, w: 0.3 }, d);
      expect(inside(c, d)).toBe(true);
    }
  });
  it('limits the size between the minimum and the maximum', () => {
    expect(clampCrop({ x: 0, y: 0, w: 0.01 }, same).w).toBe(MIN_W);
    expect(clampCrop({ x: 0, y: 0, w: 5 }, wide).w).toBeCloseTo(maxWidth(wide));
  });
  it('moves but never leaves the photo', () => {
    const c = moveCrop(defaultCrop(wide), 5, 5, wide);
    expect(inside(c, wide)).toBe(true);
    expect(c.x).toBeCloseTo(1 - c.w);
    const d = moveCrop(c, -0.1, 0, wide);
    expect(d.x).toBeCloseTo(c.x - 0.1);
  });
  it('can be centred on a point, within limits', () => {
    const c = centreAt({ x: 0, y: 0, w: 0.2 }, 0.5, 0.5, same);
    expect(c.x + c.w / 2).toBeCloseTo(0.5);
    expect(inside(centreAt({ x: 0, y: 0, w: 0.2 }, 0.99, 0.99, same), same)).toBe(true);
  });
});

describe('zoomCrop / setWidth', () => {
  it('grows and shrinks around the centre', () => {
    const c = { x: 0.3, y: 0.3, w: 0.3 };
    const z = zoomCrop(c, 1.5, same);
    expect(z.w).toBeCloseTo(0.45);
    expect(z.x + z.w / 2).toBeCloseTo(0.45);
    expect(pixelRatio(z, same)).toBeCloseTo(RATIO, 5);
    expect(setWidth(c, 0.2, same).w).toBeCloseTo(0.2);
  });
  it('stays inside the photo however far it is pushed', () => {
    for (const d of SHAPES) {
      for (const f of [0.01, 0.5, 3, 100]) {
        const z = zoomCrop(moveCrop(defaultCrop(d), 0.4, 0.4, d), f, d);
        expect(inside(z, d)).toBe(true);
        expect(z.w).toBeGreaterThanOrEqual(Math.min(MIN_W, maxWidth(d)) - 1e-9);
      }
    }
  });
});

describe('resizeFromCorner', () => {
  const start = { x: 0.3, y: 0.3, w: 0.3 }; // on a 4:3 photo: height 0.3 too
  const h = heightOf(start, same);

  it('south-east: the north-west corner stays put', () => {
    const r = resizeFromCorner(start, 'se', { x: 0.8, y: 0.7 }, same);
    expect(r.x).toBeCloseTo(0.3);
    expect(r.y).toBeCloseTo(0.3);
    expect(r.w).toBeGreaterThan(0.3);
  });
  it('north-west: the south-east corner stays put', () => {
    const r = resizeFromCorner(start, 'nw', { x: 0.1, y: 0.1 }, same);
    expect(r.x + r.w).toBeCloseTo(0.6);
    expect(r.y + heightOf(r, same)).toBeCloseTo(0.3 + h);
    expect(r.w).toBeGreaterThan(0.3);
  });
  it('north-east and south-west keep their opposite corners too', () => {
    const ne = resizeFromCorner(start, 'ne', { x: 0.7, y: 0.2 }, same);
    expect(ne.x).toBeCloseTo(0.3);
    expect(ne.y + heightOf(ne, same)).toBeCloseTo(0.3 + h);
    const sw = resizeFromCorner(start, 'sw', { x: 0.2, y: 0.8 }, same);
    expect(sw.x + sw.w).toBeCloseTo(0.6);
    expect(sw.y).toBeCloseTo(0.3);
  });
  it('always stays 4:3 and inside, even when dragged far outside the photo', () => {
    for (const d of SHAPES) {
      for (const corner of ['nw', 'ne', 'sw', 'se']) {
        for (const p of [{ x: -5, y: -5 }, { x: 5, y: 5 }, { x: 0.5, y: 0.5 }, { x: 9, y: -9 }]) {
          const r = resizeFromCorner(moveCrop(defaultCrop(d), 0.02, 0.02, d), corner, p, d);
          expect(pixelRatio(r, d)).toBeCloseTo(RATIO, 4);
          expect(inside(r, d)).toBe(true);
          expect(r.w).toBeGreaterThan(0);
        }
      }
    }
  });
  it('cannot shrink below the minimum', () => {
    expect(resizeFromCorner(start, 'se', { x: 0.3, y: 0.3 }, same).w).toBe(MIN_W);
  });
});

describe('resizeFromEdge', () => {
  const start = { x: 0.3, y: 0.3, w: 0.3 }; // on a 4:3 photo the height is 0.3 as well

  it('east: the west side and the vertical centre stay', () => {
    const r = resizeFromEdge(start, 'e', { x: 0.8, y: 0.5 }, same);
    expect(r.x).toBeCloseTo(0.3);
    expect(r.w).toBeCloseTo(0.5);
    expect(r.y + heightOf(r, same) / 2).toBeCloseTo(0.45);
  });
  it('west: the east side stays', () => {
    const r = resizeFromEdge(start, 'w', { x: 0.1, y: 0.5 }, same);
    expect(r.x + r.w).toBeCloseTo(0.6);
    expect(r.w).toBeCloseTo(0.5);
  });
  it('south and north keep the opposite side and the horizontal centre', () => {
    const s = resizeFromEdge(start, 's', { x: 0.5, y: 0.8 }, same);
    expect(s.y).toBeCloseTo(0.3);
    expect(s.x + s.w / 2).toBeCloseTo(0.45);
    expect(heightOf(s, same)).toBeCloseTo(0.5);
    const n = resizeFromEdge(start, 'n', { x: 0.5, y: 0.1 }, same);
    expect(n.y + heightOf(n, same)).toBeCloseTo(0.6);
    expect(n.x + n.w / 2).toBeCloseTo(0.45);
  });
  it('stays 4:3 and inside the photo however far it is dragged', () => {
    for (const d of SHAPES) {
      for (const edge of ['n', 's', 'e', 'w']) {
        for (const p of [{ x: -5, y: -5 }, { x: 5, y: 5 }, { x: 0.5, y: 0.5 }]) {
          const r = resizeFromEdge(defaultCrop(d), edge, p, d);
          expect(pixelRatio(r, d)).toBeCloseTo(RATIO, 4);
          expect(inside(r, d)).toBe(true);
          expect(r.w).toBeGreaterThanOrEqual(Math.min(MIN_W, maxWidth(d)) - 1e-9);
        }
      }
    }
  });
});

describe('roundCrop', () => {
  it('keeps four decimals', () => {
    expect(roundCrop({ x: 0.123456, y: 0.5, w: 0.987654 })).toEqual({ x: 0.1235, y: 0.5, w: 0.9877 });
  });
});

describe('prepareUpload', () => {
  const realCreate = document.createElement.bind(document);
  afterEach(() => vi.restoreAllMocks());

  it('sends a normal photo untouched (nothing is cropped away)', async () => {
    const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    expect(await prepareUpload(file, { naturalWidth: 2000, naturalHeight: 1500 })).toBe(file);
  });

  it('shrinks a huge photo but keeps its full frame', async () => {
    const draw = vi.fn();
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      if (tag !== 'canvas') return realCreate(tag);
      return { getContext: () => ({ drawImage: draw }), toBlob: (cb) => cb(new Blob(['jpeg'])), width: 0, height: 0 };
    });
    const big = new File(['x'], 'big.jpg', { type: 'image/jpeg' });
    const out = await prepareUpload(big, { naturalWidth: 5200, naturalHeight: 3900 });
    expect(out).not.toBe(big);
    expect(out.type).toBe('image/jpeg');
    const [, dx, dy, dw, dh] = draw.mock.calls[0];
    expect([dx, dy]).toEqual([0, 0]);
    expect(dw).toBe(2600);
    expect(dh).toBe(1950); // same shape as the original
  });
});
