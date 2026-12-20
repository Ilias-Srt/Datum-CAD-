import React from 'react';
import type {
  BalloonCallout,
  BomTablePlacement,
  CenterAnnotation,
  DrawingDimension,
  DrawingSheet,
  DrawingView,
  LeaderNote,
  ProjectionStandard,
} from '../../types/drawing';

export function modelToSheet(view: DrawingView, u: number, v: number): [number, number] {
  return [view.x + u * view.scale, view.y - v * view.scale];
}

export function sheetToModel(view: DrawingView, sx: number, sy: number): [number, number] {
  return [(sx - view.x) / view.scale, (view.y - sy) / view.scale];
}

/** ISO First-Angle vs ANSI Third-Angle standard projection symbol SVG */
export const ProjectionSymbolSvg: React.FC<{
  standard: ProjectionStandard;
  x: number;
  y: number;
}> = ({ standard, x, y }) => {
  const isFirst = standard === 'first_angle';
  // First-angle: trapezoid on left, concentric circles on right. Third-angle: swapped.
  const trapX = isFirst ? 0 : 11;
  const circX = isFirst ? 17.5 : 5;
  return (
    <g transform={`translate(${x}, ${y})`} stroke="#0f172a" fill="none" strokeWidth={0.35}>
      {/* Centerlines */}
      <line x1={-1.5} y1={5} x2={23.5} y2={5} strokeDasharray="3,0.9,0.7,0.9" strokeWidth={0.2} stroke="#475569" />
      <line x1={circX} y1={0} x2={circX} y2={10} strokeDasharray="3,0.9,0.7,0.9" strokeWidth={0.2} stroke="#475569" />
      {/* Truncated cone */}
      <polygon
        points={
          isFirst
            ? `${trapX},2.2 ${trapX + 10},0.8 ${trapX + 10},9.2 ${trapX},7.8`
            : `${trapX},0.8 ${trapX + 10},2.2 ${trapX + 10},7.8 ${trapX},9.2`
        }
      />
      {/* Concentric circles */}
      <circle cx={circX} cy={5} r={4.2} />
      <circle cx={circX} cy={5} r={2.3} />
    </g>
  );
};

