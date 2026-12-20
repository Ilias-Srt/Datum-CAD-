import React from 'react';
import { Check, FlipHorizontal2, Link2, X } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type { ClassicConstraintType, SmartJointType } from '../../types/assembly';

const SMART_JOINTS: Array<{ id: SmartJointType; label: string; dof: string }> = [
  { id: 'rigid', label: 'Rigid', dof: '0 DOF' },
  { id: 'revolute', label: 'Revolute', dof: '1 DOF' },
  { id: 'slider', label: 'Slider', dof: '1 DOF' },
  { id: 'cylindrical', label: 'Cylindrical', dof: '2 DOF' },
  { id: 'planar', label: 'Planar', dof: '3 DOF' },
  { id: 'ball', label: 'Ball', dof: '3 DOF' },
];

const CLASSIC_CONSTRAINTS: Array<{ id: ClassicConstraintType; label: string }> = [
  { id: 'insert', label: 'Insert' },
  { id: 'mate', label: 'Mate' },
  { id: 'flush', label: 'Flush' },
  { id: 'concentric', label: 'Concentric' },
  { id: 'parallel', label: 'Parallel' },
  { id: 'perpendicular', label: 'Perp.' },
  { id: 'tangent', label: 'Tangent' },
  { id: 'angle', label: 'Angle' },
  { id: 'distance', label: 'Distance' },
  { id: 'gear_ratio', label: 'Gear Ratio' },
];

