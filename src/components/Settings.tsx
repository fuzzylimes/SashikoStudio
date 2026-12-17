import { tileSize } from '../model/grid';
import type { DesignDoc, StitchSettings, TemplateSettings, TilingSettings } from '../model/types';
import { Row, Segmented, Slider, Toggle } from './Fields';

const round = (v: number, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d);

export function TilingSettingsPanel({
  doc,
  onChange,
}: {
  doc: DesignDoc;
  onChange: (t: TilingSettings) => void;
}) {
  const t = doc.tiling;
  const set = (patch: Partial<TilingSettings>) => onChange({ ...t, ...patch });
  const { w, h } = tileSize(doc.grid);
  return (
    <div className="settings">
      <Row label="Layout">
        <Segmented
          value={t.layout}
          onChange={(layout) => set({ layout })}
          options={[
            { value: 'grid', label: 'Straight' },
            { value: 'brick', label: 'Brick' },
            { value: 'halfdrop', label: 'Half-drop' },
          ]}
        />
      </Row>
      {t.layout !== 'grid' && (
        <Row label={t.layout === 'brick' ? 'Row shift' : 'Column shift'}>
          <Slider
            value={t.offset}
            min={0}
            max={1}
            step={0.05}
            onChange={(offset) => set({ offset })}
            format={(v) => round(v)}
          />
        </Row>
      )}
      <Row label="Mirror">
        <Segmented
          value={t.mirror}
          onChange={(mirror) => set({ mirror })}
          options={[
            { value: 'none', label: 'None' },
            { value: 'x', label: '↔ Alt. columns' },
            { value: 'y', label: '↕ Alt. rows' },
            { value: 'xy', label: 'Both' },
          ]}
        />
      </Row>
      <Row label="Rotate">
        <Slider value={t.rotation} min={-180} max={180} step={5} unit="°" onChange={(rotation) => set({ rotation })} />
      </Row>
      <Row label="Space between" hint="In grid units">
        <div className="pair">
          <Slider value={t.gapX} min={0} max={4} step={0.25} unit="↔" onChange={(gapX) => set({ gapX })} />
          <Slider value={t.gapY} min={0} max={4} step={0.25} unit="↕" onChange={(gapY) => set({ gapY })} />
        </div>
      </Row>
      <Row label="Template centre">
        <Segmented
          value={t.anchor}
          onChange={(anchor) => set({ anchor })}
          options={[
            { value: 'center', label: 'Middle of a tile' },
            { value: 'corner', label: 'Corner of a tile' },
          ]}
        />
      </Row>
      <Row label="Nudge" hint="Move the pattern, in grid units">
        <div className="pair">
          <Slider value={t.shiftX} min={-w} max={w} step={0.25} unit="↔" onChange={(shiftX) => set({ shiftX })} />
          <Slider value={t.shiftY} min={-h} max={h} step={0.25} unit="↕" onChange={(shiftY) => set({ shiftY })} format={(v) => round(v)} />
        </div>
      </Row>
    </div>
  );
}

const THREADS = ['#f4efe4', '#ffffff', '#c8372d', '#e7c36a', '#1f2f4f', '#2b2b2b'];
const FABRICS = ['#1f2f4f', '#2a3a5e', '#14181f', '#efe8d8', '#7a2a24', '#5d6b4f'];