/** Engineering Sheet Border, Zone Grid (A-D, 1-8), and Folding Marks */
export const SheetBorderAndTitleBlock: React.FC<{
  sheet: DrawingSheet;
  sheetIndex: number;
  totalSheets: number;
  onEditTitleBlock: () => void;
}> = ({ sheet, sheetIndex, totalSheets, onEditTitleBlock }) => {
  const W = sheet.width_mm;
  const H = sheet.height_mm;
  const margin = 10;
  const outer = 5;
  const cols = W > 350 ? 8 : 6;
  const rows = H > 250 ? 6 : 4;
  const innerW = W - margin * 2;
  const innerH = H - margin * 2;
  const colW = innerW / cols;
  const rowH = innerH / rows;
  const rowLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  const tbW = 165;
  const tbH = 42;
  const tbX = W - margin - tbW;
  const tbY = H - margin - tbH;
  const tb = sheet.title_block;

  return (
    <g>
      {/* Crisp white engineering paper sheet */}
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

      {/* Outer zone grid boundary */}
      <rect x={outer} y={outer} width={W - outer * 2} height={H - outer * 2} fill="none" stroke="#334155" strokeWidth={0.25} />

      {/* Main ISO thick drawing border */}
      <rect x={margin} y={margin} width={innerW} height={innerH} fill="none" stroke="#0f172a" strokeWidth={0.65} />

      {/* Horizontal Zone Ticks & Numbers (1..cols) */}
      {Array.from({ length: cols }).map((_, i) => {
        const cx = margin + (i + 0.5) * colW;
        const sepX = margin + i * colW;
        return (
          <g key={`zcol-${i}`}>
            {i > 0 && (
              <>
                <line x1={sepX} y1={outer} x2={sepX} y2={margin} stroke="#475569" strokeWidth={0.22} />
                <line x1={sepX} y1={H - margin} x2={sepX} y2={H - outer} stroke="#475569" strokeWidth={0.22} />
              </>
            )}
            <text x={cx} y={outer + 3.6} textAnchor="middle" fontSize={2.8} fontFamily="JetBrains Mono, monospace" fill="#475569">
              {i + 1}
            </text>
            <text x={cx} y={H - outer - 1.3} textAnchor="middle" fontSize={2.8} fontFamily="JetBrains Mono, monospace" fill="#475569">
              {i + 1}
            </text>
          </g>
        );
      })}

      {/* Vertical Zone Ticks & Letters (A..rows) */}
      {Array.from({ length: rows }).map((_, i) => {
        const cy = margin + (i + 0.5) * rowH;
        const sepY = margin + i * rowH;
        return (
          <g key={`zrow-${i}`}>
            {i > 0 && (
              <>
                <line x1={outer} y1={sepY} x2={margin} y2={sepY} stroke="#475569" strokeWidth={0.22} />
                <line x1={W - margin} y1={sepY} x2={W - outer} y2={sepY} stroke="#475569" strokeWidth={0.22} />
              </>
            )}
            <text x={outer + 2.5} y={cy + 1} textAnchor="middle" fontSize={2.8} fontFamily="JetBrains Mono, monospace" fill="#475569">
              {rowLetters[i]}
            </text>
            <text x={W - outer - 2.5} y={cy + 1} textAnchor="middle" fontSize={2.8} fontFamily="JetBrains Mono, monospace" fill="#475569">
              {rowLetters[i]}
            </text>
          </g>
        );
      })}

      {/* Centering Marks */}
      <line x1={W / 2} y1={outer} x2={W / 2} y2={margin + 4} stroke="#0f172a" strokeWidth={0.45} />
      <line x1={W / 2} y1={H - margin - 4} x2={W / 2} y2={H - outer} stroke="#0f172a" strokeWidth={0.45} />
      <line x1={outer} y1={H / 2} x2={margin + 4} y2={H / 2} stroke="#0f172a" strokeWidth={0.45} />
      <line x1={W - margin - 4} y1={H / 2} x2={W - outer} y2={H / 2} stroke="#0f172a" strokeWidth={0.45} />

      {/* Bottom-Left General Tolerance Note */}
      <text x={margin + 3} y={H - margin - 2.5} fontSize={2.6} fontFamily="JetBrains Mono, monospace" fill="#334155">
        {tb.notes}
      </text>

      {/* ISO / DIN Editable Title Block (Bottom-Right) */}
      <g
        transform={`translate(${tbX}, ${tbY})`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onEditTitleBlock();
        }}
        className="cursor-pointer"
      >
        <title>Double-click to edit Title Block fields</title>
        <rect x={0} y={0} width={tbW} height={tbH} fill="#f8fafc" stroke="#0f172a" strokeWidth={0.55} />

        {/* Horizontal dividers */}
        <line x1={0} y1={11} x2={tbW} y2={11} stroke="#0f172a" strokeWidth={0.35} />
        <line x1={0} y1={26} x2={tbW} y2={26} stroke="#0f172a" strokeWidth={0.35} />
        <line x1={0} y1={34} x2={tbW} y2={34} stroke="#0f172a" strokeWidth={0.35} />

        {/* Vertical dividers */}
        <line x1={52} y1={0} x2={52} y2={tbH} stroke="#0f172a" strokeWidth={0.35} />
        <line x1={118} y1={0} x2={118} y2={tbH} stroke="#0f172a" strokeWidth={0.35} />
        <line x1={86} y1={26} x2={86} y2={tbH} stroke="#0f172a" strokeWidth={0.35} />
        <line x1={142} y1={26} x2={142} y2={tbH} stroke="#0f172a" strokeWidth={0.35} />

        {/* Row 1: Projection Symbol | Company | Drawing No */}
        <text x={2} y={3.1} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">
          {sheet.projection_standard === 'first_angle' ? 'FIRST ANGLE (ISO)' : 'THIRD ANGLE (ANSI)'}
        </text>
        <ProjectionSymbolSvg standard={sheet.projection_standard} x={15} y={1.5} />

        <text x={54} y={3.3} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">COMPANY / STUDIO</text>
        <text x={54} y={8.6} fontSize={3.6} fontWeight={700} fill="#0f172a" fontFamily="Inter, sans-serif">
          {tb.company}
        </text>

        <text x={120} y={3.3} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">DRAWING NO.</text>
        <text x={120} y={8.8} fontSize={3.7} fontWeight={700} fill="#1d4ed8" fontFamily="JetBrains Mono, monospace">
          {tb.drawing_no}
        </text>

        {/* Row 2: Material | Document Title | Scale & Paper */}
        <text x={2} y={14.3} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">MATERIAL</text>
        <text x={2} y={20.5} fontSize={3.2} fontWeight={600} fill="#0f172a" fontFamily="Inter, sans-serif">
          {tb.material.slice(0, 26)}
        </text>

        <text x={54} y={14.3} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">TITLE</text>
        <text x={54} y={21.4} fontSize={4.4} fontWeight={700} fill="#0f172a" fontFamily="Inter, sans-serif">
          {tb.title.slice(0, 24)}
        </text>

        <text x={120} y={14.3} fontSize={2.1} fill="#64748b" fontFamily="Inter, sans-serif">SCALE · SIZE</text>
        <text x={120} y={21.0} fontSize={3.8} fontWeight={700} fill="#0f172a" fontFamily="JetBrains Mono, monospace">
          {tb.scale} · {sheet.paper_size}
        </text>

        {/* Row 3: Mass | Author | Date | Rev */}
        <text x={2} y={28.8} fontSize={2.0} fill="#64748b" fontFamily="Inter, sans-serif">MASS</text>
        <text x={2} y={32.8} fontSize={3.0} fontWeight={600} fill="#0f172a" fontFamily="JetBrains Mono, monospace">
          {tb.mass}
        </text>

        <text x={54} y={28.8} fontSize={2.0} fill="#64748b" fontFamily="Inter, sans-serif">DRAWN BY</text>
        <text x={54} y={32.8} fontSize={2.9} fill="#0f172a" fontFamily="Inter, sans-serif">
          {tb.author}
        </text>

        <text x={88} y={28.8} fontSize={2.0} fill="#64748b" fontFamily="Inter, sans-serif">DATE</text>
        <text x={88} y={32.8} fontSize={2.8} fill="#0f172a" fontFamily="JetBrains Mono, monospace">
          {tb.date}
        </text>

        <text x={120} y={28.8} fontSize={2.0} fill="#64748b" fontFamily="Inter, sans-serif">REV</text>
        <text x={120} y={32.8} fontSize={3.1} fontWeight={700} fill="#0f172a" fontFamily="JetBrains Mono, monospace">
          {tb.revision}
        </text>

        <text x={144} y={28.8} fontSize={2.0} fill="#64748b" fontFamily="Inter, sans-serif">SHEET</text>
        <text x={144} y={32.8} fontSize={3.0} fontWeight={700} fill="#0f172a" fontFamily="JetBrains Mono, monospace">
          {sheetIndex + 1} / {totalSheets}
        </text>

        {/* Row 4: Standards Footer */}
        <text x={2} y={39.0} fontSize={2.4} fill="#475569" fontFamily="JetBrains Mono, monospace">
          OCCT HLR EXACT VECTOR
        </text>
        <text x={54} y={39.0} fontSize={2.4} fill="#475569" fontFamily="Inter, sans-serif">
          UNITS: MILLIMETERS
        </text>
        <text x={88} y={39.0} fontSize={2.4} fill="#475569" fontFamily="Inter, sans-serif">
          DO NOT SCALE DRAWING
        </text>
        <text x={120} y={39.0} fontSize={2.4} fill="#475569" fontFamily="Inter, sans-serif">
          DBL-CLICK TO EDIT
        </text>
      </g>
    </g>
  );
};

