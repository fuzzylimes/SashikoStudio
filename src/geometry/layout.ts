import { tileSize } from '../model/grid';
import { flattenShape, shapesBounds } from '../model/shapes';
import type { DesignDoc, GridSettings, Pt, TilingSettings } from '../model/types';

/** 2D affine matrix in SVG order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  // m · n (apply n first, then m)
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function apply(m: Mat, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
const scale = (sx: number, sy: number): Mat => [sx, 0, 0, sy, 0, 0];
const rotate = (deg: number): Mat => {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [c, s, -s, c, 0, 0];
};

const odd = (n: number) => ((n % 2) + 2) % 2 === 1;

export function tileSteps(grid: GridSettings, tiling: TilingSettings) {
  const { w, h } = tileSize(grid);
  return { w, h, stepX: w + tiling.gapX, stepY: h + tiling.gapY };
}

/** Maps tile-local grid units of tile (i, j) into the (unrotated) pattern plane, in grid units. */
export function tileMatrix(grid: GridSettings, tiling: TilingSettings, i: number, j: number): Mat {
  const { w, h, stepX, stepY } = tileSteps(grid, tiling);
  let ox = i * stepX;
  let oy = j * stepY;
  if (tiling.layout === 'brick' && odd(j)) ox += tiling.offset * stepX;
  if (tiling.layout === 'halfdrop' && odd(i)) oy += tiling.offset * stepY;
  const flipX = (tiling.mirror === 'x' || tiling.mirror === 'xy') && odd(i);
  const flipY = (tiling.mirror === 'y' || tiling.mirror === 'xy') && odd(j);
  let m = translate(ox, oy);
  if (flipX) m = mul(m, [-1, 0, 0, 1, w, 0]);
  if (flipY) m = mul(m, [1, 0, 0, -1, 0, h]);
  return m;
}

/** Maps the pattern plane (grid units) to template/fabric millimetres, centred on the origin. */
export function worldMatrix(grid: GridSettings, tiling: TilingSettings): Mat {
  const { w, h } = tileSize(grid);
  const ax = tiling.anchor === 'center' ? w / 2 : 0;
  const ay = tiling.anchor === 'center' ? h / 2 : 0;
  return mul(
    scale(tiling.unitMM, tiling.unitMM),
    mul(rotate(tiling.rotation), translate(tiling.shiftX - ax, tiling.shiftY - ay)),
  );
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tile indices whose shapes could reach into `rect` (given in pattern-plane grid units). */
export function tileRange(doc: DesignDoc, rectUnits: Rect, margin = 1) {
  const { stepX, stepY } = tileSteps(doc.grid, doc.tiling);
  const b = doc.shapes.length ? shapesBounds(doc.shapes) : { x0: 0, y0: 0, x1: 0, y1: 0 };
  const { w, h } = tileSize(doc.grid);
  // Shapes can overhang the tile and mirroring can move them; take the worst case.
  const overX = Math.max(0, -b.x0, b.x1 - w) + w + stepX;
  const overY = Math.max(0, -b.y0, b.y1 - h) + h + stepY;
  return {
    i0: Math.floor((rectUnits.x0 - overX) / stepX) - margin,
    i1: Math.ceil((rectUnits.x1 + overX) / stepX) + margin,
    j0: Math.floor((rectUnits.y0 - overY) / stepY) - margin,
    j1: Math.ceil((rectUnits.y1 + overY) / stepY) + margin,
  };
}

/**
 * Clip a polyline to an axis-aligned rectangle (Liang–Barsky per segment).
 * Returns the pieces that lie inside.
 */
export function clipPolyline(pts: Pt[], r: Rect): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k - 1];
    const q = pts[k];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    let t0 = 0;
    let t1 = 1;
    const tests: [number, number][] = [
      [-dx, p.x - r.x0],
      [dx, r.x1 - p.x],
      [-dy, p.y - r.y0],
      [dy, r.y1 - p.y],
    ];
    let reject = false;
    for (const [pp, qq] of tests) {
      if (Math.abs(pp) < 1e-12) {
        if (qq < 0) reject = true;
      } else {
        const t = qq / pp;
        if (pp < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (reject || t0 > t1) {
      if (cur.length > 1) out.push(cur);
      cur = [];
      continue;
    }
    const a = { x: p.x + t0 * dx, y: p.y + t0 * dy };
    const b = { x: p.x + t1 * dx, y: p.y + t1 * dy };
    if (t0 > 0 || cur.length === 0) {
      if (cur.length > 1) out.push(cur);
      cur = [a];
    }
    cur.push(b);
    if (t1 < 1) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) out.push(cur);
  return out.filter((c) => polylineLength(c) > 1e-6);
}

export function polylineLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return l;
}

/**
 * Every repeat of every shape that falls inside `rect` (mm, centred on the template/fabric
 * centre), as clipped polylines in mm. Exact duplicates (e.g. a tile edge drawn on both
 * sides) are removed.
 */
export function buildWorldPaths(doc: DesignDoc, rect: Rect): Pt[][] {
  if (doc.shapes.length === 0) return [];
  const world = worldMatrix(doc.grid, doc.tiling);
  const inv = invert(world);
  const corners = [
    apply(inv, { x: rect.x0, y: rect.y0 }),
    apply(inv, { x: rect.x1, y: rect.y0 }),
    apply(inv, { x: rect.x0, y: rect.y1 }),
    apply(inv, { x: rect.x1, y: rect.y1 }),
  ];
  const ur: Rect = {
    x0: Math.min(...corners.map((c) => c.x)),
    y0: Math.min(...corners.map((c) => c.y)),
    x1: Math.max(...corners.map((c) => c.x)),
    y1: Math.max(...corners.map((c) => c.y)),
  };
  const range = tileRange(doc, ur);
  const flat = doc.shapes.map((s) => flattenShape(s));
  const seen = new Set<string>();
  const out: Pt[][] = [];
  const tileCount = (range.i1 - range.i0 + 1) * (range.j1 - range.j0 + 1);
  if (tileCount > 40000) return []; // guard against absurd settings (e.g. microscopic units)

  for (let j = range.j0; j <= range.j1; j++) {
    for (let i = range.i0; i <= range.i1; i++) {
      const m = mul(world, tileMatrix(doc.grid, doc.tiling, i, j));
      for (const poly of flat) {
        const pts = poly.map((p) => apply(m, p));
        let bx0 = Infinity;
        let by0 = Infinity;
        let bx1 = -Infinity;
        let by1 = -Infinity;
        for (const p of pts) {
          if (p.x < bx0) bx0 = p.x;
          if (p.x > bx1) bx1 = p.x;
          if (p.y < by0) by0 = p.y;
          if (p.y > by1) by1 = p.y;
        }
        if (bx1 < rect.x0 || bx0 > rect.x1 || by1 < rect.y0 || by0 > rect.y1) continue;
        const key = dedupeKey(pts);
        if (seen.has(key)) continue;
        seen.add(key);
        for (const piece of clipPolyline(pts, rect)) out.push(piece);
      }
    }
  }
  return out;
}

function dedupeKey(pts: Pt[]): string {
  const q = (v: number) => Math.round(v * 100);
  const a = pts[0];
  const b = pts[pts.length - 1];
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  const ka = `${q(a.x)},${q(a.y)}`;
  const kb = `${q(b.x)},${q(b.y)}`;
  return (ka < kb ? ka + '|' + kb : kb + '|' + ka) + '|' + q(cx) + ',' + q(cy);
}