function ColorPicker({ value, options, onChange }: { value: string; options: string[]; onChange: (c: string) => void }) {
  return (
    <div className="colors">
      {options.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch ${c.toLowerCase() === value.toLowerCase() ? 'on' : ''}`}
          style={{ background: c }}
          onClick={() => onChange(c)}
          aria-label={c}
        />
      ))}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function StitchSettingsPanel({ s, onChange }: { s: StitchSettings; onChange: (s: StitchSettings) => void }) {
  const set = (patch: Partial<StitchSettings>) => onChange({ ...s, ...patch });
  return (
    <div className="settings">
      <Row label="Stitch length">
        <Slider value={s.length} min={1} max={12} step={0.5} unit="mm" onChange={(length) => set({ length })} />
      </Row>
      <Row label="Gap between stitches">
        <Slider value={s.gap} min={0.5} max={6} step={0.25} unit="mm" onChange={(gap) => set({ gap })} />
      </Row>
      <Row label="Thread thickness">
        <Slider value={s.threadWidth} min={0.4} max={2.5} step={0.1} unit="mm" onChange={(threadWidth) => set({ threadWidth })} format={(v) => round(v, 1)} />
      </Row>
      <Row label="Thread colour">
        <ColorPicker value={s.threadColor} options={THREADS} onChange={(threadColor) => set({ threadColor })} />
      </Row>
      <Row label="Fabric colour">
        <ColorPicker value={s.fabricColor} options={FABRICS} onChange={(fabricColor) => set({ fabricColor })} />
      </Row>
      <Row label="Preview area" hint="Width of fabric shown">
        <Slider value={s.previewSize} min={50} max={400} step={10} unit="mm" onChange={(previewSize) => set({ previewSize })} />
      </Row>
      <Row label="Template outline">
        <Toggle value={s.showTemplateOutline} onChange={(showTemplateOutline) => set({ showTemplateOutline })} label="Show on preview" />
      </Row>
    </div>
  );
}

export function TemplateSettingsPanel({
  t,
  onChange,
}: {
  t: TemplateSettings;
  onChange: (t: TemplateSettings) => void;
}) {
  const set = (patch: Partial<TemplateSettings>) => onChange({ ...t, ...patch });
  return (
    <div className="settings">
      <Row label="Slot style">
        <Segmented
          value={t.style}
          onChange={(style) => set({ style })}
          options={[
            { value: 'bridged', label: 'Solid lines + bridges' },
            { value: 'dashed', label: 'Dashed (stitch marks)' },
          ]}
        />
      </Row>
      {t.style === 'bridged' ? (
        <>
          <Row label="Bridge width" hint="Solid gaps that hold the plate together">
            <Slider value={t.bridgeWidth} min={1} max={5} step={0.25} unit="mm" onChange={(bridgeWidth) => set({ bridgeWidth })} />
          </Row>
          <Row label="Longest slot" hint="Adds extra bridges along long lines">
            <Slider value={t.maxSpan} min={5} max={100} step={1} unit="mm" onChange={(maxSpan) => set({ maxSpan })} />
          </Row>
        </>
      ) : (
        <p className="note">Dashed slots use the stitch length and gap from the Stitches tab.</p>
      )}
      <Row label="Slot width" hint="Fits your pencil">
        <Slider value={t.slotWidth} min={0.8} max={3} step={0.1} unit="mm" onChange={(slotWidth) => set({ slotWidth })} format={(v) => round(v, 1)} />
      </Row>
      <Row label="Plate size">
        <Slider value={t.size} min={40} max={250} step={5} unit="mm" onChange={(size) => set({ size })} />
      </Row>
      <Row label="Border">
        <Slider value={t.border} min={2} max={20} step={0.5} unit="mm" onChange={(border) => set({ border })} />
      </Row>
      <Row label="Thickness">
        <Slider value={t.thickness} min={0.6} max={4} step={0.1} unit="mm" onChange={(thickness) => set({ thickness })} format={(v) => round(v, 1)} />
      </Row>
      <Row label="Nozzle width" hint="Your printer's nozzle; thinner walls are flagged">
        <Slider value={t.nozzle} min={0.2} max={1.2} step={0.05} unit="mm" onChange={(nozzle) => set({ nozzle })} format={(v) => round(v)} />
      </Row>
      <Row label="Save plastic" hint="Cut out solid areas 1 cm or more from any line">
        <Toggle value={t.removeExcess} onChange={(removeExcess) => set({ removeExcess })} label="Remove excess plastic" />
      </Row>
    </div>
  );
}
