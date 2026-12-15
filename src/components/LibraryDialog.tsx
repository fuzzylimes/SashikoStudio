import { useMemo, useRef, useState } from 'react';
import { buildWorldPaths } from '../geometry/layout';
import { tileSize } from '../model/grid';
import { PRESETS } from '../model/presets';
import { polylineToPath } from '../model/shapes';
import { deleteFromLibrary, listLibrary, readDesignFile } from '../model/storage';
import type { DesignDoc } from '../model/types';

interface Props {
  currentId: string;
  onOpen: (doc: DesignDoc) => void;
  onClose: () => void;
}

/** Small tiled picture of a design. */
export function Thumb({ doc, size = 84 }: { doc: DesignDoc; size?: number }) {
  const d = useMemo(() => {
    const { w, h } = tileSize(doc.grid);
    const half = Math.max(w, h) * doc.tiling.unitMM * 1.25;
    return { half, path: buildWorldPaths(doc, { x0: -half, y0: -half, x1: half, y1: half }).map(polylineToPath).join('') };
  }, [doc]);
  return (
    <svg className="thumb" width={size} height={size} viewBox={`${-d.half} ${-d.half} ${d.half * 2} ${d.half * 2}`}>
      <rect x={-d.half} y={-d.half} width={d.half * 2} height={d.half * 2} fill={doc.stitch.fabricColor} />
      <path d={d.path} stroke={doc.stitch.threadColor} strokeWidth={d.half / 40} fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function LibraryDialog({ currentId, onOpen, onClose }: Props) {
  const [docs, setDocs] = useState(() => listLibrary());
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const presets = useMemo(() => PRESETS.map((p) => ({ p, doc: p.make() })), []);

  const importFile = async (file: File) => {
    try {
      const doc = await readDesignFile(file);
      // Treat an imported file as a new copy if a design with that id already exists here.
      if (docs.some((d) => d.id === doc.id)) {
        doc.id = `${doc.id}-${Date.now().toString(36)}`;
      }
      onOpen(doc);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="My designs">
        <header>
          <h2>My designs</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="modal-body">
          <section>
            <h3>Start something new</h3>
            <div className="cards">
              {presets.map(({ p, doc }) => (
                <button key={p.key} className="card" onClick={() => onOpen(p.make())}>
                  <Thumb doc={doc} />
                  <strong>{p.name}</strong>
                  <small>{p.description}</small>
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="section-head">
              <h3>Saved in this browser</h3>
              <button onClick={() => fileRef.current?.click()}>Open a design file…</button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.sashiko.json,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                  e.target.value = '';
                }}
              />
            </div>
            {error && <p className="warn">{error}</p>}
            {docs.length === 0 ? (
              <p className="note">Designs you make are saved here automatically.</p>
            ) : (
              <div className="saved-list">
                {docs.map((doc) => (
                  <div key={doc.id} className={`saved ${doc.id === currentId ? 'current' : ''}`}>
                    <button className="saved-open" onClick={() => onOpen(doc)}>
                      <Thumb doc={doc} size={64} />
                      <span>
                        <strong>{doc.name}</strong>
                        <small>
                          {doc.id === currentId ? 'Open now · ' : ''}
                          {new Date(doc.updatedAt).toLocaleString()}
                        </small>
                      </span>
                    </button>
                    <button
                      className="ghost danger"
                      onClick={() => {
                        if (confirm(`Delete “${doc.name}”? This can't be undone.`)) {
                          deleteFromLibrary(doc.id);
                          setDocs(listLibrary());
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
