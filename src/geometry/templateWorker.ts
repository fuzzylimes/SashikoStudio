/// <reference lib="webworker" />
// Builds templates off the main thread so drawing and sliders stay smooth.
import { r4 } from '../model/shapes';
import type { Pt } from '../model/types';
import { loadManifold } from './manifoldLoader';
import { generateTemplate } from './template';
import type { BuildRequest, BuildResponse } from './templateClient';

const polysToPath = (polys: Pt[][]) =>
  polys.map((poly) => poly.map((p, i) => `${i ? 'L' : 'M'}${r4(p.x)} ${r4(p.y)}`).join('') + 'Z').join('');

self.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { id, doc, withMesh } = e.data;
  let msg: BuildResponse;
  try {
    const wasm = await loadManifold();
    const r = generateTemplate(doc, wasm, withMesh);
    msg = {
      id,
      ok: true,
      result: {
        platePath: polysToPath(r.platePolys),
        islandPath: polysToPath(r.islandPolys),
        thinPath: polysToPath(r.thinPolys),
        slotCount: r.slotCount,
        islandCount: r.islandCount,
        specksRemoved: r.specksRemoved,
        thinCount: r.thinCount,
        cutoutCount: r.cutoutCount,
        cutoutArea: r.cutoutArea,
        triangles: r.triangles,
        vertices: r.vertices,
        indices: r.indices,
      },
    };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, [r.vertices.buffer, r.indices.buffer]);
  } catch (err) {
    msg = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
  }
};
