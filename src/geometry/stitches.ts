import type { Pt } from '../model/types';

/**
 * A place along a path where stitching stops: the path's ends, and every point where it meets
 * or crosses another line. The angles are used to decide how far back a template slot must stop
 * so that a solid bridge is left between neighbouring slots.
 */
export interface Break {
  d: number;
  /** Smallest angle (radians) to another line at a crossing or shared corner; π if none. */
  sym: number;
  /** Smallest angle at which this path *ends against* another line (a T-junction); Infinity if none. */
  tee: number;
  /**
   * True when the only thing here is another line ending against this one while this path carries
   * straight on. Stitches still pause here, but template slots continue through it.
   */
  through: boolean;
}

const endBreak = (d: number): Break => ({ d, sym: Math.PI, tee: Infinity, through: false });

export interface PathInfo {
  pts: Pt[];
  /** Cumulative length at each vertex. */
  cum: number[];
  len: number;
  breaks: Break[];
}

const MERGE_DIST = 0.05; // mm

function cumulative(pts: Pt[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  return cum;
}

function angleBetween(ax: number, ay: number, bx: number, by: number): number {
  const dot = ax * bx + ay * by;
  const cr = ax * by - ay * bx;
  return Math.abs(Math.atan2(cr, dot)); // 0..π
}

/** Find path ends and all crossings/touches between paths (spatial-hashed segment tests). */
export function analyzePaths(paths: Pt[][]): PathInfo[] {
  const infos: PathInfo[] = paths.map((pts) => {
    const cum = cumulative(pts);
    const len = cum[cum.length - 1];
    return { pts, cum, len, breaks: [endBreak(0), endBreak(len)] };
  });

  // Flatten segments.
  const segPath: number[] = [];
  const segIdx: number[] = [];
  for (let p = 0; p < paths.length; p++) {
    for (let k = 1; k < paths[p].length; k++) {
      segPath.push(p);
      segIdx.push(k - 1);
    }
  }
  const nSeg = segPath.length;
  if (nSeg === 0) return infos;

  const CELL = 4; // mm
  const grid = new Map<string, number[]>();
  for (let s = 0; s < nSeg; s++) {
    const a = paths[segPath[s]][segIdx[s]];
    const b = paths[segPath[s]][segIdx[s] + 1];
    const cx0 = Math.floor((Math.min(a.x, b.x) - 0.02) / CELL);
    const cx1 = Math.floor((Math.max(a.x, b.x) + 0.02) / CELL);
    const cy0 = Math.floor((Math.min(a.y, b.y) - 0.02) / CELL);
    const cy1 = Math.floor((Math.max(a.y, b.y) + 0.02) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cx + ',' + cy;
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(s);
      }
    }
  }

  const tested = new Set<number>();
  for (const list of grid.values()) {
    for (let m = 0; m < list.length; m++) {
      for (let n = m + 1; n < list.length; n++) {
        const s1 = list[m];
        const s2 = list[n];
        const pairKey = s1 * nSeg + s2;
        if (tested.has(pairKey)) continue;
        tested.add(pairKey);
        const p1 = segPath[s1];
        const p2 = segPath[s2];
        const k1 = segIdx[s1];
        const k2 = segIdx[s2];
        if (p1 === p2 && Math.abs(k1 - k2) <= 1) continue;
        intersect(infos[p1], k1, infos[p2], k2);
      }
    }
  }

  for (const info of infos) {
    info.breaks.sort((x, y) => x.d - y.d);
    const merged: Break[] = [];
    for (const b of info.breaks) {
      const last = merged[merged.length - 1];
      if (last && b.d - last.d < MERGE_DIST) {
        last.sym = Math.min(last.sym, b.sym);
        last.tee = Math.min(last.tee, b.tee);
        last.through = last.through && b.through;
        // keep path ends exactly at the ends
        if (b.d === info.len) last.d = info.len;
      } else merged.push({ ...b });
    }
    info.breaks = merged;
  }
  return infos;
}