export const RelationDialog: React.FC = () => {
  const dlg = useCadStore((s) => s.activeRelationDialog);
  const assembly = useCadStore((s) => s.assembly);
  const update = useCadStore((s) => s.updateRelationDialog);
  const close = useCadStore((s) => s.closeRelationDialog);
  const commit = useCadStore((s) => s.commitRelationDialog);

  if (!dlg || !assembly) return null;

  const instName = (iid: string) =>
    assembly.components.find((c) => c.instance_id === iid)?.name ?? iid;

  return (
    <div className="pointer-events-auto absolute left-3.5 top-3.5 z-30 flex w-[320px] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel/96 shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Link2 className="h-3.5 w-3.5 text-cad-accent" />
          <span className="text-[12px] font-semibold text-cad-text">
            {dlg.category === 'joint' ? 'Smart Joint (Mate Connectors)' : 'Classic Constraint'}
          </span>
        </div>
        <button
          type="button"
          onClick={close}
          className="rounded p-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex border-b border-cad-border bg-cad-surface px-2 pt-1.5 gap-1">
        <button
          type="button"
          onClick={() => update({ category: 'joint', relationType: 'revolute' })}
          className={`flex-1 rounded-t border-b-2 py-1 text-[11px] font-semibold ${
            dlg.category === 'joint'
              ? 'border-cad-accent text-cad-accent'
              : 'border-transparent text-cad-textMuted'
          }`}
        >
          Smart Joints
        </button>
        <button
          type="button"
          onClick={() => update({ category: 'constraint', relationType: 'insert' })}
          className={`flex-1 rounded-t border-b-2 py-1 text-[11px] font-semibold ${
            dlg.category === 'constraint'
              ? 'border-cad-accent text-cad-accent'
              : 'border-transparent text-cad-textMuted'
          }`}
        >
          Classic Constraints
        </button>
      </div>

      <div className="space-y-2.5 p-3 text-[11px]">
        {/* Type Grid */}
        {dlg.category === 'joint' ? (
          <div className="grid grid-cols-3 gap-1">
            {SMART_JOINTS.map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => update({ relationType: j.id })}
                className={`rounded border px-1.5 py-1 text-center transition ${
                  dlg.relationType === j.id
                    ? 'border-cad-accent bg-cad-accentSoft font-semibold text-cad-accent'
                    : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                }`}
              >
                <div className="text-[10.5px]">{j.label}</div>
                <div className="font-mono text-[9px] opacity-75">{j.dof}</div>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {CLASSIC_CONSTRAINTS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => update({ relationType: c.id })}
                className={`rounded border px-1.5 py-1 text-[10.5px] transition ${
                  dlg.relationType === c.id
                    ? 'border-cad-accent bg-cad-accentSoft font-semibold text-cad-accent'
                    : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        {/* Mate Connector Pickers (or Gear Ratio coupled joints) */}
        {dlg.relationType === 'gear_ratio' ? (
          <div className="space-y-2 rounded border border-cad-border bg-cad-surface p-2">
            <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
              Joint A
              <select
                value={dlg.coupledIds[0]}
                onChange={(e) => update({ coupledIds: [e.target.value, dlg.coupledIds[1]] })}
                className="rounded border border-cad-border bg-cad-panel px-2 py-1 text-cad-text"
              >
                {assembly.relations.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
              Joint B
              <select
                value={dlg.coupledIds[1]}
                onChange={(e) => update({ coupledIds: [dlg.coupledIds[0], e.target.value] })}
                className="rounded border border-cad-border bg-cad-panel px-2 py-1 text-cad-text"
              >
                {assembly.relations.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
            <div className="flex items-center justify-between">
              <span className="text-cad-textMuted">Gear / Rack Ratio</span>
              <input
                type="number"
                step="0.25"
                value={dlg.ratio}
                onChange={(e) => update({ ratio: Number(e.target.value) || 1 })}
                className="w-20 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => update({ activeSlot: 'A' })}
              className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left ${
                dlg.activeSlot === 'A'
                  ? 'border-blue-500 bg-blue-500/10'
                  : 'border-cad-border bg-cad-surface'
              }`}
            >
              <span className="font-semibold text-blue-600">Connector A</span>
              <span className="font-mono text-[10px] text-cad-text truncate max-w-[170px]">
                {dlg.connectorA
                  ? `${instName(dlg.connectorA.instance_id)} · ${dlg.connectorA.ref_id}`
                  : 'Click face/edge in 3D…'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => update({ activeSlot: 'B' })}
              className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left ${
                dlg.activeSlot === 'B'
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : 'border-cad-border bg-cad-surface'
              }`}
            >
              <span className="font-semibold text-emerald-600">Connector B</span>
              <span className="font-mono text-[10px] text-cad-text truncate max-w-[170px]">
                {dlg.connectorB
                  ? `${instName(dlg.connectorB.instance_id)} · ${dlg.connectorB.ref_id}`
                  : 'Click face/edge in 3D…'}
              </span>
            </button>
          </div>
        )}

        {/* Offset, Angle, Flip & Optional Limits */}
        {dlg.relationType !== 'gear_ratio' && (
          <div className="space-y-1.5 rounded border border-cad-border bg-cad-surface p-2">
            <div className="flex items-center justify-between">
              <span className="text-cad-textMuted">Axial Offset (mm)</span>
              <input
                type="number"
                step="1"
                value={dlg.offset}
                onChange={(e) => update({ offset: Number(e.target.value) || 0 })}
                className="w-20 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
              />
            </div>
            {(dlg.relationType === 'angle' || dlg.relationType === 'rigid' || dlg.relationType === 'slider') && (
              <div className="flex items-center justify-between">
                <span className="text-cad-textMuted">Angle (°)</span>
                <input
                  type="number"
                  step="5"
                  value={dlg.angleDeg}
                  onChange={(e) => update({ angleDeg: Number(e.target.value) || 0 })}
                  className="w-20 rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-right text-cad-text"
                />
              </div>
            )}
            {(dlg.relationType === 'revolute' || dlg.relationType === 'slider') && (
              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                <input
                  type="text"
                  placeholder="Min limit"
                  value={dlg.limitMin}
                  onChange={(e) => update({ limitMin: e.target.value })}
                  className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-[10.5px] text-cad-text"
                />
                <input
                  type="text"
                  placeholder="Max limit"
                  value={dlg.limitMax}
                  onChange={(e) => update({ limitMax: e.target.value })}
                  className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-[10.5px] text-cad-text"
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => update({ flip: !dlg.flip })}
              className={`flex w-full items-center justify-center gap-1.5 rounded border py-1 text-[10.5px] font-medium transition ${
                dlg.flip
                  ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                  : 'border-cad-border bg-cad-panel text-cad-textMuted hover:text-cad-text'
              }`}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              Flip Alignment ({dlg.flip ? 'Flipped' : 'Normal'})
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-1.5 border-t border-cad-border bg-cad-surface px-3 py-2">
        <button
          type="button"
          onClick={close}
          className="rounded border border-cad-border bg-cad-panel px-2.5 py-1 text-[11px] font-medium text-cad-textMuted"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void commit()}
          className="flex items-center gap-1 rounded bg-cad-accent px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110"
        >
          <Check className="h-3.5 w-3.5" />
          Apply Mate
        </button>
      </div>
    </div>
  );
};
