import React from 'react';
import {
  Box,
  Circle,
  Crosshair,
  Info,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Ruler,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatArea,
  formatCoords,
  formatLength,
  formatMass,
  formatVec,
  formatVolume,
} from '../../api/cadApi';
import {
  CONSTRAINT_GLYPH,
  isDimensionConstraint,
  offsetSelectedEntities,
} from '../../modes/sketch/sketchMath';
import { entityKey, useCadStore } from '../../state/useCadStore';
import type {
  EdgeMetadata,
  FaceMetadata,
  OriginEntityId,
  PartResponse,
  SelectedEntity,
  TessellatedBody,
  UnitSystem,
  VertexData,
} from '../../types/cad';

const ORIGIN_INFO: Record<
  OriginEntityId,
  { title: string; subtitle: string; normal?: [number, number, number]; axis?: [number, number, number]; point: [number, number, number]; eq: string }
> = {
  PLANE_XY: { title: 'XY Origin Plane', subtitle: 'Datum Plane', normal: [0, 0, 1], point: [0, 0, 0], eq: 'Z = 0' },
  PLANE_XZ: { title: 'XZ Origin Plane', subtitle: 'Datum Plane', normal: [0, 1, 0], point: [0, 0, 0], eq: 'Y = 0' },
  PLANE_YZ: { title: 'YZ Origin Plane', subtitle: 'Datum Plane', normal: [1, 0, 0], point: [0, 0, 0], eq: 'X = 0' },
  AXIS_X: { title: 'X Origin Axis', subtitle: 'Datum Axis', axis: [1, 0, 0], point: [0, 0, 0], eq: 'Y = 0, Z = 0' },
  AXIS_Y: { title: 'Y Origin Axis', subtitle: 'Datum Axis', axis: [0, 1, 0], point: [0, 0, 0], eq: 'X = 0, Z = 0' },
  AXIS_Z: { title: 'Z Origin Axis', subtitle: 'Datum Axis', axis: [0, 0, 1], point: [0, 0, 0], eq: 'X = 0, Y = 0' },
  ORIGIN_PT: { title: 'Origin Center Point', subtitle: 'Datum Point', point: [0, 0, 0], eq: '(0, 0, 0)' },
};

function surfaceTitle(meta: FaceMetadata): string {
  const map: Record<FaceMetadata['surface_type'], string> = {
    plane: 'Planar Face',
    cylinder: 'Cylindrical Face',
    cone: 'Conical Face',
    sphere: 'Spherical Face',
    torus: 'Toroidal Face',
    bspline: 'B-Spline Face',
  };
  return `${map[meta.surface_type]} ${meta.face_id}`;
}

function curveTitle(meta: EdgeMetadata): string {
  const map: Record<EdgeMetadata['curve_type'], string> = {
    line: 'Linear Edge',
    circle: 'Circular Edge',
    arc: 'Arc Edge',
    ellipse: 'Elliptical Edge',
    bspline: 'Spline Edge',
  };
  return `${map[meta.curve_type]} ${meta.edge_id}`;
}

function lookupEntity(
  part: PartResponse | null,
  entity: SelectedEntity
):
  | { kind: 'face'; meta: FaceMetadata; body: TessellatedBody }
  | { kind: 'edge'; meta: EdgeMetadata; body: TessellatedBody }
  | { kind: 'vertex'; data: VertexData; body: TessellatedBody }
  | { kind: 'body'; body: TessellatedBody }
  | { kind: 'origin'; id: OriginEntityId }
  | { kind: 'work_plane'; id: string }
  | { kind: 'work_axis'; id: string }
  | { kind: 'work_point'; id: string }
  | null {
  if (entity.kind === 'origin') return { kind: 'origin', id: entity.id };
  if (entity.kind === 'work_plane' || entity.kind === 'work_axis' || entity.kind === 'work_point') {
    return { kind: entity.kind, id: entity.id };
  }
  if (!part) return null;
  const body = part.bodies.find((b) => b.body_id === entity.bodyId);
  if (!body) return null;

  if (entity.kind === 'body') return { kind: 'body', body };
  if (entity.kind === 'face') {
    const face = body.faces.find((f) => f.face_id === entity.id);
    return face ? { kind: 'face', meta: face.metadata, body } : null;
  }
  if (entity.kind === 'edge') {
    const edge = body.edges.find((e) => e.edge_id === entity.id);
    return edge ? { kind: 'edge', meta: edge.metadata, body } : null;
  }
  if (entity.kind === 'vertex') {
    const v = body.vertices.find((vt) => vt.vertex_id === entity.id);
    return v ? { kind: 'vertex', data: v, body } : null;
  }
  return null;
}

function entityAnchorPoint(part: PartResponse | null, entity: SelectedEntity): [number, number, number] | null {
  const resolved = lookupEntity(part, entity);
  if (!resolved) return null;
  if (resolved.kind === 'face') return resolved.meta.origin ?? resolved.meta.center;
  if (resolved.kind === 'edge') {
    if (resolved.meta.center) return resolved.meta.center;
    const [sx, sy, sz] = resolved.meta.start;
    const [ex, ey, ez] = resolved.meta.end;
    return [(sx + ex) * 0.5, (sy + ey) * 0.5, (sz + ez) * 0.5];
  }
  if (resolved.kind === 'vertex') return resolved.data.position;
  if (resolved.kind === 'origin') return ORIGIN_INFO[resolved.id].point;
  if (resolved.kind === 'work_plane') return part?.work_planes.find((w) => w.id === resolved.id)?.origin ?? null;
  if (resolved.kind === 'work_axis') return part?.work_axes.find((w) => w.id === resolved.id)?.origin ?? null;
  if (resolved.kind === 'work_point') return part?.work_points.find((w) => w.id === resolved.id)?.position ?? null;
  return resolved.body.mass_properties.center_of_mass;
}

