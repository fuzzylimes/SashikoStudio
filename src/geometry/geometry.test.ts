import { beforeAll, describe, expect, it } from 'vitest';
import Module, { type ManifoldToplevel } from 'manifold-3d';
import { snapPoint, TRI_ROW } from '../model/grid';
import { defaultGrid, newDoc, newId } from '../model/defaults';
import { arcGeom, distToPolyline, flattenShape, sweepFromPoint } from '../model/shapes';
import type { DesignDoc, Pt, Shape } from '../model/types';
import { PRESETS } from '../model/presets';
import { buildWorldPaths, clipPolyline } from './layout';
import { analyzePaths, computeSlots, computeStitches } from './stitches';
import { EXCESS_CLEARANCE, EXCESS_MIN_AREA, generateTemplate, templatePaths, thinlyHeld } from './template';
import { toBinarySTL } from './stl';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

describe('grid snapping', () => {
  it('snaps to square grid subdivisions', () => {
    const g = { ...defaultGrid(), subdiv: 2 };
    expect(snapPoint({ x: 1.2, y: 0.74 }, g)).toEqual({ x: 1, y: 0.5 });
  });
  it('snaps to triangle lattice points and centroids', () => {
    const g = { ...defaultGrid(), type: 'triangle' as const, subdiv: 1 };
    const p = snapPoint({ x: 0.45, y: 0.8 }, g);
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(TRI_ROW);
    const g3 = { ...g, subdiv: 3 };
    const c = snapPoint({ x: 0.52, y: 0.3 }, g3); // centroid of (0,0),(1,0),(0.5,row)
    expect(c.x).toBeCloseTo(0.5);
    expect(c.y).toBeCloseTo(TRI_ROW / 3);
  });
});

describe('arcs', () => {
  it('quarter arc has expected centre', () => {
    const g = arcGeom({ x: 1, y: 0 }, { x: 0, y: 1 }, 90)!;
    expect(g.c.x).toBeCloseTo(0);
    expect(g.c.y).toBeCloseTo(0);
    expect(g.r).toBeCloseTo(1);
  });
  it('flattened arc stays on the circle and ends at the endpoints', () => {
    const pts = flattenShape({ id: 'a', kind: 'arc', a: { x: -1, y: 0 }, b: { x: 1, y: 0 }, sweep: 180 });
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(1);
    expect(pts[pts.length - 1]).toEqual({ x: 1, y: 0 });
  });
  it('sweepFromPoint inverts the sagitta', () => {
    const a = { x: -1, y: 0 };
    const b = { x: 1, y: 0 };
    const g = arcGeom(a, b, 180)!;
    const mid = { x: g.c.x + g.r * Math.cos(g.a0 + Math.PI / 2), y: g.c.y + g.r * Math.sin(g.a0 + Math.PI / 2) };
    expect(sweepFromPoint(a, b, mid)).toBe(180);
  });
});

describe('clipping', () => {
  it('splits a polyline that leaves and re-enters', () => {
    const pieces = clipPolyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 5 },
        { x: 0, y: 5 },
      ],
      { x0: -1, y0: -1, x1: 8, y1: 8 },
    );
    expect(pieces.length).toBe(2);
  });
});

describe('stitches and slots', () => {
  it('stops stitches short of a crossing', () => {
    const infos = analyzePaths([
      [
        { x: -10, y: 0 },
        { x: 10, y: 0 },
      ],
      [
        { x: 0, y: -10 },
        { x: 0, y: 10 },
      ],
    ]);
    expect(infos[0].breaks.map((b) => b.d)).toEqual([0, 10, 20]);
    expect(infos[0].breaks[1].sym).toBeCloseTo(Math.PI / 2);
    const st = computeStitches(infos, { length: 3, gap: 2 });
    for (const s of st) for (const p of s) expect(Math.hypot(p.x, p.y)).toBeGreaterThanOrEqual(0.99);
  });

  it('a line ending against another leaves the other one continuous', () => {
    const infos = analyzePaths([
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ],
      [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
    ]);
    const opt = { style: 'bridged' as const, slotWidth: 1.5, stitchLength: 3, stitchGap: 2, bridgeWidth: 2, maxSpan: 50 };
    const slots = computeSlots(infos, opt);
    expect(slots.length).toBe(2);
    const horiz = slots.find((s) => Math.abs(s[0].y) < 1e-9)!;
    expect(horiz[0].x).toBeCloseTo(1.75); // bridge/2 + slotWidth/2 from the free end
    // The stem stops far enough from the through-slot to leave a 2mm bridge.
    const stem = slots.find((s) => s !== horiz)!;
    const nearest = Math.min(...stem.map((p) => p.y));
    expect(nearest - 0.75 - 0.75).toBeCloseTo(2);
    // Stitches still pause at the junction on both lines.
    const st = computeStitches(infos, { length: 3, gap: 2 });
    for (const s of st) for (const p of s) expect(Math.hypot(p.x - 10, p.y)).toBeGreaterThanOrEqual(0.99);
  });

  it('bridged slots respect the maximum span', () => {
    const infos = analyzePaths([
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
    ]);
    const slots = computeSlots(infos, {
      style: 'bridged',
      slotWidth: 1.5,
      stitchLength: 3,
      stitchGap: 2,
      bridgeWidth: 2,
      maxSpan: 25,
    });
    expect(slots.length).toBe(4);
    for (const s of slots) expect(s[s.length - 1].x - s[0].x + 1.5).toBeLessThanOrEqual(25.001);
  });
});

