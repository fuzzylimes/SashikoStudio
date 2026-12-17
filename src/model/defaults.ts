import type {
  DesignDoc,
  GridSettings,
  StitchSettings,
  TemplateSettings,
  TilingSettings,
} from './types';

export function newId(): string {
  // crypto.randomUUID is unavailable on plain-http LAN origins (e.g. testing on an iPad), so roll our own.
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export const defaultGrid = (): GridSettings => ({
  type: 'square',
  cols: 4,
  rows: 4,
  subdiv: 1,
  diagonals: true,
});

export const defaultTiling = (): TilingSettings => ({
  layout: 'grid',
  offset: 0.5,
  mirror: 'none',
  rotation: 0,
  gapX: 0,
  gapY: 0,
  anchor: 'center',
  shiftX: 0,
  shiftY: 0,
  unitMM: 10,
});

export const defaultStitch = (): StitchSettings => ({
  length: 3.5,
  gap: 2,
  threadWidth: 1.1,
  threadColor: '#f4efe4',
  fabricColor: '#1f2f4f',
  previewSize: 200,
  showTemplateOutline: true,
});

export const defaultTemplate = (): TemplateSettings => ({
  style: 'bridged',
  size: 150,
  border: 5,
  thickness: 1.2,
  slotWidth: 1.5,
  bridgeWidth: 2,
  maxSpan: 25,
  nozzle: 0.4,
  removeExcess: true,
});

export function newDoc(partial: Partial<DesignDoc> = {}): DesignDoc {
  return {
    app: 'sashiko-studio',
    version: 1,
    id: newId(),
    name: 'Untitled design',
    grid: defaultGrid(),
    shapes: [],
    tiling: defaultTiling(),
    stitch: defaultStitch(),
    template: defaultTemplate(),
    updatedAt: Date.now(),
    ...partial,
  };
}