function entityDirection(part: PartResponse | null, entity: SelectedEntity): [number, number, number] | null {
  const resolved = lookupEntity(part, entity);
  if (!resolved) return null;
  if (resolved.kind === 'face') return resolved.meta.axis ?? resolved.meta.normal;
  if (resolved.kind === 'edge') return resolved.meta.axis;
  if (resolved.kind === 'origin') {
    return ORIGIN_INFO[resolved.id].normal ?? ORIGIN_INFO[resolved.id].axis ?? null;
  }
  if (resolved.kind === 'work_plane') return part?.work_planes.find((w) => w.id === resolved.id)?.normal ?? null;
  if (resolved.kind === 'work_axis') return part?.work_axes.find((w) => w.id === resolved.id)?.direction ?? null;
  return null;
}

function computePairMeasurement(
  part: PartResponse | null,
  a: SelectedEntity,
  b: SelectedEntity
): { centerDist: number | null; parallelPlaneDist: number | null; angleDeg: number | null } {
  const pA = entityAnchorPoint(part, a);
  const pB = entityAnchorPoint(part, b);
  let centerDist: number | null = null;
  if (pA && pB) {
    centerDist = Math.hypot(pA[0] - pB[0], pA[1] - pB[1], pA[2] - pB[2]);
  }

  const dA = entityDirection(part, a);
  const dB = entityDirection(part, b);
  let angleDeg: number | null = null;
  let parallelPlaneDist: number | null = null;

  if (dA && dB) {
    const magA = Math.hypot(...dA);
    const magB = Math.hypot(...dB);
    if (magA > 1e-6 && magB > 1e-6) {
      const dot = Math.max(-1, Math.min(1, (dA[0] * dB[0] + dA[1] * dB[1] + dA[2] * dB[2]) / (magA * magB)));
      angleDeg = (Math.acos(Math.abs(dot)) * 180) / Math.PI;

      // Exact perpendicular offset if both are parallel planes
      const resA = lookupEntity(part, a);
      const resB = lookupEntity(part, b);
      const aIsPlane =
        (resA?.kind === 'face' && resA.meta.surface_type === 'plane') ||
        (resA?.kind === 'origin' && resA.id.startsWith('PLANE_'));
      const bIsPlane =
        (resB?.kind === 'face' && resB.meta.surface_type === 'plane') ||
        (resB?.kind === 'origin' && resB.id.startsWith('PLANE_'));
      if (aIsPlane && bIsPlane && angleDeg < 0.05 && pA && pB) {
        const nx = dA[0] / magA;
        const ny = dA[1] / magA;
        const nz = dA[2] / magA;
        parallelPlaneDist = Math.abs((pB[0] - pA[0]) * nx + (pB[1] - pA[1]) * ny + (pB[2] - pA[2]) * nz);
      }
    }
  }

  return { centerDist, parallelPlaneDist, angleDeg };
}

const PropRow: React.FC<{ label: string; value: string; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => (
  <div className="flex items-center justify-between gap-2 border-b border-cad-border/70 py-1.5 last:border-b-0">
    <span className="text-[11px] text-cad-textMuted">{label}</span>
    <span
      className={`font-mono-num text-[11px] text-right ${
        highlight ? 'font-semibold text-cad-accent' : 'font-medium text-cad-text'
      }`}
    >
      {value}
    </span>
  </div>
);

const FaceDetails: React.FC<{ meta: FaceMetadata; units: UnitSystem }> = ({ meta, units }) => {
  const headlineBadge =
    meta.surface_type === 'cylinder' && meta.radius != null
      ? `Ø ${formatLength(meta.radius * 2, units)}`
      : meta.surface_type === 'cone' && meta.semi_angle_deg != null
      ? `${(meta.semi_angle_deg * 2).toFixed(1)}° Cone`
      : meta.surface_type === 'sphere' && meta.radius != null
      ? `R ${formatLength(meta.radius, units)}`
      : meta.surface_type === 'plane'
      ? `Area ${formatArea(meta.area, units)}`
      : meta.surface_type.toUpperCase();

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-cad-text">
            <Layers className="h-3.5 w-3.5 text-cad-accent" />
            {surfaceTitle(meta)}
          </span>
          <span className="rounded bg-cad-panel px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-cad-accent border border-cad-accent/30">
            {headlineBadge}
          </span>
        </div>
        <div className="mt-1 font-mono text-[10.5px] text-cad-textMuted">
          {meta.surface_type === 'cylinder' && meta.radius != null
            ? `Ø ${formatLength(meta.radius * 2, units)} · Axis ${formatVec(meta.axis)}`
            : meta.surface_type === 'plane'
            ? `Normal ${formatVec(meta.normal)}`
            : `Surface Type: ${meta.surface_type}`}
        </div>
      </div>

      <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-1">
        <PropRow label="Entity ID" value={meta.face_id} />
        <PropRow label="Analytical Surface" value={meta.surface_type.toUpperCase()} />
        {meta.radius != null && (
          <>
            <PropRow label="Diameter (Ø)" value={formatLength(meta.radius * 2, units)} highlight />
            <PropRow label="Radius (R)" value={formatLength(meta.radius, units)} />
          </>
        )}
        {meta.minor_radius != null && (
          <PropRow label="Minor Radius" value={formatLength(meta.minor_radius, units)} />
        )}
        {meta.semi_angle_deg != null && (
          <PropRow
            label="Included Angle"
            value={`${(meta.semi_angle_deg * 2).toFixed(2)}° (½: ${meta.semi_angle_deg.toFixed(2)}°)`}
            highlight
          />
        )}
        <PropRow label="Surface Area" value={formatArea(meta.area, units)} />
        {meta.normal && <PropRow label="Outward Normal" value={formatVec(meta.normal)} />}
        {meta.axis && <PropRow label="Axis Direction" value={formatVec(meta.axis)} />}
        {meta.origin && <PropRow label="Analytical Origin" value={formatCoords(meta.origin, units)} />}
        <PropRow label="Surface Centroid" value={formatCoords(meta.center, units)} />
      </div>
    </div>
  );
};

