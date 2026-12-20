import React from 'react';
import {
  AlertTriangle,
  Check,
  GitMerge,
  Loader2,
  X,
} from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import { ISO_METRIC_HOLES, type TopologyRef } from '../../types/features';

const FieldRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-[11px] font-medium text-cad-textMuted">{label}</span>
    <div className="flex items-center gap-1.5">{children}</div>
  </div>
);

const ExprInput: React.FC<{
  value: unknown;
  onChange: (val: string | number) => void;
  placeholder?: string;
  width?: string;
}> = ({ value, onChange, placeholder, width = 'w-28' }) => (
  <input
    type="text"
    value={value == null ? '' : String(value)}
    onChange={(e) => {
      const raw = e.target.value;
      const num = Number(raw);
      if (raw.trim() !== '' && !Number.isNaN(num) && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw.trim())) {
        onChange(num);
      } else {
        onChange(raw);
      }
    }}
    placeholder={placeholder}
    className={`${width} rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-[11px] text-cad-text outline-none transition focus:border-cad-accent`}
  />
);

const SelectInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  width?: string;
}> = ({ value, onChange, options, width = 'w-36' }) => (
  <select
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className={`${width} rounded border border-cad-border bg-cad-surface px-2 py-1 text-[11px] text-cad-text outline-none focus:border-cad-accent`}
  >
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

export const FeatureDialog: React.FC = () => {
  const dlg = useCadStore((s) => s.activeFeatureDialog);
  const part = useCadStore((s) => s.part);
  const featurePreview = useCadStore((s) => s.featurePreview);
  const previewLoading = useCadStore((s) => s.previewLoading);
  const rebuilding = useCadStore((s) => s.rebuilding);

  const updateParams = useCadStore((s) => s.updateFeatureDialogParams);
  const setDialogName = useCadStore((s) => s.setFeatureDialogName);
  const closeDialog = useCadStore((s) => s.closeFeatureDialog);
  const commitDialog = useCadStore((s) => s.commitFeatureDialog);
  const expandTangentLoop = useCadStore((s) => s.expandTangentLoopInDialog);

  if (!dlg || !part) return null;

  const p = dlg.params;
  const ft = dlg.featureType;

  const title = ft
    .replace('_3d', '')
    .replace('_', ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());

  const sketchOptions = part.sketches.map((s) => ({
    value: s.id,
    label: `${s.name} (${s.profiles.length} loop${s.profiles.length === 1 ? '' : 's'})`,
  }));

  const bodyOptions = part.bodies.map((b) => ({ value: b.body_id, label: `${b.name} (${b.body_id})` }));
  const opOptions = [
    { value: 'join', label: 'Join (Add)' },
    { value: 'cut', label: 'Cut (Subtract)' },
    { value: 'intersect', label: 'Intersect' },
    { value: 'new_solid', label: 'New Solid' },
  ];

  const planeRefOptions = [
    { value: 'origin:PLANE_XY', label: 'XY Origin Plane' },
    { value: 'origin:PLANE_XZ', label: 'XZ Origin Plane' },
    { value: 'origin:PLANE_YZ', label: 'YZ Origin Plane' },
    ...part.work_planes.map((wp) => ({ value: `work_plane:${wp.id}`, label: wp.name })),
  ];

  const axisRefOptions = [
    { value: 'origin:AXIS_X', label: 'X Origin Axis' },
    { value: 'origin:AXIS_Y', label: 'Y Origin Axis' },
    { value: 'origin:AXIS_Z', label: 'Z Origin Axis' },
    ...part.work_axes.map((wa) => ({ value: `work_axis:${wa.id}`, label: wa.name })),
  ];

  const refToKey = (r: unknown, fallback: string) => {
    const ref = r as TopologyRef | undefined;
    if (!ref) return fallback;
    return `${ref.kind}:${ref.entity_id}`;
  };

  const keyToRef = (key: string): TopologyRef => {
    const [kind, ...rest] = key.split(':');
    return { kind: kind as TopologyRef['kind'], entity_id: rest.join(':') };
  };

  const edgeRefs = (p.edge_refs as TopologyRef[] | undefined) ?? [];
  const faceRefs = (p.face_refs as TopologyRef[] | undefined) ?? [];

  const applyIsoPreset = (presetKey: string, fitVal?: string) => {
    const fit = fitVal ?? String(p.fit ?? 'clearance');
    const spec = ISO_METRIC_HOLES[presetKey];
    if (!spec) {
      updateParams({ iso_preset: 'Custom', fit });
      return;
    }
    updateParams({
      iso_preset: presetKey,
      fit,
      diameter: fit === 'tap' ? spec.tap : spec.clearance,
      cbore_diameter: spec.cbore_dia,
      cbore_depth: spec.cbore_depth,
      csk_diameter: spec.csk_dia,
      csk_angle_deg: spec.csk_angle,
    });
  };

  return (
    <div className="pointer-events-auto absolute left-3.5 top-3.5 z-30 flex max-h-[calc(100%-28px)] w-[308px] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel/96 shadow-2xl backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-cad-accent" />
          <span className="text-[12px] font-semibold text-cad-text">
            {dlg.mode === 'edit' ? `Edit ${title}` : title}
          </span>
          {previewLoading && <Loader2 className="h-3 w-3 animate-spin text-cad-accent" />}
        </div>
        <button
          type="button"
          onClick={closeDialog}
          title="Cancel (Esc)"
          className="rounded p-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Body Controls */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5 text-[11px]">
        <FieldRow label="Feature Name">
          <input
            type="text"
            value={dlg.name}
            onChange={(e) => setDialogName(e.target.value)}
            placeholder={`Auto (${title})`}
            className="w-36 rounded border border-cad-border bg-cad-surface px-2 py-1 text-[11px] text-cad-text outline-none focus:border-cad-accent"
          />
        </FieldRow>

        {/* EXTRUDE */}
        {ft === 'extrude' && (
          <>
            <FieldRow label="Profile Sketch">
              <SelectInput
                value={String(p.sketch_id ?? '')}
                onChange={(v) => updateParams({ sketch_id: v })}
                options={sketchOptions.length ? sketchOptions : [{ value: '', label: 'Create a 2D Sketch first' }]}
              />
            </FieldRow>
            <FieldRow label="Operation">
              <SelectInput
                value={String(p.operation ?? 'join')}
                onChange={(v) => updateParams({ operation: v })}
                options={opOptions}
              />
            </FieldRow>
            <FieldRow label="Extent">
              <SelectInput
                value={String(p.extent_type ?? 'distance')}
                onChange={(v) => updateParams({ extent_type: v })}
                options={[
                  { value: 'distance', label: 'Distance' },
                  { value: 'symmetric', label: 'Symmetric' },
                  { value: 'two_sided', label: 'Two-Sided' },
                  { value: 'through_all', label: 'Through All' },
                  { value: 'to_face', label: 'To Face (click 3D)' },
                ]}
              />
            </FieldRow>
            {p.extent_type !== 'through_all' && p.extent_type !== 'to_face' && (
              <FieldRow label={p.extent_type === 'two_sided' ? 'Distance 1' : 'Distance'}>
                <ExprInput value={p.distance} onChange={(v) => updateParams({ distance: v })} placeholder="20" />
                <button
                  type="button"
                  onClick={() => updateParams({ direction: Number(p.direction ?? 1) >= 0 ? -1 : 1 })}
                  className="rounded border border-cad-border bg-cad-surface px-1.5 py-1 text-[10px] font-semibold text-cad-text hover:border-cad-accent"
                  title="Flip Extrude Direction"
                >
                  Flip
                </button>
              </FieldRow>
            )}
            {p.extent_type === 'two_sided' && (
              <FieldRow label="Distance 2">
                <ExprInput value={p.distance_2} onChange={(v) => updateParams({ distance_2: v })} placeholder="10" />
              </FieldRow>
            )}
            {p.extent_type === 'to_face' && (
              <div className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-[10px] text-cad-textMuted">
                Target Face: {(p.to_face_ref as TopologyRef | undefined)?.entity_id ?? 'Click a planar face in 3D'}
              </div>
            )}
            <FieldRow label="Taper Angle (°)">
              <ExprInput value={p.taper_angle_deg} onChange={(v) => updateParams({ taper_angle_deg: v })} placeholder="0" />
            </FieldRow>
            <div className="text-[10px] text-cad-textSubtle">
              Tip: Drag the amber 3D arrow handle directly in the viewport!
            </div>
          </>
        )}

        {/* REVOLVE */}
        {ft === 'revolve' && (
          <>
            <FieldRow label="Profile Sketch">
              <SelectInput
                value={String(p.sketch_id ?? '')}
                onChange={(v) => updateParams({ sketch_id: v })}
                options={sketchOptions.length ? sketchOptions : [{ value: '', label: 'Create a 2D Sketch first' }]}
              />
            </FieldRow>
            <FieldRow label="Axis">
              <SelectInput
                value={refToKey(p.axis_ref, 'origin:AXIS_Z')}
                onChange={(v) => updateParams({ axis_ref: keyToRef(v) })}
                options={[
                  ...axisRefOptions,
                  ...((part.sketches.find((s) => s.id === p.sketch_id)?.entities ?? [])
                    .filter((e) => e.type === 'line')
                    .map((e) => ({
                      value: `sketch_entity:${e.id}`,
                      label: `Sketch Line ${e.id}${e.construction ? ' (CL)' : ''}`,
                    }))),
                ]}
              />
            </FieldRow>
            <FieldRow label="Angle (°)">
              <ExprInput value={p.angle_deg} onChange={(v) => updateParams({ angle_deg: v })} placeholder="360" />
            </FieldRow>
            <FieldRow label="Operation">
              <SelectInput value={String(p.operation ?? 'join')} onChange={(v) => updateParams({ operation: v })} options={opOptions} />
            </FieldRow>
          </>
        )}

        {/* SWEEP */}
        {ft === 'sweep' && (
          <>
            <FieldRow label="Profile Sketch">
              <SelectInput value={String(p.profile_sketch_id ?? '')} onChange={(v) => updateParams({ profile_sketch_id: v })} options={sketchOptions} />
            </FieldRow>
            <FieldRow label="Path Sketch">
              <SelectInput value={String(p.path_sketch_id ?? '')} onChange={(v) => updateParams({ path_sketch_id: v })} options={sketchOptions} />
            </FieldRow>
            <FieldRow label="Operation">
              <SelectInput value={String(p.operation ?? 'join')} onChange={(v) => updateParams({ operation: v })} options={opOptions} />
            </FieldRow>
          </>
        )}

        {/* LOFT */}
        {ft === 'loft' && (
          <>
            <div className="space-y-1">
              <div className="text-[10.5px] font-medium text-cad-textMuted">Select 2+ Ordered Profile Sketches:</div>
              <div className="max-h-28 space-y-1 overflow-y-auto rounded border border-cad-border bg-cad-surface p-1.5">
                {part.sketches.map((sk) => {
                  const chosen = ((p.sketch_ids as string[] | undefined) ?? []).includes(sk.id);
                  return (
                    <label key={sk.id} className="flex items-center gap-2 text-[11px] text-cad-text">
                      <input
                        type="checkbox"
                        checked={chosen}
                        onChange={() => {
                          const prev = (p.sketch_ids as string[] | undefined) ?? [];
                          const next = chosen ? prev.filter((id) => id !== sk.id) : [...prev, sk.id];
                          updateParams({ sketch_ids: next });
                        }}
                      />
                      <span>{sk.name} ({sk.plane.name})</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <FieldRow label="Ruled Surface">
              <input type="checkbox" checked={Boolean(p.ruled)} onChange={(e) => updateParams({ ruled: e.target.checked })} />
            </FieldRow>
            <FieldRow label="Operation">
              <SelectInput value={String(p.operation ?? 'join')} onChange={(v) => updateParams({ operation: v })} options={opOptions} />
            </FieldRow>
          </>
        )}

        {/* RIB */}
        {ft === 'rib' && (
          <>
            <FieldRow label="Sketch">
              <SelectInput value={String(p.sketch_id ?? '')} onChange={(v) => updateParams({ sketch_id: v })} options={sketchOptions} />
            </FieldRow>
            <FieldRow label="Wall Thickness">
              <ExprInput value={p.thickness} onChange={(v) => updateParams({ thickness: v })} placeholder="4" />
            </FieldRow>
            <FieldRow label="Extrude Depth">
              <ExprInput value={p.depth} onChange={(v) => updateParams({ depth: v })} placeholder="20" />
            </FieldRow>
          </>
        )}

        {/* FILLET */}
        {ft === 'fillet' && (
          <>
            <FieldRow label="Radius (mm)">
              <ExprInput value={p.radius} onChange={(v) => updateParams({ radius: v })} placeholder="3" />
            </FieldRow>
            <div className="space-y-1.5 rounded border border-cad-border bg-cad-surface p-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-cad-text">Edges ({edgeRefs.length})</span>
                <button
                  type="button"
                  onClick={() => void expandTangentLoop()}
                  className="flex items-center gap-1 rounded border border-cad-accent/40 bg-cad-accentSoft px-2 py-0.5 text-[10px] font-semibold text-cad-accent hover:brightness-110"
                >
                  <GitMerge className="h-3 w-3" />
                  Select Tangent Loop
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {edgeRefs.length === 0 ? (
                  <span className="text-[10px] text-cad-textSubtle">Click edges directly on the 3D solid…</span>
                ) : (
                  edgeRefs.map((er) => (
                    <span key={er.entity_id} className="rounded bg-cad-panel px-1.5 py-0.5 font-mono text-[10px] border border-cad-border">
                      {er.entity_id}
                    </span>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        {/* CHAMFER */}
        {ft === 'chamfer' && (
          <>
            <FieldRow label="Mode">
              <SelectInput
                value={String(p.mode ?? 'equal')}
                onChange={(v) => updateParams({ mode: v })}
                options={[
                  { value: 'equal', label: 'Equal Distance' },
                  { value: 'two_distances', label: 'Two Distances' },
                  { value: 'distance_angle', label: 'Distance & Angle' },
                ]}
              />
            </FieldRow>
            <FieldRow label={p.mode === 'two_distances' ? 'Distance 1' : 'Distance'}>
              <ExprInput value={p.distance} onChange={(v) => updateParams({ distance: v })} placeholder="2" />
            </FieldRow>
            {p.mode === 'two_distances' && (
              <FieldRow label="Distance 2">
                <ExprInput value={p.distance_2} onChange={(v) => updateParams({ distance_2: v })} placeholder="3" />
              </FieldRow>
            )}
            {p.mode === 'distance_angle' && (
              <FieldRow label="Angle (°)">
                <ExprInput value={p.angle_deg} onChange={(v) => updateParams({ angle_deg: v })} placeholder="45" />
              </FieldRow>
            )}
            <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
              Edges ({edgeRefs.length}):{' '}
              <span className="font-mono text-cad-textMuted">
                {edgeRefs.length ? edgeRefs.map((e) => e.entity_id).join(', ') : 'Click 3D edges…'}
              </span>
            </div>
          </>
        )}

        {/* SHELL */}
        {ft === 'shell' && (
          <>
            <FieldRow label="Wall Thickness">
              <ExprInput value={p.thickness} onChange={(v) => updateParams({ thickness: v })} placeholder="2.5" />
            </FieldRow>
            <FieldRow label="Direction">
              <SelectInput
                value={String(p.direction ?? 'inward')}
                onChange={(v) => updateParams({ direction: v })}
                options={[
                  { value: 'inward', label: 'Inward' },
                  { value: 'outward', label: 'Outward' },
                ]}
              />
            </FieldRow>
            <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
              Open Faces ({faceRefs.length}):{' '}
              <span className="font-mono text-cad-textMuted">
                {faceRefs.length ? faceRefs.map((f) => f.entity_id).join(', ') : 'Click face(s) to remove…'}
              </span>
            </div>
          </>
        )}

        {/* DRAFT */}
        {ft === 'draft' && (
          <>
            <FieldRow label="Pull Direction">
              <SelectInput
                value={refToKey(p.pull_ref, 'origin:PLANE_XY')}
                onChange={(v) => updateParams({ pull_ref: keyToRef(v) })}
                options={planeRefOptions}
              />
            </FieldRow>
            <FieldRow label="Draft Angle (°)">
              <ExprInput value={p.angle_deg} onChange={(v) => updateParams({ angle_deg: v })} placeholder="3" />
            </FieldRow>
            <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
              Draft Faces ({faceRefs.length}):{' '}
              <span className="font-mono text-cad-textMuted">
                {faceRefs.length ? faceRefs.map((f) => f.entity_id).join(', ') : 'Click side faces in 3D…'}
              </span>
            </div>
          </>
        )}

        {/* HOLE WIZARD */}
        {ft === 'hole' && (
          <>
            <FieldRow label="Hole Type">
              <SelectInput
                value={String(p.hole_type ?? 'simple')}
                onChange={(v) => updateParams({ hole_type: v })}
                options={[
                  { value: 'simple', label: 'Simple' },
                  { value: 'counterbore', label: 'Counterbore (SHCS)' },
                  { value: 'countersink', label: 'Countersink (90°)' },
                ]}
              />
            </FieldRow>
            <FieldRow label="ISO Metric">
              <SelectInput
                value={String(p.iso_preset ?? 'M6')}
                onChange={(v) => applyIsoPreset(v)}
                options={[
                  { value: 'Custom', label: 'Custom' },
                  ...Object.keys(ISO_METRIC_HOLES).map((k) => ({ value: k, label: `ISO ${k}` })),
                ]}
              />
            </FieldRow>
            {p.iso_preset !== 'Custom' && (
              <FieldRow label="Fit Class">
                <SelectInput
                  value={String(p.fit ?? 'clearance')}
                  onChange={(v) => applyIsoPreset(String(p.iso_preset), v)}
                  options={[
                    { value: 'clearance', label: 'Clearance (ISO 273)' },
                    { value: 'tap', label: 'Tap Drill (ISO 68-1)' },
                  ]}
                />
              </FieldRow>
            )}
            <FieldRow label="Placement">
              <SelectInput
                value={String(p.placement_mode ?? 'sketch_points')}
                onChange={(v) => updateParams({ placement_mode: v })}
                options={[
                  { value: 'sketch_points', label: 'Sketch Points' },
                  { value: 'concentric_edge', label: 'Concentric Edge' },
                  { value: 'face_point', label: 'Planar Face Center' },
                ]}
              />
            </FieldRow>
            {p.placement_mode === 'sketch_points' && (
              <FieldRow label="Point Sketch">
                <SelectInput value={String(p.sketch_id ?? '')} onChange={(v) => updateParams({ sketch_id: v })} options={sketchOptions} />
              </FieldRow>
            )}
            <FieldRow label="Diameter (Ø)">
              <ExprInput value={p.diameter} onChange={(v) => updateParams({ diameter: v, iso_preset: 'Custom' })} />
            </FieldRow>
            {p.hole_type === 'counterbore' && (
              <>
                <FieldRow label="C-Bore Ø">
                  <ExprInput value={p.cbore_diameter} onChange={(v) => updateParams({ cbore_diameter: v })} />
                </FieldRow>
                <FieldRow label="C-Bore Depth">
                  <ExprInput value={p.cbore_depth} onChange={(v) => updateParams({ cbore_depth: v })} />
                </FieldRow>
              </>
            )}
            {p.hole_type === 'countersink' && (
              <>
                <FieldRow label="CSK Ø">
                  <ExprInput value={p.csk_diameter} onChange={(v) => updateParams({ csk_diameter: v })} />
                </FieldRow>
                <FieldRow label="CSK Angle (°)">
                  <ExprInput value={p.csk_angle_deg} onChange={(v) => updateParams({ csk_angle_deg: v })} />
                </FieldRow>
              </>
            )}
            <FieldRow label="Termination">
              <SelectInput
                value={String(p.depth_mode ?? 'through_all')}
                onChange={(v) => updateParams({ depth_mode: v })}
                options={[
                  { value: 'through_all', label: 'Through All' },
                  { value: 'blind', label: 'Blind' },
                ]}
              />
            </FieldRow>
            {p.depth_mode === 'blind' && (
              <>
                <FieldRow label="Blind Depth">
                  <ExprInput value={p.depth} onChange={(v) => updateParams({ depth: v })} />
                </FieldRow>
                <FieldRow label="Drill Tip">
                  <SelectInput
                    value={String(p.drill_point ?? 'flat')}
                    onChange={(v) => updateParams({ drill_point: v })}
                    options={[
                      { value: 'flat', label: 'Flat Bottom' },
                      { value: '118_deg', label: '118° Drill Point' },
                    ]}
                  />
                </FieldRow>
              </>
            )}
          </>
        )}

        {/* LINEAR PATTERN */}
        {ft === 'pattern_linear' && (
          <>
            <FieldRow label="Target Body">
              <SelectInput value={String(p.target_id ?? 'B0')} onChange={(v) => updateParams({ target_kind: 'body', target_id: v })} options={bodyOptions} />
            </FieldRow>
            <FieldRow label="Direction 1">
              <SelectInput value={refToKey(p.dir1_ref, 'origin:AXIS_X')} onChange={(v) => updateParams({ dir1_ref: keyToRef(v) })} options={axisRefOptions} />
            </FieldRow>
            <FieldRow label="Count 1 / Spacing">
              <ExprInput width="w-12" value={p.count_1} onChange={(v) => updateParams({ count_1: v })} />
              <ExprInput width="w-20" value={p.spacing_1} onChange={(v) => updateParams({ spacing_1: v })} />
            </FieldRow>
            <FieldRow label="Direction 2">
              <SelectInput value={refToKey(p.dir2_ref, 'origin:AXIS_Y')} onChange={(v) => updateParams({ dir2_ref: keyToRef(v) })} options={axisRefOptions} />
            </FieldRow>
            <FieldRow label="Count 2 / Spacing">
              <ExprInput width="w-12" value={p.count_2} onChange={(v) => updateParams({ count_2: v })} />
              <ExprInput width="w-20" value={p.spacing_2} onChange={(v) => updateParams({ spacing_2: v })} />
            </FieldRow>
          </>
        )}

        {/* CIRCULAR PATTERN */}
        {ft === 'pattern_circular' && (
          <>
            <FieldRow label="Target Body">
              <SelectInput value={String(p.target_id ?? 'B0')} onChange={(v) => updateParams({ target_kind: 'body', target_id: v })} options={bodyOptions} />
            </FieldRow>
            <FieldRow label="Axis">
              <SelectInput value={refToKey(p.axis_ref, 'origin:AXIS_Z')} onChange={(v) => updateParams({ axis_ref: keyToRef(v) })} options={axisRefOptions} />
            </FieldRow>
            <FieldRow label="Count">
              <ExprInput value={p.count} onChange={(v) => updateParams({ count: v })} />
            </FieldRow>
            <FieldRow label="Angle (°)">
              <ExprInput value={p.angle_deg} onChange={(v) => updateParams({ angle_deg: v })} />
            </FieldRow>
            <FieldRow label="Equal Spacing">
              <input type="checkbox" checked={Boolean(p.equal_spacing)} onChange={(e) => updateParams({ equal_spacing: e.target.checked })} />
            </FieldRow>
          </>
        )}

        {/* MIRROR 3D */}
        {ft === 'mirror_3d' && (
          <>
            <FieldRow label="Target Body">
              <SelectInput value={String(p.target_id ?? 'B0')} onChange={(v) => updateParams({ target_kind: 'body', target_id: v })} options={bodyOptions} />
            </FieldRow>
            <FieldRow label="Mirror Plane">
              <SelectInput value={refToKey(p.plane_ref, 'origin:PLANE_YZ')} onChange={(v) => updateParams({ plane_ref: keyToRef(v) })} options={planeRefOptions} />
            </FieldRow>
            <FieldRow label="Join Result">
              <input type="checkbox" checked={Boolean(p.join_result)} onChange={(e) => updateParams({ join_result: e.target.checked })} />
            </FieldRow>
          </>
        )}

        {/* BOOLEAN COMBINE */}
        {ft === 'combine' && (
          <>
            <FieldRow label="Operation">
              <SelectInput
                value={String(p.operation ?? 'join')}
                onChange={(v) => updateParams({ operation: v })}
                options={[
                  { value: 'join', label: 'Join' },
                  { value: 'cut', label: 'Cut' },
                  { value: 'intersect', label: 'Intersect' },
                ]}
              />
            </FieldRow>
            <FieldRow label="Base Body">
              <SelectInput value={String(p.base_body_id ?? 'B0')} onChange={(v) => updateParams({ base_body_id: v })} options={bodyOptions} />
            </FieldRow>
            <FieldRow label="Tool Body">
              <SelectInput
                value={((p.tool_body_ids as string[] | undefined) ?? [])[0] ?? ''}
                onChange={(v) => updateParams({ tool_body_ids: v ? [v] : [] })}
                options={bodyOptions.filter((b) => b.value !== p.base_body_id)}
              />
            </FieldRow>
            <FieldRow label="Keep Tool Bodies">
              <input type="checkbox" checked={Boolean(p.keep_tools)} onChange={(e) => updateParams({ keep_tools: e.target.checked })} />
            </FieldRow>
          </>
        )}

        {/* WORK PLANE */}
        {ft === 'work_plane' && (
          <>
            <FieldRow label="Mode">
              <SelectInput
                value={String(p.mode ?? 'offset')}
                onChange={(v) => updateParams({ mode: v })}
                options={[
                  { value: 'offset', label: 'Offset from Plane/Face' },
                  { value: 'angle', label: 'Angle Around Axis' },
                  { value: 'midplane', label: 'Midplane (2 Faces)' },
                  { value: 'three_points', label: 'Through 3 Points' },
                ]}
              />
            </FieldRow>
            {p.mode !== 'three_points' && (
              <FieldRow label="Base Plane">
                <SelectInput
                  value={refToKey(p.base_ref, 'origin:PLANE_XY')}
                  onChange={(v) => updateParams({ base_ref: keyToRef(v) })}
                  options={[
                    ...planeRefOptions,
                    ...((p.base_ref as TopologyRef | undefined)?.kind === 'face'
                      ? [{ value: refToKey(p.base_ref, ''), label: `Face ${(p.base_ref as TopologyRef).entity_id}` }]
                      : []),
                  ]}
                />
              </FieldRow>
            )}
            {p.mode === 'offset' && (
              <FieldRow label="Offset (mm)">
                <ExprInput value={p.offset} onChange={(v) => updateParams({ offset: v })} placeholder="25" />
              </FieldRow>
            )}
            {p.mode === 'angle' && (
              <>
                <FieldRow label="Axis">
                  <SelectInput value={refToKey(p.axis_ref, 'origin:AXIS_X')} onChange={(v) => updateParams({ axis_ref: keyToRef(v) })} options={axisRefOptions} />
                </FieldRow>
                <FieldRow label="Angle (°)">
                  <ExprInput value={p.angle_deg} onChange={(v) => updateParams({ angle_deg: v })} placeholder="45" />
                </FieldRow>
              </>
            )}
            {p.mode === 'midplane' && (
              <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
                Second Face: {(p.second_face_ref as TopologyRef | undefined)?.entity_id ?? 'Click 2nd parallel face in 3D'}
              </div>
            )}
            {p.mode === 'three_points' && (
              <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
                Points ({((p.point_refs as TopologyRef[] | undefined) ?? []).length}/3): Click 3 vertices/points in 3D
              </div>
            )}
          </>
        )}

        {/* WORK AXIS */}
        {ft === 'work_axis' && (
          <>
            <FieldRow label="Mode">
              <SelectInput
                value={String(p.mode ?? 'cylinder_face')}
                onChange={(v) => updateParams({ mode: v })}
                options={[
                  { value: 'cylinder_face', label: 'Through Cylindrical Face' },
                  { value: 'two_planes', label: 'Intersection of 2 Planes' },
                  { value: 'two_points', label: 'Through 2 Points' },
                ]}
              />
            </FieldRow>
            {p.mode === 'cylinder_face' && (
              <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
                Face: {(p.face_ref as TopologyRef | undefined)?.entity_id ?? 'Click a cylindrical face in 3D'}
              </div>
            )}
            {p.mode === 'two_planes' && (
              <>
                <FieldRow label="Plane 1">
                  <SelectInput value={refToKey(p.plane1_ref, 'origin:PLANE_XY')} onChange={(v) => updateParams({ plane1_ref: keyToRef(v) })} options={planeRefOptions} />
                </FieldRow>
                <FieldRow label="Plane 2">
                  <SelectInput value={refToKey(p.plane2_ref, 'origin:PLANE_XZ')} onChange={(v) => updateParams({ plane2_ref: keyToRef(v) })} options={planeRefOptions} />
                </FieldRow>
              </>
            )}
          </>
        )}

        {/* WORK POINT */}
        {ft === 'work_point' && (
          <>
            <FieldRow label="Mode">
              <SelectInput
                value={String(p.mode ?? 'coordinates')}
                onChange={(v) => updateParams({ mode: v })}
                options={[
                  { value: 'coordinates', label: 'Exact Coordinates' },
                  { value: 'center', label: 'Center / Vertex / Midpoint' },
                ]}
              />
            </FieldRow>
            {p.mode === 'coordinates' ? (
              <div className="grid grid-cols-3 gap-1.5">
                {(['X', 'Y', 'Z'] as const).map((ax, i) => {
                  const coords = (p.coords as number[] | undefined) ?? [0, 0, 40];
                  return (
                    <label key={ax} className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                      {ax} (mm)
                      <input
                        type="number"
                        step="1"
                        value={coords[i] ?? 0}
                        onChange={(e) => {
                          const next = [...coords];
                          next[i] = Number(e.target.value) || 0;
                          updateParams({ coords: next });
                        }}
                        className="rounded border border-cad-border bg-cad-surface px-1.5 py-1 font-mono text-cad-text"
                      />
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="rounded border border-cad-border bg-cad-surface p-2 text-[10.5px]">
                Reference: {(p.ref as TopologyRef | undefined)?.entity_id ?? 'Click a vertex, circular edge, or face'}
              </div>
            )}
          </>
        )}

        {/* Live Preview Diagnostic */}
        {featurePreview && !featurePreview.valid && featurePreview.error_message && (
          <div className="flex items-start gap-1.5 rounded border border-amber-500/50 bg-amber-500/10 p-2 text-[10.5px] text-amber-800 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{featurePreview.error_message}</span>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-end gap-1.5 border-t border-cad-border bg-cad-surface px-3 py-2">
        <button
          type="button"
          onClick={closeDialog}
          className="rounded border border-cad-border bg-cad-panel px-2.5 py-1 text-[11px] font-medium text-cad-textMuted hover:text-cad-text"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={rebuilding}
          onClick={() => void commitDialog()}
          className="flex items-center gap-1 rounded bg-cad-accent px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60"
        >
          <Check className="h-3.5 w-3.5" />
          {rebuilding ? 'Applying…' : dlg.mode === 'edit' ? 'Update' : 'OK'}
        </button>
      </div>
    </div>
  );
};