/** Assembly Parts List (BOM) Table directly rendered on the Drawing Sheet */
export const BomTableSvg: React.FC<{ bom: BomTablePlacement }> = ({ bom }) => {
  if (!bom.visible || bom.rows.length === 0) return null;
  const colWidths = [14, 58, 12, 38, 22, 24];
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const rowH = 6.2;
  const headerH = 7.0;
  const totalH = headerH + bom.rows.length * rowH;

  const colX: number[] = [];
  let acc = 0;
  for (const w of colWidths) {
    colX.push(acc);
    acc += w;
  }

  return (
    <g transform={`translate(${bom.x}, ${bom.y})`}>
      <rect x={0} y={0} width={totalW} height={totalH} fill="#ffffff" stroke="#0f172a" strokeWidth={0.5} />
      <rect x={0} y={0} width={totalW} height={headerH} fill="#e2e8f0" stroke="#0f172a" strokeWidth={0.4} />
      {['ITEM', 'PART NAME', 'QTY', 'MATERIAL', 'UNIT (g)', 'TOTAL (g)'].map((h, i) => (
        <text
          key={h}
          x={colX[i] + (i === 1 || i === 3 ? 2 : colWidths[i] / 2)}
          y={4.7}
          textAnchor={i === 1 || i === 3 ? 'start' : 'middle'}
          fontSize={2.5}
          fontWeight={700}
          fontFamily="Inter, sans-serif"
          fill="#0f172a"
        >
          {h}
        </text>
      ))}
      {bom.rows.map((r, rIdx) => {
        const ry = headerH + rIdx * rowH;
        return (
          <g key={`${r.item_no}-${r.part_id}`}>
            <line x1={0} y1={ry} x2={totalW} y2={ry} stroke="#64748b" strokeWidth={0.25} />
            <text x={colX[0] + colWidths[0] / 2} y={ry + 4.3} textAnchor="middle" fontSize={2.6} fontWeight={700} fontFamily="JetBrains Mono, monospace" fill="#1d4ed8">
              {r.item_no}
            </text>
            <text x={colX[1] + 2} y={ry + 4.3} fontSize={2.6} fontFamily="Inter, sans-serif" fill="#0f172a">
              {r.part_name.slice(0, 26)}
            </text>
            <text x={colX[2] + colWidths[2] / 2} y={ry + 4.3} textAnchor="middle" fontSize={2.6} fontWeight={600} fontFamily="JetBrains Mono, monospace" fill="#0f172a">
              {r.qty}
            </text>
            <text x={colX[3] + 2} y={ry + 4.3} fontSize={2.4} fill="#334155" fontFamily="Inter, sans-serif">
              {r.material.slice(0, 18)}
            </text>
            <text x={colX[4] + colWidths[4] - 2} y={ry + 4.3} textAnchor="end" fontSize={2.5} fontFamily="JetBrains Mono, monospace" fill="#334155">
              {r.unit_mass_g.toFixed(1)}
            </text>
            <text x={colX[5] + colWidths[5] - 2} y={ry + 4.3} textAnchor="end" fontSize={2.5} fontWeight={600} fontFamily="JetBrains Mono, monospace" fill="#0f172a">
              {r.total_mass_g.toFixed(1)}
            </text>
          </g>
        );
      })}
      {colX.slice(1).map((x, idx) => (
        <line key={idx} x1={x} y1={0} x2={x} y2={totalH} stroke="#64748b" strokeWidth={0.25} />
      ))}
    </g>
  );
};