function intersect(A: PathInfo, ka: number, B: PathInfo, kb: number) {
  const a1 = A.pts[ka];
  const a2 = A.pts[ka + 1];
  const b1 = B.pts[kb];
  const b2 = B.pts[kb + 1];
  const rx = a2.x - a1.x;
  const ry = a2.y - a1.y;
  const sx = b2.x - b1.x;
  const sy = b2.y - b1.y;
  const la = Math.hypot(rx, ry);
  const lb = Math.hypot(sx, sy);
  if (la < 1e-9 || lb < 1e-9) return;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-6 * la * lb) return; // parallel / collinear
  const qx = b1.x - a1.x;
  const qy = b1.y - a1.y;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * ry - qy * rx) / denom;
  const tolA = 0.02 / la;
  const tolB = 0.02 / lb;
  if (t < -tolA || t > 1 + tolA || u < -tolB || u > 1 + tolB) return;
  const tc = Math.min(1, Math.max(0, t));
  const uc = Math.min(1, Math.max(0, u));

  const raysA = rays(rx, ry, tc, tolA, ka, A.pts.length - 1);
  const raysB = rays(sx, sy, uc, tolB, kb, B.pts.length - 1);
  let angle = Math.PI;
  for (const ra of raysA) for (const rb of raysB) angle = Math.min(angle, angleBetween(ra[0], ra[1], rb[0], rb[1]));

  const endA = raysA.length === 1;
  const endB = raysB.length === 1;
  const dA = A.cum[ka] + tc * la;
  const dB = B.cum[kb] + uc * lb;
  if (endA !== endB) {
    // T-junction: one path ends against the other, which carries on.
    const tee = { sym: Math.PI, tee: angle, through: false };
    const thru = { sym: Math.PI, tee: Infinity, through: true };
    A.breaks.push({ d: dA, ...(endA ? tee : thru) });
    B.breaks.push({ d: dB, ...(endB ? tee : thru) });
  } else {
    // Crossing (both carry on) or shared corner (both end).
    A.breaks.push({ d: dA, sym: angle, tee: Infinity, through: false });
    B.breaks.push({ d: dB, sym: angle, tee: Infinity, through: false });
  }
}

/** Directions leaving an intersection point along a segment (one if at a path end, else two). */
function rays(dx: number, dy: number, t: number, tol: number, k: number, nSegs: number): [number, number][] {
  const atStart = t <= tol && k === 0;
  const atEnd = t >= 1 - tol && k === nSegs - 1;
  if (atStart) return [[dx, dy]];
  if (atEnd) return [[-dx, -dy]];
  return [
    [dx, dy],
    [-dx, -dy],
  ];
}

/** The portion of a path between distances d0 and d1, as a polyline. */
export function subPath(info: PathInfo, d0: number, d1: number): Pt[] {
  const { pts, cum } = info;
  const at = (d: number): Pt => {
    let k = 1;
    while (k < cum.length - 1 && cum[k] < d) k++;
    const segLen = cum[k] - cum[k - 1];
    const t = segLen > 0 ? (d - cum[k - 1]) / segLen : 0;
    return { x: pts[k - 1].x + t * (pts[k].x - pts[k - 1].x), y: pts[k - 1].y + t * (pts[k].y - pts[k - 1].y) };
  };
  const out: Pt[] = [at(d0)];
  for (let k = 1; k < pts.length - 1; k++) {
    if (cum[k] > d0 && cum[k] < d1) out.push(pts[k]);
  }
  out.push(at(d1));
  return out;
}

/**
 * Lay out evenly spaced runs along a stretch of length `len`: runs of roughly `run` length
 * separated by exactly `gap`. Returns [start, end] offsets. The count is rounded to whatever
 * best fits; runs shorter than `minRun` are dropped by reducing the count.
 */
function fitRuns(len: number, run: number, gap: number, minRun: number): [number, number][] {
  if (len < minRun) return [];
  let n = Math.max(1, Math.round((len + gap) / (run + gap)));
  let l = (len - (n - 1) * gap) / n;
  while (n > 1 && l < minRun) {
    n--;
    l = (len - (n - 1) * gap) / n;
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const s = i * (l + gap);
    out.push([s, s + l]);
  }
  return out;
}

