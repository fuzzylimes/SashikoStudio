import { newId } from './defaults';
import { arcGeom } from './shapes';
import type { Pt, Shape } from './types';

/**
 * Trim-erasing: removing just the stretch of a shape between the nearest crossings on either
 * side of where it was tapped. Positions along a shape are a parameter t in [0, 1].
 */

export type Interval = [number, number];

const EPS = 1e-6;

/** Point on a shape at parameter t. */
export function shapePoint(s: Shape, t: number): Pt {
  if (s.kind === 'line') return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
  if (s.kind === 'arc') {
    const g = arcGeom(s.a, s.b, s.sweep);
    if (!g) return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
    const ang = g.a0 + g.sweep * t;
    return { x: g.c.x + g.r * Math.cos(ang), y: g.c.y + g.r * Math.sin(ang) };
  }
  const u = 1 - t;
  return {
    x: u * u * s.a.x + 2 * u * t * s.c.x + t * t * s.b.x,
    y: u * u * s.a.y + 2 * u * t * s.c.y + t * t * s.b.y,
  };
}

/** Tidy a cut point: drop float noise and land exactly on a nearby grid-ish value. */
function tidy(p: Pt): Pt {
  const r = (v: number) => {
    const q = Math.round(v * 1e4) / 1e4;
    return Math.abs(q - v) < 1e-7 ? q : Math.round(v * 1e6) / 1e6;
  };
  return { x: r(p.x), y: r(p.y) };
}

/** The part of a shape between t0 and t1, as a new shape of the same kind. */
export function subShape(s: Shape, t0: number, t1: number): Shape {
  const a = t0 <= EPS ? s.a : tidy(shapePoint(s, t0));
  const b = t1 >= 1 - EPS ? s.b : tidy(shapePoint(s, t1));
  if (s.kind === 'line') return { id: newId(), kind: 'line', a, b };
  if (s.kind === 'arc') return { id: newId(), kind: 'arc', a, b, sweep: s.sweep * (t1 - t0) };
  // Quadratic sub-curve: the new control point is the curve's "blossom" at (t0, t1).
  const w0 = (1 - t0) * (1 - t1);
  const w1 = (1 - t0) * t1 + t0 * (1 - t1);
  const w2 = t0 * t1;
  const c = tidy({ x: w0 * s.a.x + w1 * s.c.x + w2 * s.b.x, y: w0 * s.a.y + w1 * s.c.y + w2 * s.b.y });
  return { id: newId(), kind: 'curve', a, b, c };
}

/** Parameter on shape `s` of a point lying on its flattened segment k at fraction u. */
function paramAt(s: Shape, pts: Pt[], k: number, u: number, p: Pt): number {
  if (s.kind === 'line') return u;
  if (s.kind === 'arc') {
    const g = arcGeom(s.a, s.b, s.sweep);
    if (g) {
      let d = Math.atan2(p.y - g.c.y, p.x - g.c.x) - g.a0;
      // unwrap into the direction of the sweep
      if (g.sweep > 0) while (d < -1e-9) d += 2 * Math.PI;
      else while (d > 1e-9) d -= 2 * Math.PI;
      return Math.min(1, Math.max(0, d / g.sweep));
    }
  }
  return (k + u) / (pts.length - 1);
}

/** Nearest point on the shape to p: its parameter and distance. */
export function nearestParam(s: Shape, pts: Pt[], p: Pt): { t: number; dist: number } {
  let best = { t: 0, dist: Infinity };
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const l2 = vx * vx + vy * vy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)) : 0;
    const q = { x: a.x + u * vx, y: a.y + u * vy };
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (dist < best.dist) best = { t: paramAt(s, pts, k - 1, u, q), dist };
  }
  return best;
}

/** Parameters where any of `others` crosses or touches shape `s` (excluding its own ends). */
export function crossings(s: Shape, pts: Pt[], others: Pt[][]): number[] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  const out: number[] = [];
  for (const o of others) {
    let ox0 = Infinity, oy0 = Infinity, ox1 = -Infinity, oy1 = -Infinity;
    for (const p of o) {
      ox0 = Math.min(ox0, p.x); oy0 = Math.min(oy0, p.y);
      ox1 = Math.max(ox1, p.x); oy1 = Math.max(oy1, p.y);
    }
    if (ox1 < x0 - 1e-6 || ox0 > x1 + 1e-6 || oy1 < y0 - 1e-6 || oy0 > y1 + 1e-6) continue;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const rx = pts[k].x - a.x;
      const ry = pts[k].y - a.y;
      for (let m = 1; m < o.length; m++) {
        const b = o[m - 1];
        const sx = o[m].x - b.x;
        const sy = o[m].y - b.y;
        const den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-12) continue;
        const qx = b.x - a.x;
        const qy = b.y - a.y;
        const u = (qx * sy - qy * sx) / den;
        const v = (qx * ry - qy * rx) / den;
        if (u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6) continue;
        const uc = Math.max(0, Math.min(1, u));
        const t = paramAt(s, pts, k - 1, uc, { x: a.x + uc * rx, y: a.y + uc * ry });
        if (t > 1e-4 && t < 1 - 1e-4) out.push(t);
      }
    }
  }
  return out.sort((p, q) => p - q);
}

/** The stretch of `s` around tap parameter `t` that is bounded by crossings (or its ends). */
export function eraseInterval(t: number, cuts: number[]): Interval {
  let lo = 0;
  let hi = 1;
  for (const c of cuts) {
    if (c <= t && c > lo) lo = c;
    if (c > t && c < hi) hi = c;
  }
  return [lo, hi];
}

/** What's left of a shape after removing the given intervals. */
export function removeIntervals(s: Shape, intervals: Interval[]): Shape[] {
  const sorted = [...intervals].sort((p, q) => p[0] - q[0]);
  const keep: Interval[] = [];
  let cur = 0;
  for (const [a, b] of sorted) {
    if (a > cur + 1e-4) keep.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < 1 - 1e-4) keep.push([cur, 1]);
  const out: Shape[] = [];
  for (const [a, b] of keep) {
    const piece = subShape(s, a, b);
    if (Math.hypot(piece.b.x - piece.a.x, piece.b.y - piece.a.y) < 1e-3 && piece.kind !== 'arc') continue;
    if (piece.kind === 'arc' && Math.abs(piece.sweep) < 0.5) continue;
    out.push(piece);
  }
  return out;
}
