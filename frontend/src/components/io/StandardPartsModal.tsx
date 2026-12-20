import React, { useState } from 'react';
import { CircleDot, Cog, Grid2x2, PackagePlus, Wrench, X } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';

const FASTENER_SIZES = ['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12', 'M16', 'M20'];
const BEARINGS = [
  { id: '608', label: '608 (8×22×7)' },
  { id: '6000', label: '6000 (10×26×8)' },
  { id: '6001', label: '6001 (12×28×8)' },
  { id: '6200', label: '6200 (10×30×9)' },
  { id: '6201', label: '6201 (12×32×10)' },
  { id: '6202', label: '6202 (15×35×11)' },
  { id: '6204', label: '6204 (20×47×14)' },
  { id: 'custom', label: 'Custom Dimensions' },
];

export const StandardPartsModal: React.FC = () => {
  const open = useCadStore((s) => s.standardPartsModalOpen);
  const setOpen = useCadStore((s) => s.setStandardPartsModalOpen);
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const insertStandardPart = useCadStore((s) => s.insertStandardPart);
  const rebuilding = useCadStore((s) => s.rebuilding);

  const [category, setCategory] = useState<'fastener' | 'bearing' | 'gear' | 'extrusion'>('gear');
  const [replacePart, setReplacePart] = useState(false);

  // Fastener state
  const [fastenerKind, setFastenerKind] = useState<'hex_bolt' | 'shcs' | 'hex_nut' | 'flat_washer'>('shcs');
  const [fastenerSize, setFastenerSize] = useState('M8');
  const [fastenerLength, setFastenerLength] = useState(30);

  // Bearing state
  const [bearingSeries, setBearingSeries] = useState('608');
  const [customId, setCustomId] = useState(12);
  const [customOd, setCustomOd] = useState(32);
  const [customW, setCustomW] = useState(10);

  // Gear state
  const [gearModule, setGearModule] = useState(2.0);
  const [gearTeeth, setGearTeeth] = useState(18);
  const [gearAlpha, setGearAlpha] = useState(20.0);
  const [gearWidth, setGearWidth] = useState(12.0);
  const [gearBore, setGearBore] = useState(10.0);

  // Extrusion state
  const [extProfile, setExtProfile] = useState<'2020' | '2040' | '3030' | '4040'>('2040');
  const [extLength, setExtLength] = useState(160);

  if (!open) return null;

  const target: 'part' | 'assembly' = workspaceMode === 'assembly' ? 'assembly' : 'part';
  const pitchD = gearModule * gearTeeth;
  const outerD = pitchD + 2 * gearModule;

  const handleInsert = () => {
    void insertStandardPart({
      category,
      target,
      replace_part: replacePart,
      fastener_kind: fastenerKind,
      fastener_size: fastenerSize,
      fastener_length: fastenerLength,
      bearing_series: bearingSeries,
      bearing_id: bearingSeries === 'custom' ? customId : undefined,
      bearing_od: bearingSeries === 'custom' ? customOd : undefined,
      bearing_width: bearingSeries === 'custom' ? customW : undefined,
      gear_module: gearModule,
      gear_teeth: gearTeeth,
      gear_pressure_angle: gearAlpha,
      gear_face_width: gearWidth,
      gear_bore: gearBore,
      extrusion_profile: extProfile,
      extrusion_length: extLength,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[540px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <PackagePlus className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                Standard Parts Content Center (OpenCASCADE B-Rep)
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Parametric ISO Fasteners, Deep-Groove Bearings, Involute Spur Gears &amp; T-Slot Extrusions
              </p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-cad-textMuted hover:text-cad-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="grid grid-cols-4 border-b border-cad-border bg-cad-surface px-3 pt-1.5 text-[11px]">
          {(
            [
              ['fastener', 'ISO Fasteners', <Wrench className="h-3.5 w-3.5" key="f" />],
              ['bearing', 'Ball Bearings', <CircleDot className="h-3.5 w-3.5" key="b" />],
              ['gear', 'Involute Gear', <Cog className="h-3.5 w-3.5" key="g" />],
              ['extrusion', 'T-Slot Profile', <Grid2x2 className="h-3.5 w-3.5" key="e" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategory(id)}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-2 font-semibold transition ${
                category === id
                  ? 'border-cad-accent text-cad-accent'
                  : 'border-transparent text-cad-textMuted hover:text-cad-text'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="space-y-3 p-4 text-[11.5px]">
          {category === 'fastener' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['hex_bolt', 'Hex Bolt (DIN 933)'],
                    ['shcs', 'Socket Head Cap Screw (DIN 912)'],
                    ['hex_nut', 'Hex Nut (DIN 934)'],
                    ['flat_washer', 'Flat Washer (DIN 125)'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFastenerKind(id)}
                    className={`rounded border px-2.5 py-1.5 text-left text-[11px] font-medium ${
                      fastenerKind === id
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-semibold text-cad-textMuted">ISO Thread Size</div>
                <div className="grid grid-cols-9 gap-1">
                  {FASTENER_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setFastenerSize(sz)}
                      className={`rounded border py-1 font-mono text-[10.5px] font-semibold ${
                        fastenerSize === sz
                          ? 'border-cad-accent bg-cad-accent text-white'
                          : 'border-cad-border bg-cad-surface text-cad-textMuted'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
              {(fastenerKind === 'hex_bolt' || fastenerKind === 'shcs') && (
                <label className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-3 py-2">
                  <span className="font-medium text-cad-text">Nominal Length (mm)</span>
                  <input
                    type="number"
                    min={6}
                    max={250}
                    step={5}
                    value={fastenerLength}
                    onChange={(e) => setFastenerLength(Math.max(6, Number(e.target.value) || 20))}
                    className="w-24 rounded border border-cad-border bg-cad-panel px-2 py-1 text-right font-mono text-cad-text"
                  />
                </label>
              )}
            </div>
          )}

          {category === 'bearing' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-1.5">
                {BEARINGS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBearingSeries(b.id)}
                    className={`rounded border px-2.5 py-1.5 text-left font-mono text-[10.5px] ${
                      bearingSeries === b.id
                        ? 'border-cad-accent bg-cad-accentSoft font-semibold text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              {bearingSeries === 'custom' && (
                <div className="grid grid-cols-3 gap-2 rounded border border-cad-border bg-cad-surface p-2.5">
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Bore ID (mm)
                    <input type="number" value={customId} onChange={(e) => setCustomId(Number(e.target.value) || 10)} className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text" />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Outer OD (mm)
                    <input type="number" value={customOd} onChange={(e) => setCustomOd(Number(e.target.value) || 26)} className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text" />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Width (mm)
                    <input type="number" value={customW} onChange={(e) => setCustomW(Number(e.target.value) || 8)} className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text" />
                  </label>
                </div>
              )}
            </div>
          )}

          {category === 'gear' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
                  Module (m)
                  <input type="number" step="0.25" min={0.5} max={10} value={gearModule} onChange={(e) => setGearModule(Number(e.target.value) || 2)} className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-cad-text" />
                </label>
                <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
                  Teeth (z)
                  <input type="number" min={6} max={80} value={gearTeeth} onChange={(e) => setGearTeeth(Math.max(6, Number(e.target.value) || 18))} className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-cad-text" />
                </label>
                <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
                  Pressure Angle (°)
                  <input type="number" step="0.5" min={14.5} max={25} value={gearAlpha} onChange={(e) => setGearAlpha(Number(e.target.value) || 20)} className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-cad-text" />
                </label>
                <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
                  Face Width (mm)
                  <input type="number" step="1" min={2} max={100} value={gearWidth} onChange={(e) => setGearWidth(Number(e.target.value) || 12)} className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-cad-text" />
                </label>
                <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
                  Bore Ø (mm)
                  <input type="number" step="1" min={0} value={gearBore} onChange={(e) => setGearBore(Math.max(0, Number(e.target.value) || 0))} className="rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-cad-text" />
                </label>
              </div>
              <div className="flex items-center justify-between rounded-md border border-cad-accent/30 bg-cad-accentSoft px-3 py-2 font-mono text-[10.5px] text-cad-accent">
                <span>Pitch Ø = {pitchD.toFixed(2)} mm</span>
                <span>Tip OD = {outerD.toFixed(2)} mm</span>
                <span>Real Involute B-Rep</span>
              </div>
            </div>
          )}

          {category === 'extrusion' && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {(['2020', '2040', '3030', '4040'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setExtProfile(p)}
                    className={`rounded-md border py-2.5 font-mono text-[12px] font-bold ${
                      extProfile === p
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-3 py-2">
                <span className="font-medium text-cad-text">Extrusion Cut Length (mm)</span>
                <input
                  type="number"
                  min={20}
                  max={2000}
                  step={10}
                  value={extLength}
                  onChange={(e) => setExtLength(Math.max(20, Number(e.target.value) || 150))}
                  className="w-28 rounded border border-cad-border bg-cad-panel px-2 py-1 text-right font-mono text-cad-text"
                />
              </label>
            </div>
          )}

          {target === 'part' && (
            <label className="flex items-center gap-2 rounded border border-cad-border bg-cad-surface px-3 py-1.5 text-[11px] text-cad-text">
              <input
                type="checkbox"
                checked={replacePart}
                onChange={(e) => setReplacePart(e.target.checked)}
                className="accent-cad-accent"
              />
              Replace current Part Studio solid (uncheck to add as multi-body solid)
            </label>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <span className="text-[10.5px] text-cad-textMuted">
            Target: <strong className="text-cad-text capitalize">{target} Studio</strong>
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] text-cad-textMuted">
              Cancel
            </button>
            <button
              type="button"
              disabled={rebuilding}
              onClick={handleInsert}
              className="rounded bg-cad-accent px-4 py-1 text-[11.5px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {rebuilding ? 'Generating B-Rep…' : 'Generate & Insert'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
