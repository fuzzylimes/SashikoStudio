import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gridGeometry, snapPoint, tileSize } from '../model/grid';
import { flattenShape, polylineToPath, sweepFromPoint } from '../model/shapes';
import { crossings, eraseInterval, nearestParam, subShape, type Interval } from '../model/trim';
import { newId } from '../model/defaults';
import { apply, tileMatrix } from '../geometry/layout';
import type { DesignDoc, Pt, Shape } from '../model/types';
import { useElementSize } from '../useElementSize';

export type Tool = 'line' | 'arc' | 'curve' | 'erase';

interface Props {
  doc: DesignDoc;
  tool: Tool;
  onAdd: (shape: Shape) => void;
  /** Cut away parts of shapes: for each shape id, the parameter ranges to remove. */
  onTrim: (cuts: Record<string, Interval[]>) => void;
}

/** Drawing in progress. Arcs and curves take two strokes: the chord, then the bend. */
type Cuts = Record<string, Interval[]>;

type Draft =
  | { phase: 'chord'; tool: 'line' | 'arc' | 'curve'; a: Pt; b: Pt }
  | { phase: 'bend'; tool: 'arc'; a: Pt; b: Pt; sweep: number; dragging: boolean }
  | { phase: 'bend'; tool: 'curve'; a: Pt; b: Pt; c: Pt; dragging: boolean };

const same = (p: Pt, q: Pt) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;

