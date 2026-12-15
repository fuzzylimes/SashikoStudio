import { defaultGrid, defaultTiling, newDoc, newId } from './defaults';
import { TRI_ROW, triPoint } from './grid';
import { arcFromCenter } from './shapes';
import type { DesignDoc, Pt, Shape } from './types';

const line = (a: Pt, b: Pt): Shape => ({ id: newId(), kind: 'line', a: tidy(a), b: tidy(b) });
const tidy = (p: Pt): Pt => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 });

export interface Preset {
  key: string;
  name: string;
  description: string;
  make: () => DesignDoc;
}

/** For each triangle-lattice point in a cols×rows tile: its 3 "owned" edges and 2 triangles. */
function triCells(cols: number, rows: number) {
  const cells: { edges: [Pt, Pt][]; tris: [Pt, Pt, Pt][] }[] = [];
  for (let q = 0; q < rows; q++) {
    for (let i = 0; i < cols; i++) {
      // Keep points inside the rectangular tile: shift p so x stays in [0, cols).
      const p = i - Math.floor(q / 2);
      const P = triPoint(p, q);
      const R = triPoint(p + 1, q);
      const DR = triPoint(p, q + 1);
      const DL = triPoint(p - 1, q + 1);
      cells.push({
        edges: [
          [P, R],
          [P, DR],
          [P, DL],
        ],
        tris: [
          [P, R, DR],
          [P, DR, DL],
        ],
      });
    }
  }
  return cells;
}

function asanoha(): DesignDoc {
  const cols = 2;
  const rows = 2;
  const shapes: Shape[] = [];
  for (const cell of triCells(cols, rows)) {
    for (const [a, b] of cell.edges) shapes.push(line(a, b));
    for (const tri of cell.tris) {
      const c = { x: (tri[0].x + tri[1].x + tri[2].x) / 3, y: (tri[0].y + tri[1].y + tri[2].y) / 3 };
      for (const v of tri) shapes.push(line(v, c));
    }
  }
  return newDoc({
    name: 'Asanoha (hemp leaf)',
    grid: { ...defaultGrid(), type: 'triangle', cols, rows, subdiv: 3 },
    shapes,
    tiling: { ...defaultTiling(), unitMM: 18 },
  });
}

function kikko(): DesignDoc {
  const cols = 2;
  const rows = 2;
  const shapes: Shape[] = [];
  for (const cell of triCells(cols, rows)) {
    for (const [a, b] of cell.edges) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      // perpendicular, scaled to the centroid distance (row height / 3)
      const nx = -dy * (TRI_ROW / 3);
      const ny = dx * (TRI_ROW / 3);
      shapes.push(line({ x: mx - nx, y: my - ny }, { x: mx + nx, y: my + ny }));
    }
  }
  return newDoc({
    name: 'Kikkō (tortoise shell)',
    grid: { ...defaultGrid(), type: 'triangle', cols, rows, subdiv: 3 },
    shapes,
    tiling: { ...defaultTiling(), unitMM: 14 },
  });
}

function shippo(): DesignDoc {
  // Circles of radius 1 centred on every point with x+y even; they meet at the odd points.
  const arc = (cx: number, cy: number, a0: number, a1: number): Shape => {
    const g = arcFromCenter({ x: cx, y: cy }, 1, a0, a1);
    return { id: newId(), kind: 'arc', a: tidy(g.a), b: tidy(g.b), sweep: g.sweep };
  };
  const shapes: Shape[] = [
    // full circle around the tile centre (1,1)
    arc(1, 1, 0, 90),
    arc(1, 1, 90, 180),
    arc(1, 1, 180, 270),
    arc(1, 1, 270, 360),
    // quarter circles from the corner circles
    arc(0, 0, 0, 90),
    arc(2, 0, 90, 180),
    arc(2, 2, 180, 270),
    arc(0, 2, 270, 360),
  ];
  return newDoc({
    name: 'Shippō (seven treasures)',
    grid: { ...defaultGrid(), type: 'square', cols: 2, rows: 2, subdiv: 2 },
    shapes,
    tiling: { ...defaultTiling(), unitMM: 10 },
  });
}

