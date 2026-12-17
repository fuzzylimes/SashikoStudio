/** A point. In the design editor these are "grid units"; in output geometry they are millimetres. */
export interface Pt {
  x: number;
  y: number;
}

export type GridType = 'square' | 'triangle';

export interface LineShape {
  id: string;
  kind: 'line';
  a: Pt;
  b: Pt;
}

/** A circular arc from `a` to `b`. `sweep` is the signed angle (degrees) the arc turns through. */
export interface ArcShape {
  id: string;
  kind: 'arc';
  a: Pt;
  b: Pt;
  sweep: number;
}

/** A quadratic curve from `a` to `b` bent toward control point `c`. */
export interface CurveShape {
  id: string;
  kind: 'curve';
  a: Pt;
  b: Pt;
  c: Pt;
}

export type Shape = LineShape | ArcShape | CurveShape;

export interface GridSettings {
  type: GridType;
  /** Tile width in grid units. */
  cols: number;
  /** Tile height in grid rows (must be even for triangle grids so the tile repeats cleanly). */
  rows: number;
  /** Snap subdivisions per grid unit (1 = grid points only, 2 = halves, 3 = thirds...). */
  subdiv: number;
  /** Show diagonal guide lines on square grids. */
  diagonals: boolean;
}

export type TileLayout = 'grid' | 'brick' | 'halfdrop';
export type MirrorMode = 'none' | 'x' | 'y' | 'xy';

export interface TilingSettings {
  layout: TileLayout;
  /** Fraction of a tile that alternate rows (brick) or columns (half-drop) are shifted by. */
  offset: number;
  mirror: MirrorMode;
  /** Whole-pattern rotation, degrees. */
  rotation: number;
  /** Extra space between tiles, in grid units. */
  gapX: number;
  gapY: number;
  /** What sits at the very centre of the template: the middle of a tile or a tile corner. */
  anchor: 'center' | 'corner';
  /** Fine positioning nudge, in grid units. */
  shiftX: number;
  shiftY: number;
  /** Physical size of one grid unit, mm. */
  unitMM: number;
}

export interface StitchSettings {
  /** Stitch length, mm. */
  length: number;
  /** Gap between stitches, mm. */
  gap: number;
  /** Thread thickness for the preview, mm. */
  threadWidth: number;
  threadColor: string;
  fabricColor: string;
  /** Width of the fabric area shown in the sewn preview, mm. */
  previewSize: number;
  showTemplateOutline: boolean;
}

export type TemplateStyle = 'dashed' | 'bridged';

export interface TemplateSettings {
  style: TemplateStyle;
  /** Overall plate size (square), mm. */
  size: number;
  /** Solid border around the edge, mm. */
  border: number;
  /** Plate thickness, mm. */
  thickness: number;
  /** Width of the cut slots, mm. */
  slotWidth: number;
  /** Width of the solid bridges that hold the plate together (bridged style), mm. */
  bridgeWidth: number;
  /** Longest unbroken slot before a bridge is added (bridged style), mm. */
  maxSpan: number;
  /** Printer nozzle width, mm. Pieces held on only by walls thinner than this are flagged. */
  nozzle: number;
  /** Cut out large solid areas that are well away from every line, to save plastic. */
  removeExcess: boolean;
}

export interface DesignDoc {
  app: 'sashiko-studio';
  version: 1;
  id: string;
  name: string;
  grid: GridSettings;
  shapes: Shape[];
  tiling: TilingSettings;
  stitch: StitchSettings;
  template: TemplateSettings;
  updatedAt: number;
}