/** Engineering Arrowhead Helper */
function arrowPolygon(tipX: number, tipY: number, dirX: number, dirY: number, len = 3.2, halfW = 0.85): string {
  const mag = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / mag;
  const uy = dirY / mag;
  const px = -uy;
  const py = ux;
  const bx = tipX - ux * len;
  const by = tipY - uy * len;
  return `${tipX},${tipY} ${bx + px * halfW},${by + py * halfW} ${bx - px * halfW},${by - py * halfW}`;
}

/** ISO / ASME Smart Dimension SVG Renderer */
export const DimensionSvg: React.FC<{
  dim: DrawingDimension;
  view: DrawingView;
  selected: boolean;
  onSelect: () => void;
}> = ({ dim, view, selected, onSelect }) => {
  const color = selected ? '#2563eb' : '#0f172a';
  const [x1, y1] = modelToSheet(view, dim.p1[0], dim.p1[1]);
  const [x2, y2] = modelToSheet(view, dim.p2[0], dim.p2[1]);
  const [ox, oy] = dim.text_offset;

  const baseVal = dim.override_text
    ? dim.override_text
    : `${dim.prefix}${dim.value.toFixed(dim.precision)}${dim.dim_type === 'angle' ? '°' : ''}${dim.suffix}`;

  const renderLabel = (tx: number, ty: number, rotateDeg = 0) => {
    const tolStr =
      dim.tolerance_type === 'symmetric'
        ? ` ±${dim.tol_plus.toFixed(dim.precision)}`
        : dim.tolerance_type === 'limits'
        ? ` (${(dim.value - dim.tol_minus).toFixed(dim.precision)}–${(dim.value + dim.tol_plus).toFixed(dim.precision)})`
        : '';
    const fullText = `${baseVal}${tolStr}`;
    const boxW = Math.max(12, fullText.length * 2.15 + (dim.tolerance_type === 'asymmetric' ? 8 : 2));
    return (
      <g transform={`translate(${tx}, ${ty}) rotate(${rotateDeg})`}>
        <rect
          x={-boxW / 2}
          y={-3.4}
          width={boxW}
          height={4.6}
          rx={dim.inspection ? 2.3 : 0.4}
          fill="#ffffff"
          stroke={dim.inspection ? color : 'none'}
          strokeWidth={dim.inspection ? 0.35 : 0}
        />
        <text
          x={dim.tolerance_type === 'asymmetric' ? -3.5 : 0}
          y={0}
          textAnchor="middle"
          fontSize={3.2}
          fontWeight={600}
          fontFamily="JetBrains Mono, monospace"
          fill={color}
        >
          {fullText}
        </text>
        {dim.tolerance_type === 'asymmetric' && (
          <g transform={`translate(${boxW / 2 - 4.2}, 0)`} fontFamily="JetBrains Mono, monospace" fontSize={2.0} fill={color}>
            <text x={0} y={-1.3} textAnchor="start">+{dim.tol_plus.toFixed(dim.precision)}</text>
            <text x={0} y={0.9} textAnchor="start">-{dim.tol_minus.toFixed(dim.precision)}</text>
          </g>
        )}
      </g>
    );
  };

  if (dim.dim_type === 'radius' || dim.dim_type === 'diameter') {
    const lx = x2 + ox * 0.7;
    const ly = y2 + oy * 0.7;
    const shelfDir = lx >= x1 ? 1 : -1;
    const shelfEnd = lx + shelfDir * 14;
    return (
      <g onClick={(e) => { e.stopPropagation(); onSelect(); }} className="cursor-pointer">
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={0.25} strokeDasharray="1.5,1" />
        <line x1={x2} y1={y2} x2={lx} y2={ly} stroke={color} strokeWidth={0.28} />
        <line x1={lx} y1={ly} x2={shelfEnd} y2={ly} stroke={color} strokeWidth={0.28} />
        <polygon points={arrowPolygon(x2, y2, x2 - lx, y2 - ly)} fill={color} />
        {renderLabel((lx + shelfEnd) / 2, ly - 1.2)}
      </g>
    );
  }

  if (dim.dim_type === 'linear_h') {
    const dimY = Math.min(y1, y2) + oy;
    const extDir1 = dimY < y1 ? -1 : 1;
    const extDir2 = dimY < y2 ? -1 : 1;
    return (
      <g onClick={(e) => { e.stopPropagation(); onSelect(); }} className="cursor-pointer">
        <line x1={x1} y1={y1 + extDir1 * 1.2} x2={x1} y2={dimY + extDir1 * 2.2} stroke={color} strokeWidth={0.22} />
        <line x1={x2} y1={y2 + extDir2 * 1.2} x2={x2} y2={dimY + extDir2 * 2.2} stroke={color} strokeWidth={0.22} />
        <line x1={x1} y1={dimY} x2={x2} y2={dimY} stroke={color} strokeWidth={0.28} />
        <polygon points={arrowPolygon(x1, dimY, x1 < x2 ? -1 : 1, 0)} fill={color} />
        <polygon points={arrowPolygon(x2, dimY, x2 > x1 ? 1 : -1, 0)} fill={color} />
        {renderLabel((x1 + x2) / 2, dimY - 1.1)}
      </g>
    );
  }

  if (dim.dim_type === 'linear_v') {
    const dimX = Math.min(x1, x2) + ox;
    const extDir1 = dimX < x1 ? -1 : 1;
    const extDir2 = dimX < x2 ? -1 : 1;
    return (
      <g onClick={(e) => { e.stopPropagation(); onSelect(); }} className="cursor-pointer">
        <line x1={x1 + extDir1 * 1.2} y1={y1} x2={dimX + extDir1 * 2.2} y2={y1} stroke={color} strokeWidth={0.22} />
        <line x1={x2 + extDir2 * 1.2} y1={y2} x2={dimX + extDir2 * 2.2} y2={y2} stroke={color} strokeWidth={0.22} />
        <line x1={dimX} y1={y1} x2={dimX} y2={y2} stroke={color} strokeWidth={0.28} />
        <polygon points={arrowPolygon(dimX, y1, 0, y1 < y2 ? -1 : 1)} fill={color} />
        <polygon points={arrowPolygon(dimX, y2, 0, y2 > y1 ? 1 : -1)} fill={color} />
        {renderLabel(dimX - 1.4, (y1 + y2) / 2, -90)}
      </g>
    );
  }

  // linear_aligned or angle fallback
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const offDist = Math.hypot(ox, oy) * (ox * nx + oy * ny >= 0 ? 1 : -1) || 12;
  const ax1 = x1 + nx * offDist;
  const ay1 = y1 + ny * offDist;
  const ax2 = x2 + nx * offDist;
  const ay2 = y2 + ny * offDist;
  let angDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (angDeg > 90 || angDeg < -90) angDeg += 180;
  return (
    <g onClick={(e) => { e.stopPropagation(); onSelect(); }} className="cursor-pointer">
      <line x1={x1} y1={y1} x2={ax1} y2={ay1} stroke={color} strokeWidth={0.22} />
      <line x1={x2} y1={y2} x2={ax2} y2={ay2} stroke={color} strokeWidth={0.22} />
      <line x1={ax1} y1={ay1} x2={ax2} y2={ay2} stroke={color} strokeWidth={0.28} />
      <polygon points={arrowPolygon(ax1, ay1, -dx, -dy)} fill={color} />
      <polygon points={arrowPolygon(ax2, ay2, dx, dy)} fill={color} />
      {renderLabel((ax1 + ax2) / 2, (ay1 + ay2) / 2 - 1.2, angDeg)}
    </g>
  );
};