const EdgeDetails: React.FC<{ meta: EdgeMetadata; units: UnitSystem }> = ({ meta, units }) => {
  const badge =
    (meta.curve_type === 'circle' || meta.curve_type === 'arc') && meta.radius != null
      ? `R ${formatLength(meta.radius, units)}`
      : `L ${formatLength(meta.length, units)}`;

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-cad-text">
            <Circle className="h-3.5 w-3.5 text-cad-accent" />
            {curveTitle(meta)}
          </span>
          <span className="rounded bg-cad-panel px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-cad-accent border border-cad-accent/30">
            {badge}
          </span>
        </div>
        <div className="mt-1 font-mono text-[10.5px] text-cad-textMuted">
          {meta.radius != null
            ? `R ${formatLength(meta.radius, units)} (Ø ${formatLength(meta.radius * 2, units)})`
            : `Length ${formatLength(meta.length, units)}`}
        </div>
      </div>

      <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-1">
        <PropRow label="Entity ID" value={meta.edge_id} />
        <PropRow label="Analytical Curve" value={meta.curve_type.toUpperCase()} />
        <PropRow label="Arc / Edge Length" value={formatLength(meta.length, units)} highlight />
        {meta.radius != null && (
          <>
            <PropRow label="Radius (R)" value={formatLength(meta.radius, units)} highlight />
            <PropRow label="Diameter (Ø)" value={formatLength(meta.radius * 2, units)} />
          </>
        )}
        {meta.center && <PropRow label="Center" value={formatCoords(meta.center, units)} />}
        {meta.axis && <PropRow label="Axis / Direction" value={formatVec(meta.axis)} />}
        <PropRow label="Start Point" value={formatCoords(meta.start, units)} />
        <PropRow label="End Point" value={formatCoords(meta.end, units)} />
        <PropRow label="Closed Loop" value={meta.is_closed ? 'Yes' : 'No'} />
      </div>
    </div>
  );
};

const BodyMassSummary: React.FC<{ body: TessellatedBody; units: UnitSystem }> = ({ body, units }) => {
  const mp = body.mass_properties;
  const dx = body.bounding_box.max[0] - body.bounding_box.min[0];
  const dy = body.bounding_box.max[1] - body.bounding_box.min[1];
  const dz = body.bounding_box.max[2] - body.bounding_box.min[2];

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-2">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-cad-text">
          <Scale className="h-3.5 w-3.5 text-cad-accent" />
          <span>Mass &amp; B-Rep Properties</span>
        </div>
        <PropRow label="Solid Body" value={body.name} />
        <PropRow label="Material" value={mp.material_name} />
        <PropRow label="Density" value={`${mp.density_g_cm3.toFixed(2)} g/cm³`} />
        <PropRow label="Mass" value={formatMass(mp.mass_g, units)} highlight />
        <PropRow label="Volume" value={formatVolume(mp.volume_mm3, units)} />
        <PropRow label="Surface Area" value={formatArea(mp.surface_area_mm2, units)} />
        <PropRow label="Center of Mass" value={formatCoords(mp.center_of_mass, units)} />
      </div>

      <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-2">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-cad-text">
          <Box className="h-3.5 w-3.5 text-cad-accent" />
          <span>Envelope &amp; Topology</span>
        </div>
        <PropRow label="Size X (Length)" value={formatLength(dx, units)} />
        <PropRow label="Size Y (Depth)" value={formatLength(dy, units)} />
        <PropRow label="Size Z (Height)" value={formatLength(dz, units)} />
        <PropRow
          label="B-Rep Entities"
          value={`${body.faces.length} F · ${body.edges.length} E · ${body.vertices.length} V`}
        />
      </div>
    </div>
  );
};