describe('templates', () => {
  it('empty design gives a plain plate', () => {
    const r = generateTemplate(newDoc(), wasm);
    expect(r.slotCount).toBe(0);
    expect(r.islandCount).toBe(0);
    expect(r.thinCount).toBe(0);
    expect(r.cutoutCount).toBe(0);
    expect(r.triangles).toBeGreaterThan(0);
  });

  for (const preset of PRESETS.filter((p) => !p.key.startsWith('blank'))) {
    for (const style of ['bridged', 'dashed'] as const) {
      it(`${preset.name} (${style}) builds a single-piece plate`, () => {
        const doc = preset.make();
        doc.template.style = style;
        const t0 = performance.now();
        const r = generateTemplate(doc, wasm);
        const ms = performance.now() - t0;
        const paths = buildWorldPaths(doc, { x0: -70, y0: -70, x1: 70, y1: 70 });
        console.log(
          `${preset.key.padEnd(9)} ${style.padEnd(7)} paths=${paths.length} slots=${r.slotCount} islands=${r.islandCount} specks=${r.specksRemoved} tris=${r.triangles} ${ms.toFixed(0)}ms`,
        );
        expect(r.slotCount).toBeGreaterThan(10);
        expect(r.islandCount).toBe(0);
        // Nothing hangs on by walls a 0.4 mm nozzle can't print.
        expect(r.thinCount).toBe(0);
        // Lines everywhere: no solid area is far enough from them to be cut out.
        expect(r.cutoutCount).toBe(0);
        // Every vertex lies within the plate.
        for (let i = 0; i < r.vertices.length; i += 3) {
          expect(Math.abs(r.vertices[i])).toBeLessThanOrEqual(75.0001);
          expect(Math.abs(r.vertices[i + 1])).toBeLessThanOrEqual(75.0001);
          expect(r.vertices[i + 2]).toBeGreaterThanOrEqual(-1e-6);
          expect(r.vertices[i + 2]).toBeLessThanOrEqual(1.2001);
        }
        const stl = toBinarySTL(r.vertices, r.indices);
        expect(stl.byteLength).toBe(84 + r.triangles * 50);
      });
    }
  }
});

/** Lines from the middle of a cols×cols square tile out to each of `ends` (grid units). */
function starDoc(cols: number, ends: [number, number][]): DesignDoc {
  const c = { x: cols / 2, y: cols / 2 };
  const shapes: Shape[] = ends.map(([dx, dy]) => ({ id: newId(), kind: 'line', a: c, b: { x: c.x + dx, y: c.y + dy } }));
  return newDoc({ shapes, grid: { ...defaultGrid(), cols, rows: cols } });
}

/** A 16-point star: neighbouring lines only 18–27° apart, so slot ends crowd together. */
const STAR16: [number, number][] = [
  [2, 0], [0, 2], [-2, 0], [0, -2],
  [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2],
  [1, 1], [-1, 1], [1, -1], [-1, -1],
];