function seigaiha(): DesignDoc {
  // Fans of radius R at (0,0) and (R, R/2) in an (2R × R) tile. Each fan's rings are hidden
  // wherever a fan from the row in front (lower down) covers them.
  const R = 3;
  const fans: Pt[] = [
    { x: 0, y: 0 },
    { x: R, y: R / 2 },
  ];
  const shapes: Shape[] = [];
  for (const f of fans) {
    const front: Pt[] = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        for (const g of fans) {
          const c = { x: g.x + 2 * R * i, y: g.y + R * j };
          if (c.y > f.y + 1e-9 && Math.hypot(c.x - f.x, c.y - f.y) < 2 * R) front.push(c);
        }
      }
    }
    for (let r = 1; r <= R; r++) {
      const hidden = (t: number) => {
        const x = f.x + r * Math.cos(t);
        const y = f.y + r * Math.sin(t);
        return front.some((c) => Math.hypot(x - c.x, y - c.y) < R - 1e-9);
      };
      // Find visible runs by sampling, then refine boundaries.
      const N = 720;
      const vis: boolean[] = [];
      for (let k = 0; k < N; k++) vis.push(!hidden((2 * Math.PI * k) / N));
      if (!vis.some((v) => v)) continue;
      const step = (2 * Math.PI) / N;
      const refine = (lo: number, hi: number) => {
        // one end hidden, the other visible: bisect on angle
        const loHidden = hidden(lo);
        for (let it = 0; it < 40; it++) {
          const mid = (lo + hi) / 2;
          if (hidden(mid) === loHidden) lo = mid;
          else hi = mid;
        }
        return (lo + hi) / 2;
      };
      const emit = (t0: number, t1: number) => {
        const pieces = Math.ceil((t1 - t0) / Math.PI - 1e-9);
        for (let i = 0; i < pieces; i++) {
          const a = t0 + ((t1 - t0) * i) / pieces;
          const b = t0 + ((t1 - t0) * (i + 1)) / pieces;
          if (((b - a) * 180) / Math.PI < 2) continue;
          const g = arcFromCenter(f, r, (a * 180) / Math.PI, (b * 180) / Math.PI);
          shapes.push({ id: newId(), kind: 'arc', a: tidy(g.a), b: tidy(g.b), sweep: g.sweep });
        }
      };
      if (vis.every((v) => v)) {
        emit(0, 2 * Math.PI);
        continue;
      }
      const h0 = vis.findIndex((v) => !v);
      let runStart = -1;
      for (let s = 1; s <= N; s++) {
        const k = h0 + s;
        const v = vis[k % N];
        if (v && runStart < 0) runStart = k;
        if (!v && runStart >= 0) {
          emit(refine((runStart - 1) * step, runStart * step), refine((k - 1) * step, k * step));
          runStart = -1;
        }
      }
    }
  }
  return newDoc({
    name: 'Seigaiha (blue ocean waves)',
    grid: { ...defaultGrid(), type: 'square', cols: 2 * R, rows: R, subdiv: 2 },
    shapes,
    tiling: { ...defaultTiling(), unitMM: 10 },
  });
}

function yamagata(): DesignDoc {
  return newDoc({
    name: 'Yamagata (mountains)',
    grid: { ...defaultGrid(), type: 'square', cols: 4, rows: 2, subdiv: 1 },
    shapes: [line({ x: 0, y: 2 }, { x: 2, y: 0 }), line({ x: 2, y: 0 }, { x: 4, y: 2 })],
    tiling: { ...defaultTiling(), unitMM: 10 },
  });
}

function hishi(): DesignDoc {
  // Simple diamond lattice: both diagonals of every square.
  return newDoc({
    name: 'Hishi (diamonds)',
    grid: { ...defaultGrid(), type: 'square', cols: 2, rows: 2, subdiv: 1 },
    shapes: [
      line({ x: 0, y: 1 }, { x: 1, y: 0 }),
      line({ x: 1, y: 0 }, { x: 2, y: 1 }),
      line({ x: 2, y: 1 }, { x: 1, y: 2 }),
      line({ x: 1, y: 2 }, { x: 0, y: 1 }),
    ],
    tiling: { ...defaultTiling(), unitMM: 10 },
  });
}

export const PRESETS: Preset[] = [
  { key: 'blank-square', name: 'Blank – square grid', description: 'Start from scratch', make: () => newDoc() },
  {
    key: 'blank-tri',
    name: 'Blank – triangle / isometric grid',
    description: 'Start from scratch on a 60° grid',
    make: () => newDoc({ grid: { ...defaultGrid(), type: 'triangle', cols: 4, rows: 4, subdiv: 1 } }),
  },
  { key: 'asanoha', name: 'Asanoha', description: 'Hemp leaf stars on a triangle grid', make: asanoha },
  { key: 'kikko', name: 'Kikkō', description: 'Hexagon tortoise shell', make: kikko },
  { key: 'shippo', name: 'Shippō', description: 'Overlapping circles', make: shippo },
  { key: 'seigaiha', name: 'Seigaiha', description: 'Overlapping wave fans', make: seigaiha },
  { key: 'yamagata', name: 'Yamagata', description: 'Mountain zig-zags', make: yamagata },
  { key: 'hishi', name: 'Hishi', description: 'Diamond lattice', make: hishi },
];