/** Centermark & Centerline SVG Renderer */
export const CenterAnnotationSvg: React.FC<{
  ca: CenterAnnotation;
  view: DrawingView;
}> = ({ ca, view }) => {
  const [x1, y1] = modelToSheet(view, ca.p1[0], ca.p1[1]);
  if (ca.kind === 'centermark') {
    const r = ca.radius * view.scale;
    return (
      <g stroke="#dc2626" strokeWidth={0.22} strokeDasharray="4,1,0.8,1" opacity={0.85}>
        <line x1={x1 - r} y1={y1} x2={x1 + r} y2={y1} />
        <line x1={x1} y1={y1 - r} x2={x1} y2={y1 + r} />
      </g>
    );
  }
  const [x2, y2] = ca.p2 ? modelToSheet(view, ca.p2[0], ca.p2[1]) : [x1 + 15, y1];
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke="#dc2626"
      strokeWidth={0.24}
      strokeDasharray="6,1.2,1,1.2"
      opacity={0.9}
    />
  );
};

/** Leader Note, Surface Finish (Ra), and Weld Symbol SVG Renderer */
export const LeaderNoteSvg: React.FC<{
  note: LeaderNote;
  selected: boolean;
  onSelect: () => void;
}> = ({ note, selected, onSelect }) => {
  const color = selected ? '#2563eb' : '#0f172a';
  const [ax, ay] = note.anchor_sheet;
  const [ex, ey] = note.elbow_sheet;
  const dir = ex >= ax ? 1 : -1;
  const tailX = ex + dir * 24;
  const lines = note.text.split('\n');

  return (
    <g onClick={(e) => { e.stopPropagation(); onSelect(); }} className="cursor-pointer">
      <line x1={ax} y1={ay} x2={ex} y2={ey} stroke={color} strokeWidth={0.28} />
      <line x1={ex} y1={ey} x2={tailX} y2={ey} stroke={color} strokeWidth={0.28} />
      <polygon points={arrowPolygon(ax, ay, ax - ex, ay - ey)} fill={color} />

      {note.kind === 'surface_finish' && (
        <g transform={`translate(${ex + dir * 5}, ${ey - 0.5})`} stroke={color} fill="none" strokeWidth={0.3}>
          <polyline points="-3,-3.5 0,0 4.5,-7 13,-7" />
          <line x1={-3} y1={-3.5} x2={2.2} y2={-3.5} />
          <text x={5} y={-4.4} fontSize={2.4} fontWeight={700} fontFamily="JetBrains Mono, monospace" fill={color} stroke="none">
            {note.symbol_code || 'Ra 1.6'}
          </text>
        </g>
      )}

      {note.kind === 'weld' && (
        <g transform={`translate(${ex + dir * 9}, ${ey})`} stroke={color} fill="none" strokeWidth={0.3}>
          <polygon points="-2.5,0 -2.5,-3.6 1.5,0" />
          <text x={3.2} y={-1.0} fontSize={2.4} fontWeight={700} fontFamily="JetBrains Mono, monospace" fill={color} stroke="none">
            {note.symbol_code || 'a3'}
          </text>
        </g>
      )}

      {lines.map((ln, idx) => (
        <text
          key={idx}
          x={dir > 0 ? ex + 2 : tailX + 2}
          y={note.kind === 'note' ? ey - 1.5 + idx * 3.4 : ey + 3.4 + idx * 3.2}
          fontSize={2.6}
          fontWeight={600}
          fontFamily="Inter, sans-serif"
          fill={color}
        >
          {ln}
        </text>
      ))}
    </g>
  );
};

