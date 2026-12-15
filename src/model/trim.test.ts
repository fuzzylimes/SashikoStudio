import { describe, expect, it } from 'vitest';
import { distToPolyline, flattenShape } from './shapes';
import { crossings, eraseInterval, nearestParam, removeIntervals, shapePoint } from './trim';
import type { Shape } from './types';

const line = (ax: number, ay: number, bx: number, by: number): Shape => ({
  id: `${ax},${ay}-${bx},${by}`,
  kind: 'line',
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

/** Simulate tapping shape `s` at point (x, y) with `others` on the canvas. */
function tap(s: Shape, x: number, y: number, others: Shape[]) {
  const pts = flattenShape(s);
  const { t } = nearestParam(s, pts, { x, y });
  const cuts = crossings(s, pts, others.map((o) => flattenShape(o)));
  return removeIntervals(s, [eraseInterval(t, cuts)]);
}

describe('trim eraser', () => {
  it('removes only the middle stretch of a line between two crossings', () => {
    const h = line(0, 2, 4, 2);
    const left = tap(h, 2, 2, [line(1, 0, 1, 4), line(3, 0, 3, 4)]);
    expect(left).toHaveLength(2);
    expect(left[0]).toMatchObject({ kind: 'line', a: { x: 0, y: 2 }, b: { x: 1, y: 2 } });
    expect(left[1]).toMatchObject({ kind: 'line', a: { x: 3, y: 2 }, b: { x: 4, y: 2 } });
  });

  it('removes an end stretch up to the first crossing', () => {
    const h = line(0, 2, 4, 2);
    const left = tap(h, 0.5, 2, [line(1, 0, 1, 4), line(3, 0, 3, 4)]);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ a: { x: 1, y: 2 }, b: { x: 4, y: 2 } });
  });

  it('removes the whole line when nothing crosses it', () => {
    expect(tap(line(0, 0, 4, 0), 2, 0, [line(0, 1, 4, 1)])).toHaveLength(0);
  });

  it('treats a line ending on it (T-junction) as a cut point, but not its own end touching', () => {
    const h = line(0, 0, 4, 0);
    expect(tap(h, 3, 0, [line(2, 0, 2, 3)])).toEqual([expect.objectContaining({ a: { x: 0, y: 0 }, b: { x: 2, y: 0 } })]);
    // A line meeting it only at its end point doesn't split it.
    expect(tap(h, 3, 0, [line(4, 0, 4, 3)])).toHaveLength(0);
  });

  it('trims arcs into arcs on the same circle', () => {
    const arc: Shape = { id: 'a', kind: 'arc', a: { x: -2, y: 0 }, b: { x: 2, y: 0 }, sweep: 180 };
    // vertical line through the arc's middle
    const mid = shapePoint(arc, 0.5);
    const left = tap(arc, shapePoint(arc, 0.8).x, shapePoint(arc, 0.8).y, [line(mid.x, -5, mid.x, 5)]);
    expect(left).toHaveLength(1);
    const piece = left[0];
    expect(piece.kind).toBe('arc');
    if (piece.kind === 'arc') {
      expect(piece.sweep).toBeCloseTo(90);
      for (const p of flattenShape(piece)) expect(Math.hypot(p.x, p.y)).toBeCloseTo(2);
    }
  });

  it('trims curves into curves that follow the original', () => {
    const c: Shape = { id: 'c', kind: 'curve', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, c: { x: 2, y: 4 } };
    const left = tap(c, 3.5, 0.9, [line(2, -1, 2, 5)]);
    expect(left).toHaveLength(1);
    const piece = left[0];
    expect(piece.kind).toBe('curve');
    const orig = flattenShape(c);
    for (const p of flattenShape(piece)) expect(distToPolyline(p, orig)).toBeLessThan(0.01);
    expect(piece.a).toEqual({ x: 0, y: 0 });
    expect(piece.b.x).toBeCloseTo(2);
  });
});
