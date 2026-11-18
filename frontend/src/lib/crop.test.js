import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM, RATIO, clampOffset, initialView, minScale, pan, sourceRect, zoomAt, zoomFactor,
} from './crop';

const wide = { iw: 3000, ih: 1000, fw: 400 }; // landscape panorama
const tall = { iw: 1000, ih: 3000, fw: 400 }; // portrait phone photo
const same = { iw: 1600, ih: 1200, fw: 400 }; // already 4:3

describe('minScale', () => {
  it('covers the whole frame for any shape', () => {
    expect(minScale(wide.iw, wide.ih, 400)).toBeCloseTo(300 / 1000); // height-limited
    expect(minScale(tall.iw, tall.ih, 400)).toBeCloseTo(400 / 1000); // width-limited
    expect(minScale(same.iw, same.ih, 400)).toBeCloseTo(0.25);
  });
});

describe('initialView', () => {
  it('starts centred and fully zoomed out', () => {
    const v = initialView(tall);
    expect(v.scale).toBeCloseTo(0.4);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo((300 - 3000 * 0.4) / 2); // middle band of a tall photo
    expect(zoomFactor(v, tall)).toBeCloseTo(1);
  });
});

describe('clampOffset', () => {
  it('never leaves an empty band inside the frame', () => {
    const v = initialView(tall);
    const o = clampOffset(500, 500, { ...tall, scale: v.scale });
    expect(o).toEqual({ x: 0, y: 0 });
    const far = clampOffset(-9999, -9999, { ...tall, scale: v.scale });
    expect(far.x).toBeCloseTo(400 - 1000 * v.scale);
    expect(far.y).toBeCloseTo(300 - 3000 * v.scale);
  });
});

describe('pan', () => {
  it('moves the picture but stays inside the limits', () => {
    let v = initialView(tall);
    v = pan(v, tall, 50, 100);
    expect(v.x).toBe(0); // no horizontal room on a width-limited photo
    expect(v.y).toBeCloseTo((300 - 1200) / 2 + 100);
    v = pan(v, tall, 0, 99999);
    expect(v.y).toBe(0);
  });
});

describe('zoomAt', () => {
  it('keeps the point under the cursor fixed', () => {
    const v0 = initialView(same);
    const px = 300, py = 120;
    const before = { x: (px - v0.x) / v0.scale, y: (py - v0.y) / v0.scale };
    const v1 = zoomAt(v0, same, v0.scale * 2, px, py);
    expect((px - v1.x) / v1.scale).toBeCloseTo(before.x, 4);
    expect((py - v1.y) / v1.scale).toBeCloseTo(before.y, 4);
  });

  it('clamps zoom between 1x and the maximum', () => {
    const v0 = initialView(same);
    expect(zoomAt(v0, same, 0.0001, 0, 0).scale).toBeCloseTo(v0.scale);
    expect(zoomAt(v0, same, 999, 0, 0).scale).toBeCloseTo(v0.scale * MAX_ZOOM);
  });
});

describe('sourceRect', () => {
  it('is the whole 4:3 area at zoom 1 for a 4:3 photo', () => {
    const r = sourceRect(initialView(same), same);
    expect(r.sx).toBeCloseTo(0);
    expect(r.sw).toBeCloseTo(1600);
    expect(r.sh).toBeCloseTo(1200);
  });

  it('is always 4:3 and inside the photo, wherever you drag and zoom', () => {
    for (const dims of [wide, tall, same]) {
      let v = initialView(dims);
      for (const [dx, dy, z] of [[-80, 40, 1.7], [500, -900, 2.3], [-9999, 9999, 1.1]]) {
        v = pan(zoomAt(v, dims, v.scale * z, 200, 150), dims, dx, dy);
        const r = sourceRect(v, dims);
        expect(r.sw / r.sh).toBeCloseTo(RATIO, 2);
        expect(r.sx).toBeGreaterThanOrEqual(0);
        expect(r.sy).toBeGreaterThanOrEqual(0);
        expect(r.sx + r.sw).toBeLessThanOrEqual(dims.iw + 0.5);
        expect(r.sy + r.sh).toBeLessThanOrEqual(dims.ih + 0.5);
      }
    }
  });

  it('follows the drag: moving the picture left shows more of its right side', () => {
    const v0 = initialView(wide);
    const v1 = pan(v0, wide, -60, 0);
    expect(sourceRect(v1, wide).sx).toBeGreaterThan(sourceRect(v0, wide).sx);
  });
});