/** Numbered Assembly Balloon Callout SVG */
export const BalloonSvg: React.FC<{
  balloon: BalloonCallout;
  view: DrawingView;
  onDelete?: () => void;
}> = ({ balloon, view, onDelete }) => {
  const [ax, ay] = modelToSheet(view, balloon.anchor_model[0], balloon.anchor_model[1]);
  const [bx, by] = balloon.bubble_sheet;
  const r = 4.6;
  const dx = ax - bx;
  const dy = ay - by;
  const dist = Math.hypot(dx, dy) || 1;
  const sx = bx + (dx / dist) * r;
  const sy = by + (dy / dist) * r;

  return (
    <g
      onContextMenu={(e) => {
        if (onDelete) {
          e.preventDefault();
          onDelete();
        }
      }}
      className="cursor-pointer"
    >
      <title>{`Item #${balloon.item_no}: ${balloon.part_name} (Right-click to delete)`}</title>
      <line x1={sx} y1={sy} x2={ax} y2={ay} stroke="#0f172a" strokeWidth={0.3} />
      <circle cx={ax} cy={ay} r={0.95} fill="#0f172a" />
      <circle cx={bx} cy={by} r={r} fill="#ffffff" stroke="#1d4ed8" strokeWidth={0.45} />
      <text
        x={bx}
        y={by + 1.3}
        textAnchor="middle"
        fontSize={3.6}
        fontWeight={700}
        fontFamily="JetBrains Mono, monospace"
        fill="#1d4ed8"
      >
        {balloon.item_no}
      </text>
    </g>
  );
};
