import type { CrossSection as CS, ManifoldToplevel } from 'manifold-3d';
import type { DesignDoc, Pt } from '../model/types';
import { buildWorldPaths } from './layout';
import { analyzePaths, computeSlots } from './stitches';

export interface TemplateResult {
  /** Final plate outline + holes (mm, y down, centred) for drawing; use even-odd fill. */
  platePolys: Pt[][];
  /** Loose pieces that would fall out of the plate (mm, y down). */
  islandPolys: Pt[][];
  slotCount: number;
  /** Large loose pieces (a real problem: part of the design would be lost). */
  islandCount: number;
  /** Tiny loose specks that were removed automatically. */
  specksRemoved: number;
  triangles: number;
  /** Binary-ready mesh: xyz per vertex, 3 indices per triangle. */
  vertices: Float32Array;
  indices: Uint32Array;
}

/** Pieces smaller than this (mm²) just become part of the hole. */
const SPECK_AREA = 4;

/** Closed outline of a slot of half-width r around centre-line `cl`, with round ends. */
export function strokePolygon(cl: Pt[], r: number, capSegs = 8): Pt[] {
  const pts: Pt[] = [];
  for (const p of cl) {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) pts.push(p);
  }
  if (pts.length < 2) {
    const c = pts[0] ?? cl[0];
    const out: Pt[] = [];
    for (let i = 0; i < capSegs * 2; i++) {
      const t = (Math.PI * i) / capSegs;
      out.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
    }
    return out;
  }
  const n = pts.length;
  const segN: Pt[] = [];
  const segT: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const l = Math.hypot(dx, dy);
    segT.push({ x: dx / l, y: dy / l });
    segN.push({ x: -dy / l, y: dx / l });
  }
  const vn: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) vn.push(segN[0]);
    else if (i === n - 1) vn.push(segN[n - 2]);
    else {
      const a = segN[i - 1];
      const b = segN[i];
      let x = a.x + b.x;
      let y = a.y + b.y;
      const l = Math.hypot(x, y) || 1;
      x /= l;
      y /= l;
      const cos = Math.max(0.5, x * a.x + y * a.y);
      vn.push({ x: x / cos, y: y / cos });
    }
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) out.push({ x: pts[i].x + vn[i].x * r, y: pts[i].y + vn[i].y * r });
  // end cap
  {
    const e = pts[n - 1];
    const t = segT[n - 2];
    const nn = segN[n - 2];
    for (let i = 1; i < capSegs; i++) {
      const th = (Math.PI * i) / capSegs;
      out.push({
        x: e.x + r * (nn.x * Math.cos(th) + t.x * Math.sin(th)),
        y: e.y + r * (nn.y * Math.cos(th) + t.y * Math.sin(th)),
      });
    }
  }
  for (let i = n - 1; i >= 0; i--) out.push({ x: pts[i].x - vn[i].x * r, y: pts[i].y - vn[i].y * r });
  // start cap
  {
    const s = pts[0];
    const t = segT[0];
    const nn = segN[0];
    for (let i = 1; i < capSegs; i++) {
      const th = (Math.PI * i) / capSegs;
      out.push({
        x: s.x + r * (-nn.x * Math.cos(th) - t.x * Math.sin(th)),
        y: s.y + r * (-nn.y * Math.cos(th) - t.y * Math.sin(th)),
      });
    }
  }
  return out;
}

function signedArea(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * Slot centre-lines for a design, in template mm (y down, centred). Shared by the template
 * generator and anything that wants to preview the slots without Manifold.
 */
export function templateSlots(doc: DesignDoc): Pt[][] {
  const t = doc.template;
  const inner = t.size / 2 - t.border;
  const paths = buildWorldPaths(doc, { x0: -inner, y0: -inner, x1: inner, y1: inner });
  const infos = analyzePaths(paths);
  return computeSlots(infos, {
    style: t.style,
    slotWidth: t.slotWidth,
    stitchLength: doc.stitch.length,
    stitchGap: doc.stitch.gap,
    bridgeWidth: t.bridgeWidth,
    maxSpan: t.maxSpan,
  });
}

/**
 * Build the printable template: a square plate with the pattern cut through as slots. The
 * model is mirrored in Y so that, viewed from above on the print bed, it matches the screen.
 */
export function generateTemplate(doc: DesignDoc, wasm: ManifoldToplevel, withMesh = true): TemplateResult {
  const { CrossSection } = wasm;
  const t = doc.template;
  const inner = t.size / 2 - t.border;
  const slots = templateSlots(doc);
  const r = t.slotWidth / 2;

  // Model space is y-up; flip from screen space.
  const polys: [number, number][][] = [];
  for (const cl of slots) {
    const poly = strokePolygon(cl, r).map((p) => [p.x, -p.y] as [number, number]);
    if (poly.length < 3) continue;
    if (signedArea(poly) < 0) poly.reverse();
    polys.push(poly);
  }

  const trash: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(o: T): T => {
    trash.push(o);
    return o;
  };

  try {
    let plate = keep(CrossSection.square([t.size, t.size], true));
    if (polys.length) {
      const cut = keep(new CrossSection(polys));
      const innerSq = keep(CrossSection.square([inner * 2, inner * 2], true));
      const clipped = keep(cut.intersect(innerSq));
      plate = keep(plate.subtract(clipped));
    }

    const parts = plate.decompose().map(keep);
    parts.sort((a, b) => b.area() - a.area());
    const main = parts[0];
    const islands: CS[] = [];
    let specks = 0;
    for (const p of parts.slice(1)) {
      if (p.area() < SPECK_AREA) specks++;
      else islands.push(p);
    }
    const final = islands.length ? keep(CrossSection.union([main, ...islands])) : main;

    let vertices = new Float32Array(0);
    let indices = new Uint32Array(0);
    if (withMesh) {
      const solid = keep(final.extrude(t.thickness));
      const mesh = solid.getMesh();
      const np = mesh.numProp;
      const nv = mesh.vertProperties.length / np;
      vertices = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) {
        vertices[i * 3] = mesh.vertProperties[i * np];
        vertices[i * 3 + 1] = mesh.vertProperties[i * np + 1];
        vertices[i * 3 + 2] = mesh.vertProperties[i * np + 2];
      }
      indices = new Uint32Array(mesh.triVerts);
    }

    const toScreen = (cs: CS) => cs.toPolygons().map((poly) => poly.map(([x, y]) => ({ x, y: -y })));
    return {
      platePolys: toScreen(main),
      islandPolys: islands.flatMap(toScreen),
      slotCount: polys.length,
      islandCount: islands.length,
      specksRemoved: specks,
      triangles: indices.length / 3,
      vertices,
      indices,
    };
  } finally {
    for (const o of trash) {
      try {
        o.delete();
      } catch {
        /* already freed */
      }
    }
  }
}
