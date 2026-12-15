import type { GridSettings, GridType, Pt } from './types';

/** Height of one triangle-grid row in grid units (equilateral triangles with unit sides). */
export const TRI_ROW = Math.sqrt(3) / 2;

export function rowHeight(type: GridType): number {
  return type === 'triangle' ? TRI_ROW : 1;
}

/** Size of the repeating tile, in grid units. */
export function tileSize(grid: GridSettings): { w: number; h: number } {
  return { w: grid.cols, h: grid.rows * rowHeight(grid.type) };
}

/** Triangle-lattice point from skewed lattice coordinates (p along x, q along the 60° axis). */
export function triPoint(p: number, q: number): Pt {
  return { x: p + 0.5 * q, y: q * TRI_ROW };
}

/** Snap a point (grid units) to the nearest snap point of the grid. */
export function snapPoint(p: Pt, grid: GridSettings): Pt {
  const n = Math.max(1, Math.round(grid.subdiv));
  if (grid.type === 'square') {
    return { x: Math.round(p.x * n) / n, y: Math.round(p.y * n) / n };
  }
  // Triangle lattice: work in skewed coordinates and test the 4 surrounding candidates.
  const q = p.y / TRI_ROW;
  const s = p.x - 0.5 * q;
  const q0 = Math.floor(q * n);
  const s0 = Math.floor(s * n);
  let best: Pt = p;
  let bestD = Infinity;
  for (let dq = 0; dq <= 1; dq++) {
    for (let ds = 0; ds <= 1; ds++) {
      const c = triPoint((s0 + ds) / n, (q0 + dq) / n);
      const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
  }
  return { x: clean(best.x), y: clean(best.y) };
}

/** Remove floating-point noise so saved files stay tidy. */
function clean(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

export interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Grid lines covering a view rectangle (grid units). Returns major lines (whole units) and
 * minor dots (snap points), for drawing the editor background.
 */
export function gridGeometry(
  grid: GridSettings,
  view: { x: number; y: number; w: number; h: number },
): { major: Seg[]; guides: Seg[]; dots: Pt[] } {
  const major: Seg[] = [];
  const guides: Seg[] = [];
  const dots: Pt[] = [];
  const x0 = view.x;
  const x1 = view.x + view.w;
  const y0 = view.y;
  const y1 = view.y + view.h;
  const n = Math.max(1, Math.round(grid.subdiv));

  if (grid.type === 'square') {
    for (let x = Math.ceil(x0); x <= x1; x++) major.push({ x1: x, y1: y0, x2: x, y2: y1 });
    for (let y = Math.ceil(y0); y <= y1; y++) major.push({ x1: x0, y1: y, x2: x1, y2: y });
    if (grid.diagonals) {
      // Lines x - y = k and x + y = k through every grid point.
      for (let k = Math.floor(x0 - y1); k <= Math.ceil(x1 - y0); k++) {
        guides.push({ x1: y0 + k, y1: y0, x2: y1 + k, y2: y1 });
      }
      for (let k = Math.floor(x0 + y0); k <= Math.ceil(x1 + y1); k++) {
        guides.push({ x1: k - y0, y1: y0, x2: k - y1, y2: y1 });
      }
    }
    if (n > 1) {
      for (let x = Math.ceil(x0 * n); x <= x1 * n; x++) {
        for (let y = Math.ceil(y0 * n); y <= y1 * n; y++) {
          if (x % n === 0 && y % n === 0) continue;
          dots.push({ x: x / n, y: y / n });
        }
      }
    }
  } else {
    const qMin = Math.floor(y0 / TRI_ROW) - 1;
    const qMax = Math.ceil(y1 / TRI_ROW) + 1;
    for (let q = qMin; q <= qMax; q++) {
      const y = q * TRI_ROW;
      major.push({ x1: x0, y1: y, x2: x1, y2: y });
    }
    // Lines of constant p (60°) and constant p+q (120°).
    const ya = qMin * TRI_ROW;
    const yb = qMax * TRI_ROW;
    const span = Math.ceil(Math.abs(qMax - qMin) / 2) + 2;
    for (let k = Math.floor(x0) - span; k <= Math.ceil(x1) + span; k++) {
      // constant p = k: x = k + 0.5 q
      major.push({ x1: k + 0.5 * qMin, y1: ya, x2: k + 0.5 * qMax, y2: yb });
      // constant p + q = k: x = k - 0.5 q
      major.push({ x1: k - 0.5 * qMin, y1: ya, x2: k - 0.5 * qMax, y2: yb });
    }
    if (n > 1) {
      for (let qi = qMin * n; qi <= qMax * n; qi++) {
        const q = qi / n;
        const y = q * TRI_ROW;
        if (y < y0 - 0.01 || y > y1 + 0.01) continue;
        const pMin = Math.floor((x0 - 0.5 * q) * n);
        const pMax = Math.ceil((x1 - 0.5 * q) * n);
        for (let pi = pMin; pi <= pMax; pi++) {
          if (pi % n === 0 && qi % n === 0) continue;
          const pt = triPoint(pi / n, q);
          if (pt.x >= x0 && pt.x <= x1) dots.push(pt);
        }
      }
    }
  }
  return { major, guides, dots };
}
