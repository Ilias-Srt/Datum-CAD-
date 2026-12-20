import React, { useState } from 'react';
import {
  Axis3d,
  Check,
  Copy,
  Crosshair,
  Palette,
  Scale,
  X,
} from 'lucide-react';
import {
  formatCoords,
  formatInertia,
  formatLength,
  formatVec,
  inertiaUnitLabel,
} from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';
import type { InertiaUnit } from '../../types/materials';

export const PhysicalPropertiesModal: React.FC = () => {
  const open = useCadStore((s) => s.physicalPropsModalOpen);
  const setOpen = useCadStore((s) => s.setPhysicalPropsModalOpen);
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const part = useCadStore((s) => s.part);
  const assembly = useCadStore((s) => s.assembly);
  const units = useCadStore((s) => s.units);
  const showCenterOfMass = useCadStore((s) => s.showCenterOfMass);
  const showPrincipalAxes = useCadStore((s) => s.showPrincipalAxes);
  const toggleShowCenterOfMass = useCadStore((s) => s.toggleShowCenterOfMass);
  const toggleShowPrincipalAxes = useCadStore((s) => s.toggleShowPrincipalAxes);
  const openMaterialsModal = useCadStore((s) => s.openMaterialsModal);
  const showToast = useCadStore((s) => s.showToast);

  const [inertiaUnit, setInertiaUnit] = useState<InertiaUnit>('kg_mm2');
  const [copied, setCopied] = useState(false);

  const isAssembly = workspaceMode === 'assembly';
  const phys = isAssembly ? assembly?.physical_properties : part?.physical_properties;
  const docName = isAssembly
    ? assembly?.name ?? 'Bracket_Pivot_Assembly.dasm'
    : part?.name ?? 'Part';
  const materialLabel = isAssembly
    ? 'Multi-Material Assembly (Steiner)'
    : part?.material ?? 'Aluminum 6061-T6';

  if (!open || !phys) return null;

  const uLabel = inertiaUnitLabel(inertiaUnit);

  const handleCopySummary = async () => {
    const ic = phys.inertia_com_kg_mm2;
    const io = phys.inertia_origin_kg_mm2;
    const lines = [
      `Datum CAD — iProperties / Physical Properties (${docName})`,
      `Material: ${materialLabel}`,
      `Mass: ${phys.mass_g.toFixed(3)} g (${phys.mass_kg.toFixed(5)} kg)`,
      `Volume: ${phys.volume_mm3.toFixed(2)} mm³ (${phys.volume_cm3.toFixed(3)} cm³)`,
      `Surface Area: ${phys.surface_area_mm2.toFixed(2)} mm² (${phys.surface_area_cm2.toFixed(3)} cm²)`,
      `Bounding Box (L × W × H): ${phys.bounding_box_size_mm.map((v) => v.toFixed(2)).join(' × ')} mm`,
      `Center of Mass (CoM): (${phys.center_of_mass.map((v) => v.toFixed(4)).join(', ')}) mm`,
      ``,
      `Inertia Tensor at Center of Mass (${uLabel}):`,
      `  Ixx = ${formatInertia(ic.ixx, inertiaUnit)}  Iyy = ${formatInertia(ic.iyy, inertiaUnit)}  Izz = ${formatInertia(ic.izz, inertiaUnit)}`,
      `  Ixy = ${formatInertia(ic.ixy, inertiaUnit)}  Ixz = ${formatInertia(ic.ixz, inertiaUnit)}  Iyz = ${formatInertia(ic.iyz, inertiaUnit)}`,
      ``,
      `Inertia Tensor at Part Origin (${uLabel}):`,
      `  Ixx = ${formatInertia(io.ixx, inertiaUnit)}  Iyy = ${formatInertia(io.iyy, inertiaUnit)}  Izz = ${formatInertia(io.izz, inertiaUnit)}`,
      `  Ixy = ${formatInertia(io.ixy, inertiaUnit)}  Ixz = ${formatInertia(io.ixz, inertiaUnit)}  Iyz = ${formatInertia(io.iyz, inertiaUnit)}`,
      ``,
      `Principal Moments of Inertia (${uLabel}):`,
      `  I1 = ${formatInertia(phys.principal_moments_kg_mm2[0], inertiaUnit)}  Axis: ${formatVec(phys.principal_axes[0])}`,
      `  I2 = ${formatInertia(phys.principal_moments_kg_mm2[1], inertiaUnit)}  Axis: ${formatVec(phys.principal_axes[1])}`,
      `  I3 = ${formatInertia(phys.principal_moments_kg_mm2[2], inertiaUnit)}  Axis: ${formatVec(phys.principal_axes[2])}`,
      `Radii of Gyration at CoM (kx, ky, kz): ${phys.radii_of_gyration_mm.map((v) => v.toFixed(3)).join(', ')} mm`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      showToast('Copied Physical Properties engineering summary to clipboard.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Clipboard permission unavailable.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="flex max-h-[88vh] w-[720px] max-w-[96vw] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                iProperties — Physical Properties
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Exact OpenCASCADE B-Rep integration (<code className="font-mono">BRepGProp</code>) · {docName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border bg-cad-panel px-4 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleShowCenterOfMass}
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition ${
                showCenterOfMass
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Show CoM in 3D
            </button>
            <button
              type="button"
              onClick={() => {
                if (!showCenterOfMass) toggleShowCenterOfMass();
                toggleShowPrincipalAxes();
              }}
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition ${
                showPrincipalAxes && showCenterOfMass
                  ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                  : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
              }`}
            >
              <Axis3d className="h-3.5 w-3.5" />
              Principal Axes
            </button>
            {!isAssembly && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openMaterialsModal('materials');
                }}
                className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-surface px-2.5 py-1 font-medium text-cad-textMuted hover:border-cad-accent hover:text-cad-accent"
              >
                <Palette className="h-3.5 w-3.5" />
                {materialLabel}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-cad-textMuted">Inertia Units:</span>
            {(['kg_mm2', 'g_cm2', 'kg_m2'] as InertiaUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setInertiaUnit(u)}
                className={`rounded border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition ${
                  inertiaUnit === u
                    ? 'border-cad-accent bg-cad-accent text-white'
                    : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                }`}
              >
                {inertiaUnitLabel(u)}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-[11px]">
          {/* Primary Metric Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-cad-accent/35 bg-cad-accentSoft p-2.5">
              <div className="text-[10px] font-medium text-cad-textMuted">Total Mass</div>
              <div className="mt-0.5 font-mono-num text-[15px] font-bold text-cad-accent">
                {phys.mass_g >= 1000 ? `${phys.mass_kg.toFixed(3)} kg` : `${phys.mass_g.toFixed(2)} g`}
              </div>
              <div className="font-mono-num text-[9.5px] text-cad-textMuted">
                {phys.mass_kg.toFixed(5)} kg · {(phys.mass_g * 0.0022046226).toFixed(3)} lb
              </div>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5">
              <div className="text-[10px] font-medium text-cad-textMuted">Volume</div>
              <div className="mt-0.5 font-mono-num text-[14px] font-semibold text-cad-text">
                {phys.volume_cm3.toFixed(2)} cm³
              </div>
              <div className="font-mono-num text-[9.5px] text-cad-textSubtle">
                {phys.volume_mm3.toLocaleString('en-US', { maximumFractionDigits: 1 })} mm³
              </div>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5">
              <div className="text-[10px] font-medium text-cad-textMuted">Surface Area</div>
              <div className="mt-0.5 font-mono-num text-[14px] font-semibold text-cad-text">
                {phys.surface_area_cm2.toFixed(2)} cm²
              </div>
              <div className="font-mono-num text-[9.5px] text-cad-textSubtle">
                {phys.surface_area_mm2.toLocaleString('en-US', { maximumFractionDigits: 1 })} mm²
              </div>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5">
              <div className="text-[10px] font-medium text-cad-textMuted">Bounding Box (L×W×H)</div>
              <div className="mt-0.5 font-mono-num text-[11.5px] font-semibold text-cad-text">
                {formatLength(phys.bounding_box_size_mm[0], units, 1)}
              </div>
              <div className="font-mono-num text-[10px] text-cad-textMuted">
                × {formatLength(phys.bounding_box_size_mm[1], units, 1)} × {formatLength(phys.bounding_box_size_mm[2], units, 1)}
              </div>
            </div>
          </div>

          {/* Center of Mass & Gyration */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-md border border-cad-border bg-cad-surface px-3 py-2">
              <div className="mb-1 text-[10.5px] font-semibold text-cad-text">
                Center of Mass (Relative to Origin)
              </div>
              <div className="font-mono-num text-[12px] font-semibold text-cad-accent">
                {formatCoords(phys.center_of_mass, units)}
              </div>
            </div>
            <div className="rounded-md border border-cad-border bg-cad-surface px-3 py-2">
              <div className="mb-1 text-[10.5px] font-semibold text-cad-text">
                Radii of Gyration at CoM (kx, ky, kz)
              </div>
              <div className="font-mono-num text-[11.5px] font-medium text-cad-text">
                ({phys.radii_of_gyration_mm.map((v) => v.toFixed(2)).join(', ')}) mm
              </div>
            </div>
          </div>

          {/* Inertia Tensors (CoM & Origin) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { title: `Inertia Tensor at Center of Mass (${uLabel})`, t: phys.inertia_com_kg_mm2 },
              { title: `Inertia Tensor at Part Origin — Steiner (${uLabel})`, t: phys.inertia_origin_kg_mm2 },
            ].map((block) => (
              <div key={block.title} className="rounded-md border border-cad-border bg-cad-surface p-2.5">
                <div className="mb-1.5 text-[10.5px] font-semibold text-cad-text">{block.title}</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono-num text-[11px]">
                  <div className="flex justify-between"><span className="text-cad-textMuted">Ixx</span><span className="font-semibold text-cad-text">{formatInertia(block.t.ixx, inertiaUnit)}</span></div>
                  <div className="flex justify-between"><span className="text-cad-textMuted">Ixy</span><span className="text-cad-text">{formatInertia(block.t.ixy, inertiaUnit)}</span></div>
                  <div className="flex justify-between"><span className="text-cad-textMuted">Iyy</span><span className="font-semibold text-cad-text">{formatInertia(block.t.iyy, inertiaUnit)}</span></div>
                  <div className="flex justify-between"><span className="text-cad-textMuted">Ixz</span><span className="text-cad-text">{formatInertia(block.t.ixz, inertiaUnit)}</span></div>
                  <div className="flex justify-between"><span className="text-cad-textMuted">Izz</span><span className="font-semibold text-cad-text">{formatInertia(block.t.izz, inertiaUnit)}</span></div>
                  <div className="flex justify-between"><span className="text-cad-textMuted">Iyz</span><span className="text-cad-text">{formatInertia(block.t.iyz, inertiaUnit)}</span></div>
                </div>
              </div>
            ))}
          </div>

          {/* Principal Moments & Axes */}
          <div className="rounded-md border border-cad-border bg-cad-surface p-2.5">
            <div className="mb-1.5 text-[10.5px] font-semibold text-cad-text">
              Principal Moments of Inertia &amp; Principal Axes ({uLabel})
            </div>
            <table className="w-full text-left font-mono-num text-[10.5px]">
              <thead>
                <tr className="border-b border-cad-border text-[9.5px] uppercase text-cad-textSubtle">
                  <th className="py-1">Axis</th>
                  <th className="py-1">Principal Moment</th>
                  <th className="py-1">Gyration k</th>
                  <th className="py-1">Unit Direction Vector (X, Y, Z)</th>
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2].map((idx) => (
                  <tr key={idx} className="border-b border-cad-border/50 last:border-b-0">
                    <td className="py-1 font-semibold text-cad-accent">I{idx + 1}</td>
                    <td className="py-1 font-semibold text-cad-text">
                      {formatInertia(phys.principal_moments_kg_mm2[idx], inertiaUnit)} {uLabel}
                    </td>
                    <td className="py-1 text-cad-text">
                      {phys.principal_gyration_mm[idx].toFixed(2)} mm
                    </td>
                    <td className="py-1 text-cad-textMuted">{formatVec(phys.principal_axes[idx], 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Per-Body Breakdown (multi-body parts) */}
          {phys.bodies.length > 0 && (
            <div className="rounded-md border border-cad-border bg-cad-surface p-2.5">
              <div className="mb-1 text-[10.5px] font-semibold text-cad-text">
                Solid Bodies Breakdown ({phys.bodies.length})
              </div>
              <table className="w-full text-left text-[10.5px]">
                <thead>
                  <tr className="border-b border-cad-border text-[9.5px] uppercase text-cad-textSubtle">
                    <th className="py-1">Body</th>
                    <th className="py-1">Material</th>
                    <th className="py-1 text-right">Density</th>
                    <th className="py-1 text-right">Volume</th>
                    <th className="py-1 text-right">Mass</th>
                  </tr>
                </thead>
                <tbody className="font-mono-num">
                  {phys.bodies.map((b) => (
                    <tr key={b.body_id} className="border-b border-cad-border/50 last:border-b-0">
                      <td className="py-1 font-sans font-medium text-cad-text">{b.name}</td>
                      <td className="py-1 font-sans text-cad-textMuted">{b.material_name}</td>
                      <td className="py-1 text-right text-cad-textMuted">{b.density_g_cm3.toFixed(2)} g/cm³</td>
                      <td className="py-1 text-right text-cad-text">{b.volume_cm3.toFixed(2)} cm³</td>
                      <td className="py-1 text-right font-semibold text-cad-accent">{b.mass_g.toFixed(2)} g</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] font-medium text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied!' : 'Copy Summary Table'}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded bg-cad-accent px-4 py-1 text-[11px] font-semibold text-white"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
