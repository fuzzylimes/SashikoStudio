import { useCallback, useDeferredValue, useEffect, useReducer, useState } from 'react';
import { DesignCanvas, type Tool } from './components/DesignCanvas';
import { Row, Segmented, Slider, Stepper, Toggle } from './components/Fields';
import { LibraryDialog } from './components/LibraryDialog';
import { SewnPreview } from './components/SewnPreview';
import { StitchSettingsPanel, TemplateSettingsPanel, TilingSettingsPanel } from './components/Settings';
import { TemplateView } from './components/TemplateView';
import { toBinarySTL } from './geometry/stl';
import { buildTemplate } from './geometry/templateClient';
import { newDoc, newId } from './model/defaults';
import { tileSize } from './model/grid';
import type { Interval } from './model/trim';
import {
  downloadBlob,
  exportDesignFile,
  getFromLibrary,
  loadCurrentId,
  safeFilename,
  saveCurrentId,
  saveToLibrary,
} from './model/storage';
import type { DesignDoc, GridSettings, Shape } from './model/types';
import { reducer } from './state';
import './index.css';

function initialDoc(): DesignDoc {
  const id = loadCurrentId();
  return (id && getFromLibrary(id)) || newDoc();
}

const TOOLS: { tool: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  {
    tool: 'line',
    label: 'Line',
    key: '1',
    icon: <path d="M5 19L19 5" />,
  },
  {
    tool: 'arc',
    label: 'Arc',
    key: '2',
    icon: <path d="M4 18A8 8 0 0 1 20 18" />,
  },
  {
    tool: 'curve',
    label: 'Curve',
    key: '3',
    icon: <path d="M4 18C8 2 16 22 20 6" />,
  },
  {
    tool: 'erase',
    label: 'Erase',
    key: '4',
    icon: <path d="M8 20h12M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18H7z" />,
  },
];

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ doc: initialDoc(), past: [], future: [], dirty: false }));
  const { doc } = state;
  const [tool, setTool] = useState<Tool>('line');
  const [outputTab, setOutputTab] = useState<'sewn' | 'template'>('sewn');
  const [settingsTab, setSettingsTab] = useState<'tiling' | 'stitch' | 'template'>('tiling');
  const [showLibrary, setShowLibrary] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saveError, setSaveError] = useState(false);

  // Heavy previews lag behind the drawing slightly so the pencil stays responsive.
  const previewDoc = useDeferredValue(doc);

  // Autosave every change to browser storage.
  useEffect(() => {
    const t = setTimeout(() => {
      const known = getFromLibrary(doc.id) !== null;
      if (known || (state.dirty && doc.shapes.length > 0)) {
        setSaveError(!saveToLibrary(doc));
        saveCurrentId(doc.id);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [doc, state.dirty]);

  const addShape = useCallback((shape: Shape) => dispatch({ type: 'addShape', shape }), []);
  const trimShapes = useCallback((cuts: Record<string, Interval[]>) => dispatch({ type: 'trimShapes', cuts }), []);
  const setGrid = (grid: GridSettings) => dispatch({ type: 'edit', grid });

  const changeGridType = (type: GridSettings['type']) => {
    if (type === doc.grid.type) return;
    if (
      doc.shapes.length &&
      !confirm('Your lines stay where they are, but may no longer sit on the new grid. Switch grid? (You can undo.)')
    ) {
      return;
    }
    const rows = type === 'triangle' ? Math.max(2, doc.grid.rows + (doc.grid.rows % 2)) : doc.grid.rows;
    setGrid({ ...doc.grid, type, rows });
  };

  const openDoc = (d: DesignDoc) => {
    dispatch({ type: 'load', doc: d });
    setShowLibrary(false);
  };

  const exportSTL = async () => {
    setExporting(true);
    try {
      const result = await buildTemplate(doc, true);
      if (result.slotCount === 0 && !confirm('The template has no lines cut into it yet. Export anyway?')) return;
      if (
        result.islandCount > 0 &&
        !confirm(
          `${result.islandCount} piece(s) of this template would fall out when printed (shown in red on the Template tab). Export anyway?`,
        )
      ) {
        return;
      }
      if (
        result.thinCount > 0 &&
        !confirm(
          `${result.thinCount} piece(s) of this template are held on only by walls thinner than your ${doc.template.nozzle} mm nozzle, so they will likely fall out when printed (shown in red on the Template tab). Export anyway?`,
        )
      ) {
        return;
      }
      const stl = toBinarySTL(result.vertices, result.indices, `Sashiko template: ${doc.name}`);
      downloadBlob(stl, `${safeFilename(doc.name)}-template.stl`, 'model/stl');
    } catch (e) {
      alert(`Sorry, the STL could not be created: ${e instanceof Error ? e.message : e}`);
    } finally {
      setExporting(false);
    }
  };

  // Keyboard shortcuts (for when a keyboard is attached).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (!mod) {
        const t = TOOLS.find((x) => x.key === e.key);
        if (t) setTool(t.tool);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const g = doc.grid;
  const tile = tileSize(g);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
            <rect x="1" y="1" width="22" height="22" rx="4" fill="#1f2f4f" />
            <path d="M5 12h3M10 12h4M16 12h3M12 5v3M12 10v4M12 16v3" stroke="#f4efe4" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>Sashiko Studio</span>
          <span className="version" title="Beta – please report anything odd">beta v{__APP_VERSION__}</span>
        </div>
        <input
          className="doc-name"
          value={doc.name}
          onChange={(e) => dispatch({ type: 'settings', patch: { name: e.target.value } })}
          aria-label="Design name"
        />
        <div className="topbar-actions">
          {saveError && <span className="warn small">Browser storage is full – export a file to keep this.</span>}
          <button onClick={() => setShowLibrary(true)}>My designs</button>
          <button
            onClick={() => {
              const copy = { ...doc, id: newId(), name: `${doc.name} (copy)`, updatedAt: Date.now() };
              saveToLibrary(copy);
              openDoc(copy);
            }}
            title="Make a copy to try variations"
          >
            Duplicate
          </button>
          <button onClick={() => exportDesignFile(doc)} title="Download a design file you can open later">
            Save file
          </button>
          <button className="primary" onClick={exportSTL} disabled={exporting}>
            {exporting ? 'Exporting…' : 'Export STL'}
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="panel design-panel">
          <div className="toolbar">
            <div className="tools">
              {TOOLS.map((t) => (
                <button
                  key={t.tool}
                  className={`tool ${tool === t.tool ? 'on' : ''}`}
                  onClick={() => setTool(t.tool)}
                  title={`${t.label} (${t.key})`}
                >
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                    {t.icon}
                  </svg>
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
            <div className="tools">
              <button className="tool" onClick={() => dispatch({ type: 'undo' })} disabled={!state.past.length} title="Undo">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                  <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
                </svg>
                <span>Undo</span>
              </button>
              <button className="tool" onClick={() => dispatch({ type: 'redo' })} disabled={!state.future.length} title="Redo">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                  <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
                </svg>
                <span>Redo</span>
              </button>
              <button
                className="tool"
                onClick={() => doc.shapes.length && dispatch({ type: 'edit', shapes: [] })}
                disabled={!doc.shapes.length}
                title="Clear all lines"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                </svg>
                <span>Clear</span>
              </button>
            </div>
          </div>

          <DesignCanvas doc={doc} tool={tool} onAdd={addShape} onTrim={trimShapes} />

          <div className="grid-bar">
            <Row label="Grid">
              <Segmented
                value={g.type}
                onChange={changeGridType}
                options={[
                  { value: 'square', label: 'Square' },
                  { value: 'triangle', label: 'Triangle / isometric' },
                ]}
              />
            </Row>
            <Row label="Tile size">
              <div className="pair">
                <Stepper value={g.cols} min={1} max={24} onChange={(cols) => setGrid({ ...g, cols })} />
                <span className="times">×</span>
                <Stepper
                  value={g.rows}
                  min={g.type === 'triangle' ? 2 : 1}
                  max={24}
                  step={g.type === 'triangle' ? 2 : 1}
                  onChange={(rows) => setGrid({ ...g, rows })}
                />
              </div>
            </Row>
            <Row label="Snap to">
              <Segmented
                value={g.subdiv}
                onChange={(subdiv) => setGrid({ ...g, subdiv })}
                options={[
                  { value: 1, label: 'Points' },
                  { value: 2, label: '½' },
                  { value: 3, label: '⅓' },
                  { value: 4, label: '¼' },
                ]}
              />
            </Row>
            <Row label={g.type === 'square' ? 'Square size' : 'Triangle size'}>
              <Slider
                value={doc.tiling.unitMM}
                min={4}
                max={40}
                step={0.5}
                unit="mm"
                onChange={(unitMM) => dispatch({ type: 'settings', patch: { tiling: { ...doc.tiling, unitMM } } })}
              />
              <span className="row-hint">
                Tile {Math.round(tile.w * doc.tiling.unitMM)} × {Math.round(tile.h * doc.tiling.unitMM)} mm
              </span>
            </Row>
            {g.type === 'square' && (
              <Row label="Guides">
                <Toggle value={g.diagonals} onChange={(diagonals) => setGrid({ ...g, diagonals })} label="Diagonals" />
              </Row>
            )}
          </div>
        </section>

        <section className="panel output-panel">
          <div className="tabs">
            <Segmented
              value={outputTab}
              onChange={setOutputTab}
              options={[
                { value: 'sewn', label: 'Sewn preview' },
                { value: 'template', label: 'Template' },
              ]}
            />
          </div>
          <div className="output-view">
            {outputTab === 'sewn' ? (
              <SewnPreview doc={previewDoc} />
            ) : (
              <TemplateView doc={previewDoc} onExport={exportSTL} exporting={exporting} />
            )}
          </div>
          <div className="settings-area">
            <div className="tabs small">
              <Segmented
                value={settingsTab}
                onChange={(tab) => {
                  setSettingsTab(tab);
                  // Show the view that the settings affect.
                  if (tab === 'template') setOutputTab('template');
                  else if (tab === 'stitch') setOutputTab('sewn');
                }}
                options={[
                  { value: 'tiling', label: 'Tiling' },
                  { value: 'stitch', label: 'Stitches' },
                  { value: 'template', label: 'Template' },
                ]}
              />
            </div>
            {settingsTab === 'tiling' && (
              <TilingSettingsPanel doc={doc} onChange={(tiling) => dispatch({ type: 'settings', patch: { tiling } })} />
            )}
            {settingsTab === 'stitch' && (
              <StitchSettingsPanel s={doc.stitch} onChange={(stitch) => dispatch({ type: 'settings', patch: { stitch } })} />
            )}
            {settingsTab === 'template' && (
              <TemplateSettingsPanel
                t={doc.template}
                onChange={(template) => dispatch({ type: 'settings', patch: { template } })}
              />
            )}
          </div>
        </section>
      </main>

      {showLibrary && <LibraryDialog currentId={doc.id} onOpen={openDoc} onClose={() => setShowLibrary(false)} />}
    </div>
  );
}
