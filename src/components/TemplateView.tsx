import { useEffect, useRef, useState } from 'react';
import { buildTemplate, type BuiltTemplate } from '../geometry/templateClient';
import type { DesignDoc } from '../model/types';

interface Props {
  doc: DesignDoc;
  onExport: () => void;
  exporting: boolean;
}

interface Job {
  doc: DesignDoc;
  deps: unknown[];
}

/** Only these parts of the design affect the template. */
const templateDeps = (doc: DesignDoc): unknown[] => [
  doc.shapes,
  doc.grid,
  doc.tiling,
  doc.template,
  doc.stitch.length,
  doc.stitch.gap,
];

/** Top-down view of the exact plate that will be exported. */
export function TemplateView({ doc, onExport, exporting }: Props) {
  const [shown, setShown] = useState<{ built: BuiltTemplate; deps: unknown[] } | null>(null);
  const [error, setError] = useState<{ message: string; deps: unknown[] } | null>(null);
  const deps = templateDeps(doc);
  const matches = (d: unknown[] | undefined) => !!d && d.every((v, i) => v === deps[i]);
  const busy = !matches(shown?.deps) && !matches(error?.deps);

  // Latest-wins: while one build runs, only the newest request waits behind it. This keeps the
  // view updating steadily while a slider is dragged instead of waiting for the drag to stop.
  const running = useRef(false);
  const queued = useRef<Job | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    queued.current = { doc, deps: templateDeps(doc) };
    const pump = () => {
      if (running.current || !queued.current) return;
      const job = queued.current;
      queued.current = null;
      running.current = true;
      buildTemplate(job.doc, false)
        .then((built) => {
          if (!alive.current) return;
          setShown({ built, deps: job.deps });
          setError(null);
        })
        .catch((e: Error) => {
          console.error(e);
          if (alive.current) setError({ message: e.message, deps: job.deps });
        })
        .finally(() => {
          running.current = false;
          pump();
        });
    };
    pump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const t = doc.template;
  const half = t.size / 2 + 6;
  const info = shown?.built;
  const shadowOffset = 1;

  return (
    <div className="template-view">
      <svg
        viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
        preserveAspectRatio="xMidYMid meet"
        className={busy ? 'updating' : ''}
      >
        {info && (
          <>
            {/* Simple shadow (an SVG filter here can stop Safari repainting the plate). */}
            <rect
              x={-t.size / 2 + shadowOffset}
              y={-t.size / 2 + shadowOffset * 1.5}
              width={t.size}
              height={t.size}
              className="tv-shadow"
            />
            <path d={info.platePath} fillRule="evenodd" className="tv-plate" />
            <path d={info.islandPath} fillRule="evenodd" className="tv-island" />
            <path d={info.thinPath} fillRule="evenodd" className="tv-island" />
          </>
        )}
      </svg>
      {busy && <div className="tv-busy">Updating template…</div>}
      <div className="tv-status">
        <button className="primary export-btn" onClick={onExport} disabled={exporting}>
          {exporting ? 'Exporting…' : 'Export STL'}
        </button>
        {error && matches(error.deps) ? (
          <span className="warn">Could not build the template: {error.message}</span>
        ) : !info ? (
          <span>Building template…</span>
        ) : (
          <>
            <span>
              {t.size} × {t.size} × {t.thickness} mm · {info.slotCount} slots ({t.slotWidth} mm wide)
              {info.cutoutCount > 0 &&
                ` · ${info.cutoutCount} cut-out${info.cutoutCount > 1 ? 's' : ''} save ${Math.round(
                  (100 * info.cutoutArea) / (t.size * t.size),
                )}% plastic`}
            </span>
            {info.islandCount > 0 && (
              <span className="warn">
                ⚠ {info.islandCount} piece{info.islandCount > 1 ? 's' : ''} (red) would fall out. Try the
                bridged style, wider bridges or a shorter max slot length.
              </span>
            )}
            {info.thinCount > 0 && (
              <span className="warn">
                ⚠ {info.thinCount} piece{info.thinCount > 1 ? 's' : ''} (red) {info.thinCount > 1 ? 'are' : 'is'} held
                on only by walls thinner than your {t.nozzle} mm nozzle, so the slicer will drop those walls and{' '}
                {info.thinCount > 1 ? 'they' : 'it'} will fall out.{' '}
                {t.style === 'bridged'
                  ? 'Try a wider bridge width or narrower slots.'
                  : 'Try a longer gap between stitches or narrower slots.'}
              </span>
            )}
            {info.slotCount === 0 && <span>Draw some lines to see them cut into the template.</span>}
          </>
        )}
      </div>
    </div>
  );
}
