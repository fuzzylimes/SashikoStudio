import type { DesignDoc } from '../model/types';

/** A built template, ready to draw (SVG path data in mm, y down) and/or export. */
export interface BuiltTemplate {
  platePath: string;
  islandPath: string;
  /** Pieces held on only by walls thinner than the nozzle. */
  thinPath: string;
  slotCount: number;
  islandCount: number;
  specksRemoved: number;
  thinCount: number;
  cutoutCount: number;
  cutoutArea: number;
  triangles: number;
  /** Empty unless built with a mesh (for export). */
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface BuildRequest {
  id: number;
  doc: DesignDoc;
  withMesh: boolean;
}

export type BuildResponse = { id: number; ok: true; result: BuiltTemplate } | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: BuiltTemplate) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./templateWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<BuildResponse>) => {
      const job = pending.get(e.data.id);
      if (!job) return;
      pending.delete(e.data.id);
      if (e.data.ok) job.resolve(e.data.result);
      else job.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      // A crashed worker fails everything waiting on it; the next request starts a fresh one.
      for (const job of pending.values()) job.reject(new Error(e.message || 'Template builder crashed'));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

/** Build a template in the background worker. Requests are handled in order. */
export function buildTemplate(doc: DesignDoc, withMesh: boolean): Promise<BuiltTemplate> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, doc, withMesh } satisfies BuildRequest);
  });
}
