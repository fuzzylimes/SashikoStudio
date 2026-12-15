import { defaultGrid, defaultStitch, defaultTemplate, defaultTiling, newDoc, newId } from './defaults';
import type { DesignDoc, Pt, Shape } from './types';

const CURRENT_KEY = 'sashiko-studio:current';
const LIBRARY_KEY = 'sashiko-studio:library';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** The id of the design that was open last time. */
export function loadCurrentId(): string | null {
  return read<string>(CURRENT_KEY);
}

export function saveCurrentId(id: string) {
  write(CURRENT_KEY, id);
}

export function listLibrary(): DesignDoc[] {
  const lib = read<Record<string, unknown>>(LIBRARY_KEY) ?? {};
  const docs: DesignDoc[] = [];
  for (const raw of Object.values(lib)) {
    try {
      docs.push(normalizeDoc(raw));
    } catch {
      /* skip corrupt entries */
    }
  }
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getFromLibrary(id: string): DesignDoc | null {
  const lib = read<Record<string, unknown>>(LIBRARY_KEY) ?? {};
  try {
    return lib[id] ? normalizeDoc(lib[id]) : null;
  } catch {
    return null;
  }
}

export function saveToLibrary(doc: DesignDoc): boolean {
  const lib = read<Record<string, unknown>>(LIBRARY_KEY) ?? {};
  lib[doc.id] = doc;
  return write(LIBRARY_KEY, lib);
}

export function deleteFromLibrary(id: string) {
  const lib = read<Record<string, unknown>>(LIBRARY_KEY) ?? {};
  delete lib[id];
  write(LIBRARY_KEY, lib);
}

// ---------------------------------------------------------------------------------------------
// Validation: tolerate older/partial files by filling in defaults.

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function pt(v: unknown): Pt {
  const o = v as { x?: unknown; y?: unknown } | null;
  if (!o || typeof o.x !== 'number' || typeof o.y !== 'number' || !isFinite(o.x) || !isFinite(o.y)) {
    throw new Error('bad point');
  }
  return { x: o.x, y: o.y };
}

function shape(v: unknown): Shape | null {
  const o = v as Record<string, unknown> | null;
  if (!o) return null;
  try {
    const id = typeof o.id === 'string' ? o.id : newId();
    if (o.kind === 'line') return { id, kind: 'line', a: pt(o.a), b: pt(o.b) };
    if (o.kind === 'arc') return { id, kind: 'arc', a: pt(o.a), b: pt(o.b), sweep: num(o.sweep, 90, -359, 359) };
    if (o.kind === 'curve') return { id, kind: 'curve', a: pt(o.a), b: pt(o.b), c: pt(o.c) };
  } catch {
    return null;
  }
  return null;
}

function pick<T extends object>(defaults: T, raw: unknown): T {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...defaults } as Record<string, unknown>;
  for (const [k, dv] of Object.entries(defaults)) {
    const v = src[k];
    if (v === undefined) continue;
    if (typeof dv === 'number') out[k] = num(v, dv);
    else if (typeof v === typeof dv) out[k] = v;
  }
  return out as T;
}

/** Turn anything parsed from JSON into a valid DesignDoc, or throw if it isn't one. */
export function normalizeDoc(raw: unknown): DesignDoc {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.shapes)) {
    throw new Error('This file is not a Sashiko Studio design.');
  }
  const grid = pick(defaultGrid(), o.grid);
  if (grid.type !== 'square' && grid.type !== 'triangle') grid.type = 'square';
  grid.cols = Math.round(num(grid.cols, 4, 1, 48));
  grid.rows = Math.round(num(grid.rows, 4, 1, 48));
  if (grid.type === 'triangle' && grid.rows % 2) grid.rows += 1;
  grid.subdiv = Math.round(num(grid.subdiv, 1, 1, 6));
  const tiling = pick(defaultTiling(), o.tiling);
  tiling.unitMM = num(tiling.unitMM, 10, 1, 100);
  const stitch = pick(defaultStitch(), o.stitch);
  const template = pick(defaultTemplate(), o.template);
  return newDoc({
    id: typeof o.id === 'string' ? o.id : newId(),
    name: typeof o.name === 'string' && o.name.trim() ? o.name : 'Untitled design',
    grid,
    shapes: (o.shapes as unknown[]).map(shape).filter((s): s is Shape => s !== null),
    tiling,
    stitch,
    template,
    updatedAt: num(o.updatedAt, Date.now()),
  });
}

// ---------------------------------------------------------------------------------------------
// Files

export function safeFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/[^\p{L}\p{N}\-_ ]+/gu, '')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'design'
  );
}

export function downloadBlob(data: BlobPart, filename: string, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportDesignFile(doc: DesignDoc) {
  downloadBlob(JSON.stringify(doc, null, 2), `${safeFilename(doc.name)}.sashiko.json`, 'application/json');
}

export async function readDesignFile(file: File): Promise<DesignDoc> {
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file could not be read as a design file.');
  }
  return normalizeDoc(raw);
}