describe('walls thinner than the nozzle', () => {
  /** A big plate with a 6 mm square hanging off it by a bridge `w` wide (model space). */
  const hanging = (w: number) => {
    const { CrossSection } = wasm;
    const trash: { delete(): void }[] = [];
    const keep = <T extends { delete(): void }>(o: T): T => (trash.push(o), o);
    const plate = keep(
      CrossSection.union([
        keep(CrossSection.square([30, 30])),
        keep(CrossSection.square([w, 2]).translate([15 - w / 2, 30])),
        keep(CrossSection.square([6, 6]).translate([12, 32])),
      ]),
    );
    return { plate, keep, done: () => trash.forEach((o) => o.delete()) };
  };

  it('flags a piece held on by a bridge narrower than the nozzle', () => {
    // The real case: a star centre held by a ~0.26 mm bridge vanished with a 0.4 mm nozzle.
    const h = hanging(0.26);
    expect(h.plate.decompose().length).toBe(1);
    const thin = thinlyHeld(h.plate, 0.4, h.keep);
    expect(thin.length).toBe(1);
    expect(thin[0].area()).toBeGreaterThan(30);
    expect(thinlyHeld(h.plate, 0.2, h.keep).length).toBe(0);
    h.done();
  });

  it('leaves a bridge at least as wide as the nozzle alone', () => {
    const h = hanging(0.6);
    expect(thinlyHeld(h.plate, 0.4, h.keep).length).toBe(0);
    expect(thinlyHeld(h.plate, 0.8, h.keep).length).toBe(1);
    h.done();
  });

  it('a wider bridge width fixes a star whose centre is held on too thinly', () => {
    const doc = starDoc(4, STAR16);
    doc.template.nozzle = 0.8;
    const thin = generateTemplate(doc, wasm, false);
    expect(thin.thinCount).toBeGreaterThan(0);
    expect(thin.islandCount).toBe(0);

    doc.template.bridgeWidth = 3;
    expect(generateTemplate(doc, wasm, false).thinCount).toBe(0);
  });

  it('the default 0.4 mm nozzle is happy with the default star', () => {
    expect(generateTemplate(starDoc(4, STAR16), wasm, false).thinCount).toBe(0);
  });
});

describe('removing excess plastic', () => {
  const PLUS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  /** Plate outlines that are cut-outs: holes nowhere near a line and not the plate's outer edge. */
  function cutouts(doc: DesignDoc, polys: Pt[][]) {
    const paths = templatePaths(doc);
    const edge = doc.template.size / 2 - 0.01;
    const dist = (p: Pt) => Math.min(...paths.map((q) => distToPolyline(p, q)));
    return polys
      .filter((poly) => poly.every((p) => Math.abs(p.x) < edge && Math.abs(p.y) < edge))
      .map((poly) => ({ poly, minDist: Math.min(...poly.map(dist)) }))
      .filter((c) => c.minDist > doc.template.slotWidth);
  }

  for (const [name, doc] of [
    ['small crosses', () => starDoc(6, PLUS)],
    ['isolated stars', () => starDoc(8, STAR16.slice(0, 4).concat(STAR16.slice(12)))],
    ['short diagonals', () => starDoc(5, [[1, 1], [-1, 1]])],
  ] as const) {
    it(`cuts out solid areas of a sparse design (${name}) without setting anything loose`, () => {
      const d = doc();
      const r = generateTemplate(d, wasm);
      expect(r.cutoutCount).toBeGreaterThan(0);
      expect(r.islandCount).toBe(0);
      expect(r.thinCount).toBe(0);

      const found = cutouts(d, r.platePolys);
      expect(found.length).toBe(r.cutoutCount);
      const inner = d.template.size / 2 - d.template.border;
      for (const { poly, minDist } of found) {
        // At least 1 cm from every line (less a hair for round corners drawn as straight edges)...
        expect(minDist).toBeGreaterThan(EXCESS_CLEARANCE - 0.1);
        // ...and from the inside edge of the border.
        for (const p of poly) expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThanOrEqual(inner - EXCESS_CLEARANCE + 1e-3);
        // And each is at least 1 cm².
        let a = 0;
        for (let i = 0; i < poly.length; i++) {
          const p = poly[i];
          const q = poly[(i + 1) % poly.length];
          a += p.x * q.y - q.x * p.y;
        }
        expect(Math.abs(a / 2)).toBeGreaterThanOrEqual(EXCESS_MIN_AREA - 1e-6);
      }

      // Turning it off leaves the plate solid.
      const off = generateTemplate({ ...d, template: { ...d.template, removeExcess: false } }, wasm);
      expect(off.cutoutCount).toBe(0);
      expect(r.cutoutArea).toBeGreaterThan(0);
      expect(r.triangles).not.toBe(off.triangles);
    });
  }

  it('leaves nothing to cut when the plate is too small for the clearance', () => {
    const d = starDoc(6, PLUS);
    d.template.size = 40;
    expect(generateTemplate(d, wasm, false).cutoutCount).toBe(0);
  });
});