export function DesignCanvas({ doc, tool, onAdd, onTrim }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const penSeen = useRef(false);
  const activePointer = useRef<number | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  // In-progress stroke state lives in refs (always current inside rapid pointer events) and is
  // mirrored into React state for drawing.
  const draftRef = useRef<Draft | null>(null);
  const [draftState, setDraftState] = useState<Draft | null>(null);
  const setDraft = useCallback((d: Draft | null) => {
    draftRef.current = d;
    setDraftState(d);
  }, []);
  const erasingRef = useRef<Cuts | null>(null);
  const [erasingState, setErasingState] = useState<Cuts | null>(null);
  const setErasing = useCallback((s: Cuts | null) => {
    erasingRef.current = s;
    setErasingState(s);
  }, []);
  // A half-drawn arc/curve is abandoned when switching tools.
  const draft = draftState && draftState.tool === tool ? draftState : null;
  const erasing = tool === 'erase' ? erasingState : null;

  const { grid } = doc;
  const { w, h } = tileSize(grid);
  const size = useElementSize(svgRef);
  // Show the tile plus a ring of neighbouring repeats, stretched to fill the panel.
  const margin = Math.max(1, Math.max(w, h) * 0.3);
  let vw = w + 2 * margin;
  let vh = h + 2 * margin;
  if (size.w > 0 && size.h > 0) {
    const aspect = size.w / size.h;
    if (vw / vh < aspect) vw = vh * aspect;
    else vh = vw / aspect;
  }
  const view = { x: w / 2 - vw / 2, y: h / 2 - vh / 2, w: vw, h: vh };
  const pxPerUnit = size.w > 0 ? size.w / vw : 40;

  const flat = useMemo(() => doc.shapes.map((s) => ({ s, pts: flattenShape(s) })), [doc.shapes]);
  // Every shape in the tile plus its 8 neighbouring repeats (what the eraser can see crossings with).
  const copies = useMemo(() => {
    const out: { id: string; home: boolean; pts: Pt[] }[] = [];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const m = tileMatrix(grid, doc.tiling, i, j);
        for (const { s, pts } of flat) {
          out.push({ id: s.id, home: i === 0 && j === 0, pts: i === 0 && j === 0 ? pts : pts.map((p) => apply(m, p)) });
        }
      }
    }
    return out;
  }, [flat, grid, doc.tiling]);

  const gridGeo = useMemo(
    () => gridGeometry(grid, view),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid, view.x, view.y, view.w, view.h],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft(null);
        setErasing(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setDraft, setErasing]);

  const toUnits = useCallback((e: React.PointerEvent): Pt => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  const pxToUnits = (px: number) => px / pxPerUnit;

  // Snap dots are drawn as small filled circles sized in grid units. Zero-length stroked
  // subpaths with round caps and non-scaling-stroke are drawn far too large by iPad Safari,
  // which covered the whole canvas whenever ½, ⅓ or ¼ snapping was on.
  const dotsPath = useMemo(() => {
    const r = 1.5 / pxPerUnit;
    return gridGeo.dots
      .map((p) => `M${p.x - r} ${p.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`)
      .join('');
  }, [gridGeo, pxPerUnit]);

  /**
   * Erasing removes only the stretch of the line under the pencil, between the nearest crossings
   * with other lines (including the faded repeats) on either side.
   */
  const eraseAt = (p: Pt, tolPx: number) => {
    const tol = pxToUnits(tolPx);
    let hit: { s: Shape; pts: Pt[]; t: number; dist: number } | null = null;
    for (const { s, pts } of flat) {
      const n = nearestParam(s, pts, p);
      if (n.dist <= tol && (!hit || n.dist < hit.dist)) hit = { s, pts, ...n };
    }
    if (!hit) return;
    const others = copies.filter((c) => !(c.id === hit.s.id && c.home)).map((c) => c.pts);
    const range = eraseInterval(hit.t, crossings(hit.s, hit.pts, others));
    const prev = erasingRef.current ?? {};
    const list = prev[hit.s.id] ?? [];
    if (list.some(([a, b]) => Math.abs(a - range[0]) < 1e-9 && Math.abs(b - range[1]) < 1e-9)) {
      if (!erasingRef.current) setErasing(prev);
      return;
    }
    setErasing({ ...prev, [hit.s.id]: [...list, range] });
  };

  const accept = (e: React.PointerEvent) => {
    if (e.pointerType === 'pen') penSeen.current = true;
    // Palm rejection: once an Apple Pencil has been used, ignore fingers on the canvas.
    if (e.pointerType === 'touch' && penSeen.current) return false;
    if (e.pointerType === 'mouse' && e.button !== 0) return false;
    return e.isPrimary;
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!accept(e) || activePointer.current !== null) return;
    e.preventDefault();
    activePointer.current = e.pointerId;
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* not capturable (e.g. synthetic events); drawing still works while over the canvas */
    }
    const raw = toUnits(e);
    const p = snapPoint(raw, grid);

    if (tool === 'erase') {
      setErasing({});
      eraseAt(raw, 14);
      return;
    }
    const cur = draftRef.current;
    const draft = cur && cur.tool === tool ? cur : null;
    if (draft?.phase === 'bend') {
      if (draft.tool === 'arc') setDraft({ ...draft, sweep: sweepFromPoint(draft.a, draft.b, raw), dragging: true });
      else setDraft({ ...draft, c: p, dragging: true });
      return;
    }
    setDraft({ phase: 'chord', tool, a: p, b: p });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch' && penSeen.current) return;
    const raw = toUnits(e);
    const p = snapPoint(raw, grid);
    if (e.pointerType !== 'touch') setHover(p);
    if (activePointer.current !== e.pointerId) return;

    if (tool === 'erase') {
      eraseAt(raw, 14);
      return;
    }
    const draft = draftRef.current;
    if (!draft || draft.tool !== tool) return;
    if (draft.phase === 'chord') {
      if (!same(draft.b, p)) setDraft({ ...draft, b: p });
    } else if (draft.tool === 'arc') {
      const sweep = sweepFromPoint(draft.a, draft.b, raw);
      if (sweep !== draft.sweep) setDraft({ ...draft, sweep });
    } else if (!same(draft.c, p)) {
      setDraft({ ...draft, c: p });
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }

    if (tool === 'erase') {
      const erasing = erasingRef.current;
      if (erasing && Object.keys(erasing).length) onTrim(erasing);
      setErasing(null);
      return;
    }
    const draft = draftRef.current;
    if (!draft || draft.tool !== tool) return;
    if (draft.phase === 'chord') {
      if (same(draft.a, draft.b)) {
        setDraft(null);
        return;
      }
      if (draft.tool === 'line') {
        onAdd({ id: newId(), kind: 'line', a: draft.a, b: draft.b });
        setDraft(null);
      } else if (draft.tool === 'arc') {
        setDraft({ phase: 'bend', tool: 'arc', a: draft.a, b: draft.b, sweep: 90, dragging: false });
      } else {
        const mid = snapPoint({ x: (draft.a.x + draft.b.x) / 2, y: (draft.a.y + draft.b.y) / 2 }, grid);
        setDraft({ phase: 'bend', tool: 'curve', a: draft.a, b: draft.b, c: mid, dragging: false });
      }
      return;
    }
    // Finishing the bend stroke commits the shape.
    if (draft.tool === 'arc') onAdd({ id: newId(), kind: 'arc', a: draft.a, b: draft.b, sweep: draft.sweep });
    else onAdd({ id: newId(), kind: 'curve', a: draft.a, b: draft.b, c: draft.c });
    setDraft(null);
  };

  const onPointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    setErasing(null);
    if (draftRef.current?.phase === 'chord') setDraft(null);
  };

  // Shape preview for the draft.
  let draftShape: Shape | null = null;
  if (draft) {
    if (draft.phase === 'chord') draftShape = { id: 'draft', kind: 'line', a: draft.a, b: draft.b };
    else if (draft.tool === 'arc') draftShape = { id: 'draft', kind: 'arc', a: draft.a, b: draft.b, sweep: draft.sweep };
    else draftShape = { id: 'draft', kind: 'curve', a: draft.a, b: draft.b, c: draft.c };
  }

  const ghosts = useMemo(() => {
    const out: { key: string; m: string }[] = [];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        if (i === 0 && j === 0) continue;
        const m = tileMatrix(grid, doc.tiling, i, j);
        out.push({ key: `${i},${j}`, m: `matrix(${m.join(' ')})` });
      }
    }
    return out;
  }, [grid, doc.tiling]);

  const shapesPath = useMemo(() => flat.map(({ pts }) => polylineToPath(pts)).join(''), [flat]);

  const segPath = (segs: { x1: number; y1: number; x2: number; y2: number }[]) =>
    segs.map((s) => `M${s.x1} ${s.y1}L${s.x2} ${s.y2}`).join('');

  const hint =
    draft?.phase === 'bend'
      ? draft.tool === 'arc'
        ? `Now drag to bend the arc (${Math.abs(draft.sweep)}°), lift to finish`
        : 'Now drag to pull the curve into shape, lift to finish'
      : tool === 'line'
        ? 'Drag between grid points to draw a line'
        : tool === 'arc'
          ? 'Drag from where the arc starts to where it ends'
          : tool === 'curve'
            ? 'Drag from where the curve starts to where it ends'
            : 'Tap a line to erase it up to the nearest crossings (scribble to erase several)';

  return (
    <div className="design-canvas">
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        className={`tool-${tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <rect x={view.x} y={view.y} width={view.w} height={view.h} className="dc-bg" />
        <rect x={0} y={0} width={w} height={h} className="dc-tile-bg" />
        <path d={segPath(gridGeo.guides)} className="dc-guide" vectorEffect="non-scaling-stroke" />
        <path d={segPath(gridGeo.major)} className="dc-grid" vectorEffect="non-scaling-stroke" />
        <path d={dotsPath} className="dc-dots" />
        {ghosts.map((g) => (
          <path key={g.key} d={shapesPath} transform={g.m} className="dc-ghost" vectorEffect="non-scaling-stroke" />
        ))}
        <rect x={0} y={0} width={w} height={h} className="dc-tile" vectorEffect="non-scaling-stroke" />
        {flat.map(({ s, pts }) => (
          <path
            key={s.id}
            d={polylineToPath(pts)}
            className="dc-shape"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {erasing &&
          flat
            .filter(({ s }) => erasing[s.id])
            .flatMap(({ s }) =>
              erasing[s.id].map(([a, b], i) => (
                <path
                  key={`${s.id}-${i}`}
                  d={polylineToPath(flattenShape(subShape(s, a, b)))}
                  className="dc-erasing"
                  vectorEffect="non-scaling-stroke"
                />
              )),
            )}
        {draftShape && (
          <>
            {draft?.phase === 'bend' && (
              <path
                d={`M${draft.a.x} ${draft.a.y}L${draft.b.x} ${draft.b.y}`}
                className="dc-chord"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {draft?.phase === 'bend' && draft.tool === 'curve' && (
              <>
                <path
                  d={`M${draft.a.x} ${draft.a.y}L${draft.c.x} ${draft.c.y}L${draft.b.x} ${draft.b.y}`}
                  className="dc-chord"
                  vectorEffect="non-scaling-stroke"
                />
                <circle cx={draft.c.x} cy={draft.c.y} r={pxToUnits(6)} className="dc-handle" />
              </>
            )}
            <path d={polylineToPath(flattenShape(draftShape))} className="dc-draft" vectorEffect="non-scaling-stroke" />
            <circle cx={draftShape.a.x} cy={draftShape.a.y} r={pxToUnits(4)} className="dc-end" />
            <circle cx={draftShape.b.x} cy={draftShape.b.y} r={pxToUnits(4)} className="dc-end" />
          </>
        )}
        {hover && tool !== 'erase' && (
          <circle cx={hover.x} cy={hover.y} r={pxToUnits(5)} className="dc-hover" />
        )}
      </svg>
      <div className="dc-hint">
        {hint}
        {draft?.phase === 'bend' && (
          <button className="link" onClick={() => setDraft(null)}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
