import type { Pt, Shape } from './types';

const DEG = Math.PI / 180;

export interface ArcGeom {
  c: Pt;
  r: number;
  /** Start angle (radians). */
  a0: number;
  /** Signed sweep (radians). */
  sweep: number;
}

/**
 * Centre/radius form of an arc from a to b turning through `sweepDeg`. Returns null when the
 * arc is degenerate (straight or zero-length).
 */
export function arcGeom(a: Pt, b: Pt, sweepDeg: number): ArcGeom | null {
  const th = sweepDeg * DEG;
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const d = Math.hypot(vx, vy);
  if (d < 1e-9 || Math.abs(th) < 1e-6) return null;
  const r = d / (2 * Math.abs(Math.sin(th / 2)));
  const h = d / 2 / Math.tan(th / 2);
  const nx = -vy / d;
  const ny = vx / d;
  const c = { x: (a.x + b.x) / 2 + nx * h, y: (a.y + b.y) / 2 + ny * h };
  return { c, r, a0: Math.atan2(a.y - c.y, a.x - c.x), sweep: th };
}

/**
 * Sweep angle (degrees) of the arc from a to b that passes over point q, using q's
 * distance from the chord as the arc's height. Snaps to `stepDeg` increments.
 */
export function sweepFromPoint(a: Pt, b: Pt, q: Pt, stepDeg = 15): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const d = Math.hypot(vx, vy);
  if (d < 1e-9) return 0;
  const nx = -vy / d;
  const ny = vx / d;
  const s = (q.x - (a.x + b.x) / 2) * nx + (q.y - (a.y + b.y) / 2) * ny;
  const th = (-4 * Math.atan((2 * s) / d)) / DEG;
  let snapped = Math.round(th / stepDeg) * stepDeg;
  if (snapped === 0) snapped = th >= 0 ? stepDeg : -stepDeg;
  return Math.max(-330, Math.min(330, snapped));
}

export function arcFromCenter(c: Pt, r: number, a0Deg: number, a1Deg: number) {
  const p = (t: number) => ({ x: c.x + r * Math.cos(t * DEG), y: c.y + r * Math.sin(t * DEG) });
  return { a: p(a0Deg), b: p(a1Deg), sweep: a1Deg - a0Deg };
}

/** Flatten a shape into a polyline (same coordinate space as the shape). */
export function flattenShape(s: Shape, maxStepDeg = 4): Pt[] {
  switch (s.kind) {
    case 'line':
      return [s.a, s.b];
    case 'arc': {
      const g = arcGeom(s.a, s.b, s.sweep);
      if (!g) return [s.a, s.b];
      const n = Math.max(2, Math.ceil(Math.abs(g.sweep) / (maxStepDeg * DEG)));
      const pts: Pt[] = [s.a];
      for (let i = 1; i < n; i++) {
        const t = g.a0 + (g.sweep * i) / n;
        pts.push({ x: g.c.x + g.r * Math.cos(t), y: g.c.y + g.r * Math.sin(t) });
      }
      pts.push(s.b);
      return pts;
    }
    case 'curve': {
      const n = 32;
      const pts: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        pts.push({
          x: u * u * s.a.x + 2 * u * t * s.c.x + t * t * s.b.x,
          y: u * u * s.a.y + 2 * u * t * s.c.y + t * t * s.b.y,
        });
      }
      return pts;
    }
  }
}

export function polylineToPath(pts: Pt[]): string {
  if (pts.length === 0) return '';
  let d = `M${r4(pts[0].x)} ${r4(pts[0].y)}`;
  for (let i = 1; i < pts.length; i++) d += `L${r4(pts[i].x)} ${r4(pts[i].y)}`;
  return d;
}

export function r4(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

export function distToPolyline(p: Pt, pts: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}

/** Bounding box of a set of shapes (grid units). */
export function shapesBounds(shapes: Shape[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of shapes) {
    for (const p of flattenShape(s, 10)) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return { x0, y0, x1, y1 };
}