export const InspectorDrawer: React.FC = () => {
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const inspectorOpen = useCadStore((s) => s.inspectorOpen);
  const setInspectorOpen = useCadStore((s) => s.setInspectorOpen);
  const part = useCadStore((s) => s.part);
  const assembly = useCadStore((s) => s.assembly);
  const selectedInstanceId = useCadStore((s) => s.selectedInstanceId);
  const setSelectedInstanceId = useCadStore((s) => s.setSelectedInstanceId);
  const isolatedInstanceId = useCadStore((s) => s.isolatedInstanceId);
  const toggleIsolateInstance = useCadStore((s) => s.toggleIsolateInstance);
  const updateAssemblyComponent = useCadStore((s) => s.updateAssemblyComponent);
  const setPhysicalPropsModalOpen = useCadStore((s) => s.setPhysicalPropsModalOpen);
  const setBomModalOpen = useCadStore((s) => s.setBomModalOpen);
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const selectedDrawingViewId = useCadStore((s) => s.selectedDrawingViewId);
  const selectedDimensionId = useCadStore((s) => s.selectedDimensionId);
  const selectedNoteId = useCadStore((s) => s.selectedNoteId);
  const updateDrawingView = useCadStore((s) => s.updateDrawingView);
  const deleteDrawingView = useCadStore((s) => s.deleteDrawingView);
  const updateDrawingDimension = useCadStore((s) => s.updateDrawingDimension);
  const deleteDrawingDimension = useCadStore((s) => s.deleteDrawingDimension);
  const updateDrawingNote = useCadStore((s) => s.updateDrawingNote);
  const deleteDrawingNote = useCadStore((s) => s.deleteDrawingNote);
  const setSheetSetupModalOpen = useCadStore((s) => s.setSheetSetupModalOpen);
  const setTitleBlockModalOpen = useCadStore((s) => s.setTitleBlockModalOpen);
  const units = useCadStore((s) => s.units);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const clearSelection = useCadStore((s) => s.clearSelection);

  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const sketchTool = useCadStore((s) => s.sketchTool);
  const sketchToolOptions = useCadStore((s) => s.sketchToolOptions);
  const sketchSelectedEntityIds = useCadStore((s) => s.sketchSelectedEntityIds);
  const updateSketchToolOptions = useCadStore((s) => s.updateSketchToolOptions);
  const toggleConstructionOnSelection = useCadStore((s) => s.toggleConstructionOnSelection);
  const deleteSelectedSketchEntities = useCadStore((s) => s.deleteSelectedSketchEntities);
  const deleteConstraintById = useCadStore((s) => s.deleteConstraintById);
  const setSketchEditingConstraintId = useCadStore((s) => s.setSketchEditingConstraintId);
  const applyLinearPatternToSelection = useCadStore((s) => s.applyLinearPatternToSelection);
  const applyCircularPatternToSelection = useCadStore((s) => s.applyCircularPatternToSelection);
  const mutateActiveSketch = useCadStore((s) => s.mutateActiveSketch);
  const showToast = useCadStore((s) => s.showToast);

  if (!inspectorOpen) {
    return (
      <div className="flex h-full w-9 shrink-0 flex-col items-center border-l border-cad-border bg-cad-panel py-2">
        <button
          type="button"
          onClick={() => setInspectorOpen(true)}
          title="Expand Properties Inspector"
          className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  // Drawing Mode Contextual Inspector
  if (workspaceMode === 'drawing') {
    const sheet = drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0] ?? null;
    const selView = sheet?.views.find((v) => v.id === selectedDrawingViewId) ?? null;
    const selDim = sheet?.dimensions.find((d) => d.id === selectedDimensionId) ?? null;
    const selNote = sheet?.notes.find((n) => n.id === selectedNoteId) ?? null;

    return (
      <aside className="flex h-full w-[290px] shrink-0 flex-col border-l border-cad-border bg-cad-panel">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
            Drawing Inspector
          </span>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            title="Collapse Inspector"
            className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-[11px]">
          {/* Selected View Editor */}
          {selView && (
            <div className="space-y-2.5">
              <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
                <div className="font-semibold text-cad-text">{selView.name}</div>
                <div className="mt-0.5 font-mono text-[10px] text-cad-textMuted">
                  {selView.view_type.toUpperCase()} · {selView.orientation.toUpperCase()} · {selView.curves.length} HLR curves
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-cad-border bg-cad-surface p-2.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  View Label
                  <input
                    value={selView.label}
                    onChange={(e) => void updateDrawingView(selView.id, { label: e.target.value })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[11px] text-cad-text"
                  />
                </label>

                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Scale Factor ({selView.scale_label})
                  <input
                    type="number"
                    step="0.1"
                    min={0.1}
                    max={10}
                    value={selView.scale}
                    onChange={(e) =>
                      void updateDrawingView(selView.id, { scale: Math.max(0.1, Number(e.target.value) || 1) })
                    }
                    className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[11px] text-cad-text"
                  />
                </label>

                <div>
                  <div className="mb-1 text-[10px] text-cad-textMuted">Display Style</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['hidden_lines', 'Hidden'],
                        ['no_hidden_lines', 'Clean'],
                        ['shaded', 'Shaded'],
                      ] as const
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void updateDrawingView(selView.id, { style: st })}
                        className={`rounded border py-1 text-[10px] font-medium ${
                          selView.style === st
                            ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                            : 'border-cad-border bg-cad-panel text-cad-textMuted'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[10.5px] text-cad-text">
                  <input
                    type="checkbox"
                    checked={selView.show_tangent_edges}
                    onChange={(e) =>
                      void updateDrawingView(selView.id, { show_tangent_edges: e.target.checked })
                    }
                    className="accent-cad-accent"
                  />
                  Show Tangent Edges
                </label>

                <button
                  type="button"
                  onClick={() => void deleteDrawingView(selView.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-500/15"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete View
                </button>
              </div>
            </div>
          )}

          {/* Selected Dimension Properties & Tolerances */}
          {selDim && (
            <div className="space-y-2.5">
              <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
                <div className="font-mono text-[13px] font-bold text-cad-accent">
                  {selDim.override_text ||
                    `${selDim.prefix}${selDim.value.toFixed(selDim.precision)}${selDim.suffix}`}
                </div>
                <div className="mt-0.5 text-[10px] text-cad-textMuted">
                  Model Value: {selDim.value.toFixed(3)} {selDim.dim_type === 'angle' ? 'deg' : 'mm'} (scale-independent)
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-cad-border bg-cad-surface p-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Prefix
                    <input
                      value={selDim.prefix}
                      onChange={(e) => void updateDrawingDimension(selDim.id, { prefix: e.target.value })}
                      placeholder="Ø / R / 4×"
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Suffix
                    <input
                      value={selDim.suffix}
                      onChange={(e) => void updateDrawingDimension(selDim.id, { suffix: e.target.value })}
                      placeholder=" THRU"
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Decimals
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={selDim.precision}
                      onChange={(e) =>
                        void updateDrawingDimension(selDim.id, {
                          precision: Math.max(0, Math.min(4, Number(e.target.value) || 0)),
                        })
                      }
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                    />
                  </label>
                </div>

                <div>
                  <div className="mb-1 text-[10px] text-cad-textMuted">Tolerance Scheme</div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['none', 'None'],
                        ['symmetric', 'Symmetric (±)'],
                        ['asymmetric', 'Asymmetric (+/−)'],
                        ['limits', 'Limits'],
                      ] as const
                    ).map(([tt, lbl]) => (
                      <button
                        key={tt}
                        type="button"
                        onClick={() => void updateDrawingDimension(selDim.id, { tolerance_type: tt })}
                        className={`rounded border py-1 text-[10px] font-medium ${
                          selDim.tolerance_type === tt
                            ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                            : 'border-cad-border bg-cad-panel text-cad-textMuted'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {selDim.tolerance_type !== 'none' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                      Upper (+Tol)
                      <input
                        type="number"
                        step="0.01"
                        value={selDim.tol_plus}
                        onChange={(e) =>
                          void updateDrawingDimension(selDim.id, { tol_plus: Number(e.target.value) || 0 })
                        }
                        className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                      />
                    </label>
                    {selDim.tolerance_type !== 'symmetric' && (
                      <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                        Lower (−Tol)
                        <input
                          type="number"
                          step="0.01"
                          value={selDim.tol_minus}
                          onChange={(e) =>
                            void updateDrawingDimension(selDim.id, { tol_minus: Number(e.target.value) || 0 })
                          }
                          className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                        />
                      </label>
                    )}
                  </div>
                )}

                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Override Text (optional)
                  <input
                    value={selDim.override_text}
                    onChange={(e) => void updateDrawingDimension(selDim.id, { override_text: e.target.value })}
                    placeholder="Leave blank for exact model value"
                    className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[10.5px] text-cad-text"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Offset X (mm)
                    <input
                      type="number"
                      step="2"
                      value={selDim.text_offset[0]}
                      onChange={(e) =>
                        void updateDrawingDimension(selDim.id, {
                          text_offset: [Number(e.target.value) || 0, selDim.text_offset[1]],
                        })
                      }
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Offset Y (mm)
                    <input
                      type="number"
                      step="2"
                      value={selDim.text_offset[1]}
                      onChange={(e) =>
                        void updateDrawingDimension(selDim.id, {
                          text_offset: [selDim.text_offset[0], Number(e.target.value) || 0],
                        })
                      }
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-cad-text"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 text-[10.5px] text-cad-text">
                  <input
                    type="checkbox"
                    checked={selDim.inspection}
                    onChange={(e) => void updateDrawingDimension(selDim.id, { inspection: e.target.checked })}
                    className="accent-cad-accent"
                  />
                  Inspection Dimension Frame (ISO Oval)
                </label>

                <button
                  type="button"
                  onClick={() => void deleteDrawingDimension(selDim.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1 text-[10.5px] font-semibold text-red-600"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete Dimension
                </button>
              </div>
            </div>
          )}

          {/* Selected Note / Surface Finish / Weld Editor */}
          {selNote && (
            <div className="space-y-2 rounded-md border border-cad-border bg-cad-surface p-2.5">
              <div className="font-semibold capitalize text-cad-text">
                {selNote.kind.replace('_', ' ')} Callout
              </div>
              {selNote.kind !== 'note' && (
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Symbol Value (e.g. Ra 1.6 / a3)
                  <input
                    value={selNote.symbol_code}
                    onChange={(e) => void updateDrawingNote(selNote.id, { symbol_code: e.target.value })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text"
                  />
                </label>
              )}
              <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                Annotation Text
                <textarea
                  rows={3}
                  value={selNote.text}
                  onChange={(e) => void updateDrawingNote(selNote.id, { text: e.target.value })}
                  className="rounded border border-cad-border bg-cad-panel px-2 py-1 text-[11px] text-cad-text"
                />
              </label>
              <button
                type="button"
                onClick={() => void deleteDrawingNote(selNote.id)}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1 text-[10.5px] font-semibold text-red-600"
              >
                <Trash2 className="h-3 w-3" />
                Delete Callout
              </button>
            </div>
          )}

          {/* Default Sheet Summary when nothing selected */}
          {!selView && !selDim && !selNote && sheet && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-md border border-cad-border bg-cad-surface p-2.5 text-[11px] text-cad-textMuted">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cad-accent" />
                <span>
                  Click any view to edit Scale/Style, click any dimension to configure{' '}
                  <strong className="text-cad-text">Tolerances &amp; Inspection Frames</strong>, or double-click the Title Block.
                </span>
              </div>
              <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-2">
                <PropRow label="Active Sheet" value={sheet.name} />
                <PropRow label="Paper Size" value={`${sheet.paper_size} (${sheet.width_mm}×${sheet.height_mm} mm)`} />
                <PropRow
                  label="Projection"
                  value={sheet.projection_standard === 'first_angle' ? 'First-Angle (ISO)' : 'Third-Angle (ANSI)'}
                  highlight
                />
                <PropRow label="HLR Views" value={String(sheet.views.length)} />
                <PropRow label="Dimensions" value={String(sheet.dimensions.length)} />
                <div className="mt-2 flex gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setSheetSetupModalOpen(true)}
                    className="flex-1 rounded border border-cad-border bg-cad-panel py-1 text-[10.5px] font-medium text-cad-text hover:border-cad-accent hover:text-cad-accent"
                  >
                    Sheet Setup
                  </button>
                  <button
                    type="button"
                    onClick={() => setTitleBlockModalOpen(true)}
                    className="flex-1 rounded border border-cad-accent/40 bg-cad-accentSoft py-1 text-[10.5px] font-semibold text-cad-accent"
                  >
                    Title Block
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // Assembly Mode Contextual Inspector
  if (workspaceMode === 'assembly') {
    const selectedInst =
      assembly?.components.find((i) => i.instance_id === selectedInstanceId) ?? null;
    const partGeom = selectedInst ? assembly?.part_geometries[selectedInst.part_id] : null;
    const phys = assembly?.physical_properties;

    return (
      <aside className="flex h-full w-[290px] shrink-0 flex-col border-l border-cad-border bg-cad-panel">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
            Assembly Inspector
          </span>
          <div className="flex items-center gap-1">
            {selectedInst && (
              <button
                type="button"
                onClick={() => setSelectedInstanceId(null)}
                className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              title="Collapse Inspector"
              className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-[11px]">
          {selectedInst ? (
            <>
              <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-semibold text-cad-text">
                    {selectedInst.name}
                  </span>
                  <span className="shrink-0 rounded border border-cad-accent/30 bg-cad-panel px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-cad-accent">
                    {selectedInst.dof_label}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-cad-textMuted">
                  Part: {partGeom?.name ?? selectedInst.part_id}
                </div>
              </div>

              {/* Quick Component Toggles */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void updateAssemblyComponent(selectedInst.instance_id, {
                      grounded: !selectedInst.grounded,
                    })
                  }
                  className={`rounded border py-1 text-[10px] font-semibold transition ${
                    selectedInst.grounded
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                  }`}
                >
                  {selectedInst.grounded ? 'Grounded' : 'Float'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateAssemblyComponent(selectedInst.instance_id, {
                      transparent: !selectedInst.transparent,
                    })
                  }
                  className={`rounded border py-1 text-[10px] font-semibold transition ${
                    selectedInst.transparent
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                  }`}
                >
                  Ghost
                </button>
                <button
                  type="button"
                  onClick={() =>
                    toggleIsolateInstance(
                      isolatedInstanceId === selectedInst.instance_id
                        ? null
                        : selectedInst.instance_id
                    )
                  }
                  className={`rounded border py-1 text-[10px] font-semibold transition ${
                    isolatedInstanceId === selectedInst.instance_id
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                  }`}
                >
                  Isolate
                </button>
              </div>

              {/* Transform & Metadata */}
              <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-1.5">
                <PropRow label="Material" value={selectedInst.material_name || '—'} />
                <PropRow
                  label="Mass (Unit)"
                  value={
                    partGeom
                      ? formatMass(partGeom.mass_properties.mass_g, units)
                      : '—'
                  }
                  highlight
                />
                <PropRow label="Position" value={formatCoords(selectedInst.position, units)} />
                <PropRow
                  label="Remaining DOF"
                  value={selectedInst.grounded ? '0 (Fixed)' : `${selectedInst.dof} DOF`}
                />
              </div>

              {/* Manual Explode Offset Vector */}
              <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-1.5">
                <div className="text-[10.5px] font-semibold text-cad-text">
                  Explode Offset Vector (mm)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                    <label key={axis} className="flex flex-col gap-0.5 text-[9.5px] text-cad-textMuted">
                      {axis}
                      <input
                        type="number"
                        step="5"
                        value={Number(selectedInst.explode_offset[idx].toFixed(1))}
                        onChange={(e) => {
                          const next: [number, number, number] = [
                            selectedInst.explode_offset[0],
                            selectedInst.explode_offset[1],
                            selectedInst.explode_offset[2],
                          ];
                          next[idx] = Number(e.target.value) || 0;
                          void updateAssemblyComponent(selectedInst.instance_id, {
                            explode_offset: next,
                          });
                        }}
                        className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-[10.5px] text-cad-text"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2 rounded-md border border-cad-border bg-cad-surface p-2.5 text-[11px] text-cad-textMuted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cad-accent" />
              <span>
                Select a component to inspect DOF, transform, and Ghost/Isolate options. Use{' '}
                <strong className="text-cad-text">Drag DOF</strong> or{' '}
                <strong className="text-cad-text">Drive</strong> in the Ribbon to test kinematics.
              </span>
            </div>
          )}

          {/* Combined Assembly Physical Properties Summary */}
          {phys && assembly && (
            <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-2 space-y-1">
              <div className="mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-cad-text">
                  <Scale className="h-3.5 w-3.5 text-cad-accent" />
                  Combined Assembly Mass
                </span>
                <span className="font-mono text-[9.5px] text-cad-textSubtle">
                  {assembly.components.filter((i) => !i.suppressed).length} inst.
                </span>
              </div>
              <PropRow label="Total Mass" value={formatMass(phys.mass_g, units)} highlight />
              <PropRow label="Total Volume" value={formatVolume(phys.volume_mm3, units)} />
              <PropRow label="Combined CoM" value={formatCoords(phys.center_of_mass, units)} />
              <div className="mt-2 flex gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPhysicalPropsModalOpen(true)}
                  className="flex-1 rounded border border-cad-border bg-cad-panel py-1 text-[10.5px] font-medium text-cad-text hover:border-cad-accent hover:text-cad-accent"
                >
                  Full iProperties
                </button>
                <button
                  type="button"
                  onClick={() => setBomModalOpen(true)}
                  className="flex-1 rounded border border-cad-accent/40 bg-cad-accentSoft py-1 text-[10.5px] font-semibold text-cad-accent"
                >
                  Open BOM
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // Sketch Mode Contextual Inspector
  if (sketchMode === 'editing' && activeSketch) {
    const dofColor =
      activeSketch.status === 'fully_constrained'
        ? 'text-cad-constrained border-emerald-500/40 bg-emerald-500/10'
        : activeSketch.status === 'conflicting' || activeSketch.status === 'over_constrained'
        ? 'text-red-600 border-red-500/40 bg-red-500/10'
        : 'text-cad-accent border-cad-accent/35 bg-cad-accentSoft';

    const totalProfileArea = activeSketch.profiles.reduce((sum, p) => sum + p.area_mm2, 0);

    return (
      <aside className="flex h-full w-[290px] shrink-0 flex-col border-l border-cad-border bg-cad-panel">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
          <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
            <PenTool className="h-3 w-3 text-cad-accent" />
            Sketch Inspector
          </span>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-[11px]">
          {/* Solver Status Summary */}
          <div className={`rounded-md border p-2.5 ${dofColor}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold">{activeSketch.name}</span>
              <span className="font-mono text-[10px] font-bold uppercase">
                {activeSketch.status === 'fully_constrained'
                  ? 'FULLY CONSTRAINED'
                  : activeSketch.status === 'conflicting'
                  ? 'CONFLICT'
                  : activeSketch.status === 'over_constrained'
                  ? 'OVER-CONSTRAINED'
                  : `${activeSketch.dof} DOF`}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between font-mono text-[10px] opacity-85">
              <span>{activeSketch.entities.length} Entities · {activeSketch.constraints.length} Constraints</span>
              <span>{activeSketch.profiles.length} Loop{activeSketch.profiles.length === 1 ? '' : 's'}</span>
            </div>
            {activeSketch.profiles.length > 0 && (
              <div className="mt-1 font-mono text-[10px] opacity-90">
                Closed Profile Area: {formatArea(totalProfileArea, units)}
              </div>
            )}
          </div>

          {/* Contextual Tool Settings */}
          {sketchTool === 'polygon' && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="font-semibold text-cad-text">Regular Polygon Settings</div>
              <div className="flex items-center justify-between">
                <span className="text-cad-textMuted">Sides (3–64)</span>
                <input
                  type="number"
                  min={3}
                  max={64}
                  value={sketchToolOptions.polygonSides}
                  onChange={(e) =>
                    updateSketchToolOptions({ polygonSides: Math.max(3, Math.min(64, Number(e.target.value) || 6)) })
                  }
                  className="w-16 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
                />
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => updateSketchToolOptions({ polygonInscribed: true })}
                  className={`flex-1 rounded border py-1 text-[10.5px] font-medium ${
                    sketchToolOptions.polygonInscribed
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                      : 'border-cad-border bg-cad-panel text-cad-textMuted'
                  }`}
                >
                  Inscribed
                </button>
                <button
                  type="button"
                  onClick={() => updateSketchToolOptions({ polygonInscribed: false })}
                  className={`flex-1 rounded border py-1 text-[10.5px] font-medium ${
                    !sketchToolOptions.polygonInscribed
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                      : 'border-cad-border bg-cad-panel text-cad-textMuted'
                  }`}
                >
                  Circumscribed
                </button>
              </div>
            </div>
          )}

          {sketchTool === 'fillet_2d' && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="font-semibold text-cad-text">2D Fillet Settings</div>
              <div className="flex items-center justify-between">
                <span className="text-cad-textMuted">Fillet Radius (mm)</span>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  value={sketchToolOptions.filletRadius}
                  onChange={(e) => updateSketchToolOptions({ filletRadius: Math.max(0.5, Number(e.target.value) || 2) })}
                  className="w-20 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
                />
              </div>
            </div>
          )}

          {sketchTool === 'offset' && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="font-semibold text-cad-text">Offset Settings</div>
              <div className="flex items-center justify-between">
                <span className="text-cad-textMuted">Distance (mm)</span>
                <input
                  type="number"
                  step="0.5"
                  value={sketchToolOptions.offsetDistance}
                  onChange={(e) => updateSketchToolOptions({ offsetDistance: Number(e.target.value) || 0 })}
                  className="w-20 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
                />
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSketchToolOptions({ offsetDistance: -sketchToolOptions.offsetDistance })}
                  className="flex-1 rounded border border-cad-border bg-cad-panel py-1 text-[10.5px] font-medium text-cad-textMuted hover:text-cad-text"
                >
                  Flip Side
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (sketchSelectedEntityIds.length === 0) {
                      showToast('Select sketch entities (or click one in viewport) to offset.');
                      return;
                    }
                    const created = offsetSelectedEntities(
                      activeSketch.entities,
                      sketchSelectedEntityIds,
                      sketchToolOptions.offsetDistance
                    );
                    if (created.length > 0) {
                      void mutateActiveSketch((doc) => ({
                        entities: [...doc.entities, ...created],
                        constraints: doc.constraints,
                      }));
                    }
                  }}
                  className="flex-1 rounded bg-cad-accent py-1 text-[10.5px] font-semibold text-white hover:brightness-110"
                >
                  Apply Offset
                </button>
              </div>
            </div>
          )}

          {sketchTool === 'pattern_linear' && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="font-semibold text-cad-text">Linear Sketch Pattern</div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Count X
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={sketchToolOptions.patternCountX}
                    onChange={(e) => updateSketchToolOptions({ patternCountX: Math.max(1, Number(e.target.value) || 1) })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Spacing X (mm)
                  <input
                    type="number"
                    step="1"
                    value={sketchToolOptions.patternSpacingX}
                    onChange={(e) => updateSketchToolOptions({ patternSpacingX: Number(e.target.value) || 0 })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Count Y
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={sketchToolOptions.patternCountY}
                    onChange={(e) => updateSketchToolOptions({ patternCountY: Math.max(1, Number(e.target.value) || 1) })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Spacing Y (mm)
                  <input
                    type="number"
                    step="1"
                    value={sketchToolOptions.patternSpacingY}
                    onChange={(e) => updateSketchToolOptions({ patternSpacingY: Number(e.target.value) || 0 })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => void applyLinearPatternToSelection()}
                className="w-full rounded bg-cad-accent py-1.5 text-[11px] font-semibold text-white hover:brightness-110"
              >
                Apply Linear Pattern ({sketchSelectedEntityIds.length} sel.)
              </button>
            </div>
          )}

          {sketchTool === 'pattern_circular' && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="font-semibold text-cad-text">Circular Sketch Pattern (Origin)</div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Instances
                  <input
                    type="number"
                    min={2}
                    max={36}
                    value={sketchToolOptions.circularCount}
                    onChange={(e) => updateSketchToolOptions({ circularCount: Math.max(2, Number(e.target.value) || 2) })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                  Total Angle (°)
                  <input
                    type="number"
                    step="15"
                    min={15}
                    max={360}
                    value={sketchToolOptions.circularAngleDeg}
                    onChange={(e) => updateSketchToolOptions({ circularAngleDeg: Number(e.target.value) || 360 })}
                    className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-cad-text"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => void applyCircularPatternToSelection()}
                className="w-full rounded bg-cad-accent py-1.5 text-[11px] font-semibold text-white hover:brightness-110"
              >
                Apply Circular Pattern ({sketchSelectedEntityIds.length} sel.)
              </button>
            </div>
          )}

          {/* Selected Sketch Entities Quick Actions */}
          {sketchSelectedEntityIds.length > 0 && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cad-text">
                  Selected ({sketchSelectedEntityIds.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleConstructionOnSelection()}
                    className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                    title="Toggle Construction (X)"
                  >
                    Const (X)
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteSelectedSketchEntities()}
                    className="rounded border border-red-500/40 bg-red-500/10 p-1 text-red-600"
                    title="Delete Selected (Del)"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {sketchSelectedEntityIds.map((eid) => {
                  const ent = activeSketch.entities.find((e) => e.id === eid);
                  const st = activeSketch.entity_status?.[eid] ?? 'under';
                  return (
                    <span
                      key={eid}
                      className="rounded border border-cad-border bg-cad-panel px-1.5 py-0.5 font-mono text-[10px] text-cad-text"
                    >
                      {ent?.type.toUpperCase()} {eid} · {st}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Constraints & Dimensions List */}
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
              Constraints &amp; Dimensions ({activeSketch.constraints.length})
            </div>
            {activeSketch.constraints.length === 0 ? (
              <div className="rounded border border-dashed border-cad-border p-2.5 text-center text-[10.5px] text-cad-textSubtle">
                Draw geometry or press <kbd className="rounded border border-cad-border px-1 font-mono">D</kbd> to add driving dimensions.
              </div>
            ) : (
              <div className="space-y-1 max-h-[260px] overflow-y-auto pr-0.5">
                {activeSketch.constraints.map((c) => {
                  const isConflict = activeSketch.conflicting_constraint_ids.includes(c.id);
                  const isDim = isDimensionConstraint(c.type);
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between rounded border px-2 py-1 ${
                        isConflict
                          ? 'border-red-500/60 bg-red-500/10 text-red-700 dark:text-red-300'
                          : 'border-cad-border bg-cad-surface text-cad-text'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => isDim && setSketchEditingConstraintId(c.id)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span className="flex h-4 w-5 shrink-0 items-center justify-center rounded bg-cad-panel font-mono text-[9.5px] font-bold text-cad-accent border border-cad-border">
                          {CONSTRAINT_GLYPH[c.type]}
                        </span>
                        <span className="truncate font-medium capitalize">
                          {c.type.replace('_', ' ')}
                        </span>
                        {isDim && (
                          <span className="ml-auto font-mono text-[10px] text-cad-accent">
                            {c.expression ? c.expression : c.value?.toFixed(2)}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteConstraintById(c.id)}
                        title="Delete Constraint"
                        className="ml-1.5 rounded p-0.5 text-cad-textSubtle hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  }

  const singleResolved =
    selectedEntities.length === 1 ? lookupEntity(part, selectedEntities[0]) : null;
  const pairMeasure =
    selectedEntities.length === 2
      ? computePairMeasurement(part, selectedEntities[0], selectedEntities[1])
      : null;

  return (
    <aside className="flex h-full w-[290px] shrink-0 flex-col border-l border-cad-border bg-cad-panel">
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
          Inspector
        </span>
        <div className="flex items-center gap-1">
          {selectedEntities.length > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              title="Clear Selection (Esc)"
              className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            title="Collapse Inspector"
            className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {selectedEntities.length === 0 && part?.bodies[0] && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-md border border-cad-border bg-cad-surface p-2.5 text-[11px] text-cad-textMuted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cad-accent" />
              <span>
                Click any B-Rep face or edge in the viewport to inspect exact OpenCASCADE
                analytical geometry. Hold <kbd className="rounded border border-cad-borderStrong bg-cad-panel px-1 font-mono text-[10px]">Shift</kbd> to measure between two entities.
              </span>
            </div>
            <BodyMassSummary body={part.bodies[0]} units={units} />
          </div>
        )}

        {singleResolved?.kind === 'face' && (
          <FaceDetails meta={singleResolved.meta} units={units} />
        )}

        {singleResolved?.kind === 'edge' && (
          <EdgeDetails meta={singleResolved.meta} units={units} />
        )}

        {singleResolved?.kind === 'vertex' && (
          <div className="space-y-3">
            <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-cad-text">
                <Crosshair className="h-3.5 w-3.5 text-cad-accent" />
                Vertex {singleResolved.data.vertex_id}
              </span>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-1">
              <PropRow label="Entity ID" value={singleResolved.data.vertex_id} />
              <PropRow
                label="Coordinates"
                value={formatCoords(singleResolved.data.position, units)}
                highlight
              />
            </div>
          </div>
        )}

        {singleResolved?.kind === 'origin' && (
          <div className="space-y-3">
            <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
              <div className="text-[12px] font-semibold text-cad-text">
                {ORIGIN_INFO[singleResolved.id].title}
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] text-cad-textMuted">
                {ORIGIN_INFO[singleResolved.id].subtitle} · {ORIGIN_INFO[singleResolved.id].eq}
              </div>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-1">
              <PropRow label="Equation" value={ORIGIN_INFO[singleResolved.id].eq} highlight />
              <PropRow
                label="Origin"
                value={formatCoords(ORIGIN_INFO[singleResolved.id].point, units)}
              />
              {ORIGIN_INFO[singleResolved.id].normal && (
                <PropRow
                  label="Normal"
                  value={formatVec(ORIGIN_INFO[singleResolved.id].normal)}
                />
              )}
              {ORIGIN_INFO[singleResolved.id].axis && (
                <PropRow
                  label="Direction"
                  value={formatVec(ORIGIN_INFO[singleResolved.id].axis)}
                />
              )}
            </div>
          </div>
        )}

        {singleResolved?.kind === 'body' && (
          <BodyMassSummary body={singleResolved.body} units={units} />
        )}

        {selectedEntities.length > 1 && (
          <div className="space-y-3">
            <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-cad-text">
                  Multi-Selection ({selectedEntities.length})
                </span>
                <span className="font-mono text-[10px] font-semibold text-cad-accent">
                  ANALYTICAL
                </span>
              </div>
            </div>

            {pairMeasure && (
              <div className="rounded-md border border-cad-border bg-cad-surface px-2.5 py-2">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-cad-text">
                  <Ruler className="h-3.5 w-3.5 text-cad-accent" />
                  <span>Pair Measurement</span>
                </div>
                {pairMeasure.parallelPlaneDist != null && (
                  <PropRow
                    label="Normal Offset"
                    value={formatLength(pairMeasure.parallelPlaneDist, units)}
                    highlight
                  />
                )}
                {pairMeasure.centerDist != null && (
                  <PropRow
                    label="Center / Origin Dist."
                    value={formatLength(pairMeasure.centerDist, units)}
                    highlight={pairMeasure.parallelPlaneDist == null}
                  />
                )}
                {pairMeasure.angleDeg != null && (
                  <PropRow label="Angle Between Axes" value={`${pairMeasure.angleDeg.toFixed(2)}°`} />
                )}
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                Selected Entities
              </div>
              {selectedEntities.map((ent) => {
                const res = lookupEntity(part, ent);
                let label: string = ent.id;
                let sub: string = ent.kind;
                if (res?.kind === 'face') {
                  label = surfaceTitle(res.meta);
                  sub =
                    res.meta.radius != null
                      ? `Ø ${formatLength(res.meta.radius * 2, units)}`
                      : `Area ${formatArea(res.meta.area, units)}`;
                } else if (res?.kind === 'edge') {
                  label = curveTitle(res.meta);
                  sub =
                    res.meta.radius != null
                      ? `R ${formatLength(res.meta.radius, units)}`
                      : `L ${formatLength(res.meta.length, units)}`;
                } else if (res?.kind === 'origin') {
                  label = ORIGIN_INFO[res.id].title;
                  sub = ORIGIN_INFO[res.id].eq;
                }
                return (
                  <div
                    key={entityKey(ent)}
                    className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-2 py-1.5"
                  >
                    <span className="text-[11px] font-medium text-cad-text">{label}</span>
                    <span className="font-mono-num text-[10px] text-cad-accent">{sub}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
