import { useMemo, useRef } from 'react';
import { useElementSize } from '../useElementSize';
import { buildWorldPaths } from '../geometry/layout';
import { analyzePaths, computeStitches } from '../geometry/stitches';
import { r4 } from '../model/shapes';
import type { DesignDoc } from '../model/types';

interface Props {
  doc: DesignDoc;
}

/** The design tiled across fabric and drawn as running stitches. */
export function SewnPreview({ doc }: Props) {
  const { stitch, template } = doc;
  const svgRef = useRef<SVGSVGElement>(null);
  const size = useElementSize(svgRef);
  // previewSize is the fabric width along the panel's shorter side; fill the rest of the panel.
  const S = stitch.previewSize;
  const aspect = size.w > 0 && size.h > 0 ? size.w / size.h : 1;
  const halfW = (aspect >= 1 ? S * aspect : S) / 2;
  const halfH = (aspect >= 1 ? S : S / aspect) / 2;
  // Round up so small resizes don't recompute the stitches.
  const reachX = Math.ceil(halfW / 20) * 20;
  const reachY = Math.ceil(halfH / 20) * 20;

  const d = useMemo(() => {
    // Compute a little past the visible edge so stitches don't stop artificially at the border.
    const pad = 10;
    const paths = buildWorldPaths(doc, { x0: -reachX - pad, y0: -reachY - pad, x1: reachX + pad, y1: reachY + pad });
    const stitches = computeStitches(analyzePaths(paths), {
      length: stitch.length,
      gap: stitch.gap,
      trim: stitch.threadWidth / 2,
    });
    let out = '';
    for (const s of stitches) {
      out += `M${r4(s[0].x)} ${r4(s[0].y)}`;
      for (let i = 1; i < s.length; i++) out += `L${r4(s[i].x)} ${r4(s[i].y)}`;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.shapes, doc.grid, doc.tiling, stitch.length, stitch.gap, stitch.threadWidth, reachX, reachY]);

  const tw = stitch.threadWidth;
  const ts = template.size / 2;
  const ti = ts - template.border;

  return (
    <svg
      ref={svgRef}
      className="sewn"
      viewBox={`${-halfW} ${-halfH} ${halfW * 2} ${halfH * 2}`}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <pattern id="weave" width="1.4" height="1.4" patternUnits="userSpaceOnUse">
          <path d="M0 0.35H1.4M0 1.05H1.4" stroke="#fff" strokeOpacity="0.05" strokeWidth="0.5" />
          <path d="M0.35 0V1.4M1.05 0V1.4" stroke="#000" strokeOpacity="0.07" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect x={-halfW} y={-halfH} width={halfW * 2} height={halfH * 2} fill={stitch.fabricColor} />
      <rect x={-halfW} y={-halfH} width={halfW * 2} height={halfH * 2} fill="url(#weave)" />
      <path
        d={d}
        transform={`translate(${tw * 0.12} ${tw * 0.18})`}
        stroke="#000"
        strokeOpacity="0.35"
        strokeWidth={tw}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d={d}
        stroke={stitch.threadColor}
        strokeWidth={tw}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {stitch.showTemplateOutline && (
        <g className="template-outline">
          <rect x={-ts} y={-ts} width={ts * 2} height={ts * 2} />
          <rect x={-ti} y={-ti} width={ti * 2} height={ti * 2} strokeDasharray="2 2" />
        </g>
      )}
    </svg>
  );
}