export interface StitchOptions {
  length: number;
  gap: number;
  /** Shorten each stitch by this much at both ends (to make room for round line caps). */
  trim?: number;
}

/** Stitches for the sewn preview: each piece between breaks gets an even run of stitches. */
export function computeStitches(infos: PathInfo[], opt: StitchOptions): Pt[][] {
  const out: Pt[][] = [];
  const minRun = Math.min(0.6, opt.length);
  for (const info of infos) {
    for (let k = 1; k < info.breaks.length; k++) {
      const d0 = info.breaks[k - 1].d + opt.gap / 2;
      const d1 = info.breaks[k].d - opt.gap / 2;
      const trim = opt.trim ?? 0;
      for (const [s, e] of fitRuns(d1 - d0, opt.length, opt.gap, minRun)) {
        const a = d0 + s + trim;
        const b = d0 + e - trim;
        out.push(b > a ? subPath(info, a, b) : subPath(info, (a + b) / 2, (a + b) / 2));
      }
    }
  }
  return out;
}

/**
 * How far back from a junction a slot must stop so that the solid material left between it and
 * the neighbouring slots is about `bridge` wide, given the angles between them. Very sharp angles
 * are capped so short lines don't vanish entirely (the island check catches any trouble).
 */
export function junctionInset(b: Break, bridge: number, slotWidth: number): number {
  const bw = bridge + slotWidth;
  let inset = bridge / 2;
  if (b.sym < Math.PI - 1e-6) {
    // Both slots stop short of the point: their rounded ends must be `bridge` apart.
    const center = Math.min((bw / 2) / Math.sin(Math.max(b.sym, 1e-3) / 2), 1.25 * bw);
    inset = Math.max(inset, center - slotWidth / 2);
  }
  if (Number.isFinite(b.tee)) {
    // This slot stops short of another slot that runs straight past.
    const center = Math.min(bw / Math.sin(Math.max(b.tee, 1e-3)), 2 * bw);
    inset = Math.max(inset, center - slotWidth / 2);
  }
  return inset;
}

export interface SlotOptions {
  style: 'dashed' | 'bridged';
  slotWidth: number;
  /** dashed: stitch length / gap */
  stitchLength: number;
  stitchGap: number;
  /** bridged */
  bridgeWidth: number;
  maxSpan: number;
}

/**
 * Slot centre-lines for the template. Each returned polyline is the centre-line of a slot with
 * round ends (so the slot's full extent is the centre-line plus slotWidth/2 at each end).
 */
export function computeSlots(infos: PathInfo[], opt: SlotOptions): Pt[][] {
  const out: Pt[][] = [];
  const w = opt.slotWidth;
  const bridge = opt.style === 'dashed' ? opt.stitchGap : opt.bridgeWidth;
  const run = opt.style === 'dashed' ? opt.stitchLength : opt.maxSpan;
  for (const info of infos) {
    const breaks = info.breaks.filter((b) => !b.through);
    for (let k = 1; k < breaks.length; k++) {
      const b0 = breaks[k - 1];
      const b1 = breaks[k];
      const d0 = b0.d + junctionInset(b0, bridge, w);
      const d1 = b1.d - junctionInset(b1, bridge, w);
      const len = d1 - d0;
      let runs: [number, number][];
      if (opt.style === 'dashed') {
        runs = fitRuns(len, run, bridge, w);
      } else {
        if (len < w) continue;
        const n = Math.max(1, Math.ceil((len + bridge) / (run + bridge)));
        const l = (len - (n - 1) * bridge) / n;
        runs = [];
        for (let i = 0; i < n; i++) runs.push([i * (l + bridge), i * (l + bridge) + l]);
      }
      for (const [s, e] of runs) {
        // Shrink so the rounded ends stay within the run.
        const cs = d0 + s + w / 2;
        const ce = d0 + e - w / 2;
        out.push(ce > cs ? subPath(info, cs, ce) : subPath(info, (cs + ce) / 2, (cs + ce) / 2));
      }
    }
  }
  return out;
}
