import { removeIntervals, type Interval } from './model/trim';
import type { DesignDoc, GridSettings, Shape } from './model/types';

interface Snapshot {
  grid: GridSettings;
  shapes: Shape[];
}

export interface EditorState {
  doc: DesignDoc;
  past: Snapshot[];
  future: Snapshot[];
  /** Changed since it was opened (untouched presets aren't saved to the library). */
  dirty: boolean;
}

export type Action =
  /** Drawing / grid changes: undoable. */
  | { type: 'edit'; grid?: GridSettings; shapes?: Shape[] }
  | { type: 'addShape'; shape: Shape }
  /** Remove parts of shapes: for each shape id, the parameter ranges to cut away. */
  | { type: 'trimShapes'; cuts: Record<string, Interval[]> }
  /** Settings that are not part of undo history. */
  | { type: 'settings'; patch: Partial<Pick<DesignDoc, 'tiling' | 'stitch' | 'template' | 'name'>> }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'load'; doc: DesignDoc };

const MAX_HISTORY = 200;

const snap = (d: DesignDoc): Snapshot => ({ grid: d.grid, shapes: d.shapes });

export function reducer(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case 'addShape':
      return reducer(state, { type: 'edit', shapes: [...state.doc.shapes, action.shape] });
    case 'trimShapes': {
      const shapes = state.doc.shapes.flatMap((s) =>
        action.cuts[s.id] ? removeIntervals(s, action.cuts[s.id]) : [s],
      );
      return reducer(state, { type: 'edit', shapes });
    }
    case 'edit': {
      const doc = {
        ...state.doc,
        grid: action.grid ?? state.doc.grid,
        shapes: action.shapes ?? state.doc.shapes,
        updatedAt: Date.now(),
      };
      return { doc, past: [...state.past, snap(state.doc)].slice(-MAX_HISTORY), future: [], dirty: true };
    }
    case 'settings':
      return { ...state, doc: { ...state.doc, ...action.patch, updatedAt: Date.now() }, dirty: true };
    case 'undo': {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return {
        doc: { ...state.doc, ...prev, updatedAt: Date.now() },
        past: state.past.slice(0, -1),
        future: [snap(state.doc), ...state.future],
        dirty: true,
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        doc: { ...state.doc, ...next, updatedAt: Date.now() },
        past: [...state.past, snap(state.doc)],
        future: state.future.slice(1),
        dirty: true,
      };
    }
    case 'load':
      return { doc: action.doc, past: [], future: [], dirty: false };
  }
}
