import React, { useEffect, useState } from 'react';
import {
  Check,
  Eraser,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type { MaterialCategory, PbrAppearance } from '../../types/materials';

const CATEGORIES: Array<'All' | MaterialCategory> = [
  'All',
  'Metals',
  'Polymers / 3D Printing',
  'Natural / Other',
  'Custom',
];

export const MaterialsDialog: React.FC = () => {
  const open = useCadStore((s) => s.materialsModalOpen);
  const initialTab = useCadStore((s) => s.materialsModalTab);
  const setOpen = useCadStore((s) => s.setMaterialsModalOpen);
  const part = useCadStore((s) => s.part);
  const materials = useCadStore((s) => s.materials);
  const appearancePresets = useCadStore((s) => s.appearancePresets);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const rebuilding = useCadStore((s) => s.rebuilding);

  const assignMaterial = useCadStore((s) => s.assignMaterial);
  const assignAppearance = useCadStore((s) => s.assignAppearance);
  const saveCustomMaterial = useCadStore((s) => s.saveCustomMaterial);
  const deleteCustomMaterial = useCadStore((s) => s.deleteCustomMaterial);

  const [tab, setTab] = useState<'materials' | 'appearances'>(initialTab);
  const [category, setCategory] = useState<'All' | MaterialCategory>('All');
  const [targetBodyId, setTargetBodyId] = useState<string>('PART');

  // Appearance custom sliders
  const [customApp, setCustomApp] = useState<PbrAppearance>({
    color: '#2563eb',
    metalness: 0.7,
    roughness: 0.3,
    opacity: 1.0,
  });

  // Custom material form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [cmName, setCmName] = useState('');
  const [cmDensity, setCmDensity] = useState('4.50');
  const [cmColor, setCmColor] = useState('#7c8a9e');
  const [cmMetalness, setCmMetalness] = useState(0.6);
  const [cmRoughness, setCmRoughness] = useState(0.35);
  const [cmOpacity, setCmOpacity] = useState(1.0);
  const [cmModulus, setCmModulus] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open || !part) return null;

  const selectedFaces = selectedEntities.filter((e) => e.kind === 'face');
  const firstBodyId = selectedFaces[0]?.bodyId ?? part.bodies[0]?.body_id ?? 'B0';
  const selectedFaceIds = selectedFaces.map((f) => f.id);

  const filteredMaterials =
    category === 'All' ? materials : materials.filter((m) => m.category === category);

  const activeMatId =
    targetBodyId === 'PART'
      ? part.material_id
      : part.bodies.find((b) => b.body_id === targetBodyId)?.material_id ?? part.material_id;

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const density = Number(cmDensity);
    if (!cmName.trim() || !Number.isFinite(density) || density <= 0) return;
    await saveCustomMaterial({
      name: cmName.trim(),
      density_g_cm3: density,
      appearance: {
        color: cmColor,
        metalness: cmMetalness,
        roughness: cmRoughness,
        opacity: cmOpacity,
      },
      youngs_modulus_gpa: cmModulus ? Number(cmModulus) : null,
      notes: 'User-defined custom material',
    });
    setCmName('');
    setShowCustomForm(false);
    setCategory('Custom');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="flex max-h-[86vh] w-[680px] max-w-[95vw] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                Materials &amp; Appearances
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Assign engineering densities to Parts/Bodies or override PBR finishes on individual B-Rep Faces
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

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 pt-1.5">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setTab('materials')}
              className={`border-b-2 pb-1.5 text-[11.5px] font-semibold transition ${
                tab === 'materials'
                  ? 'border-cad-accent text-cad-accent'
                  : 'border-transparent text-cad-textMuted hover:text-cad-text'
              }`}
            >
              Engineering Materials ({materials.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('appearances')}
              className={`border-b-2 pb-1.5 text-[11.5px] font-semibold transition ${
                tab === 'appearances'
                  ? 'border-cad-accent text-cad-accent'
                  : 'border-transparent text-cad-textMuted hover:text-cad-text'
              }`}
            >
              Appearance &amp; Face Paint
              {selectedFaceIds.length > 0 && (
                <span className="ml-1.5 rounded bg-cad-accentSoft px-1.5 py-0.5 font-mono text-[9.5px] text-cad-accent">
                  {selectedFaceIds.length} Face{selectedFaceIds.length > 1 ? 's' : ''}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* TAB 1: ENGINEERING MATERIALS */}
        {tab === 'materials' && (
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Filter & Assignment Target Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border px-4 py-2">
              <div className="flex flex-wrap items-center gap-1">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded px-2 py-0.5 text-[10.5px] font-medium transition ${
                      category === cat
                        ? 'bg-cad-accent text-white'
                        : 'border border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-cad-textMuted">Target:</span>
                <select
                  value={targetBodyId}
                  onChange={(e) => setTargetBodyId(e.target.value)}
                  className="rounded border border-cad-border bg-cad-surface px-2 py-0.5 text-[11px] text-cad-text outline-none focus:border-cad-accent"
                >
                  <option value="PART">Entire Part</option>
                  {part.bodies.map((b) => (
                    <option key={b.body_id} value={b.body_id}>
                      Body: {b.name} ({b.body_id})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Materials Grid */}
            <div className="flex-1 overflow-y-auto p-3.5">
              {showCustomForm && (
                <form
                  onSubmit={handleSaveCustom}
                  className="mb-3 space-y-2.5 rounded-md border border-cad-accent/40 bg-cad-accentSoft/40 p-3 text-[11px]"
                >
                  <div className="flex items-center justify-between font-semibold text-cad-text">
                    <span>Create Custom Engineering Material</span>
                    <button
                      type="button"
                      onClick={() => setShowCustomForm(false)}
                      className="text-cad-textMuted hover:text-cad-text"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                      Name
                      <input
                        required
                        type="text"
                        value={cmName}
                        onChange={(e) => setCmName(e.target.value)}
                        placeholder="e.g. Inconel 718"
                        className="rounded border border-cad-border bg-cad-panel px-2 py-1 text-cad-text"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                      Density (g/cm³)
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0.05"
                        max="25"
                        value={cmDensity}
                        onChange={(e) => setCmDensity(e.target.value)}
                        className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                      Young&apos;s Modulus (GPa)
                      <input
                        type="number"
                        step="0.1"
                        value={cmModulus}
                        onChange={(e) => setCmModulus(e.target.value)}
                        placeholder="Optional"
                        className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-center">
                    <label className="flex items-center gap-1.5 text-[10px] text-cad-textMuted">
                      Color
                      <input
                        type="color"
                        value={cmColor}
                        onChange={(e) => setCmColor(e.target.value)}
                        className="h-6 w-10 cursor-pointer rounded border border-cad-border bg-transparent"
                      />
                    </label>
                    <label className="flex flex-col text-[10px] text-cad-textMuted">
                      Metal ({cmMetalness.toFixed(2)})
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={cmMetalness}
                        onChange={(e) => setCmMetalness(Number(e.target.value))}
                      />
                    </label>
                    <label className="flex flex-col text-[10px] text-cad-textMuted">
                      Rough ({cmRoughness.toFixed(2)})
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={cmRoughness}
                        onChange={(e) => setCmRoughness(Number(e.target.value))}
                      />
                    </label>
                    <label className="flex flex-col text-[10px] text-cad-textMuted">
                      Opacity ({cmOpacity.toFixed(2)})
                      <input
                        type="range"
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={cmOpacity}
                        onChange={(e) => setCmOpacity(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="rounded bg-cad-accent px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110"
                    >
                      Save Custom Material
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-2 gap-2">
                {filteredMaterials.map((mat) => {
                  const isActive = activeMatId === mat.id;
                  return (
                    <div
                      key={mat.id}
                      className={`flex items-center justify-between gap-2 rounded-md border p-2.5 transition ${
                        isActive
                          ? 'border-cad-accent bg-cad-accentSoft'
                          : 'border-cad-border bg-cad-surface hover:border-cad-borderStrong'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="h-8 w-8 shrink-0 rounded-full border border-black/15 shadow-inner"
                          style={{
                            background: `radial-gradient(circle at 30% 30%, #ffffff99, ${mat.appearance.color} 55%, #00000044)`,
                            opacity: Math.max(0.35, mat.appearance.opacity),
                          }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-[11.5px] font-semibold text-cad-text truncate">
                            <span className="truncate">{mat.name}</span>
                            {mat.appearance.opacity < 0.95 && (
                              <span className="rounded bg-sky-500/15 px-1 text-[8.5px] font-semibold text-sky-600">
                                CLEAR
                              </span>
                            )}
                          </div>
                          <div className="font-mono-num text-[10px] text-cad-textMuted">
                            {mat.density_g_cm3.toFixed(2)} g/cm³ · {Math.round(mat.density_kg_m3)} kg/m³
                          </div>
                          {(mat.youngs_modulus_gpa || mat.yield_strength_mpa) && (
                            <div className="font-mono text-[9.5px] text-cad-textSubtle">
                              {mat.youngs_modulus_gpa ? `E ${mat.youngs_modulus_gpa} GPa` : ''}
                              {mat.youngs_modulus_gpa && mat.yield_strength_mpa ? ' · ' : ''}
                              {mat.yield_strength_mpa ? `σy ${mat.yield_strength_mpa} MPa` : ''}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {mat.is_custom && (
                          <button
                            type="button"
                            onClick={() => void deleteCustomMaterial(mat.id)}
                            title="Delete Custom Material"
                            className="rounded p-1 text-cad-textSubtle hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={rebuilding}
                          onClick={() =>
                            void assignMaterial(mat.id, targetBodyId === 'PART' ? null : targetBodyId)
                          }
                          className={`flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-semibold transition ${
                            isActive
                              ? 'bg-cad-accent text-white'
                              : 'border border-cad-border bg-cad-panel text-cad-text hover:border-cad-accent hover:text-cad-accent'
                          }`}
                        >
                          {isActive && <Check className="h-3 w-3" />}
                          {isActive ? 'Active' : 'Assign'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2">
              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-panel px-2.5 py-1 text-[11px] font-medium text-cad-text hover:border-cad-accent hover:text-cad-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                New Custom Material
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded bg-cad-accent px-3.5 py-1 text-[11px] font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: APPEARANCE OVERRIDES & PER-FACE PAINT */}
        {tab === 'appearances' && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-[11px]">
              {/* Scope Info */}
              <div className="flex items-center justify-between rounded-md border border-cad-border bg-cad-surface px-3 py-2">
                <div>
                  <div className="font-semibold text-cad-text">
                    Target:{' '}
                    {selectedFaceIds.length > 0
                      ? `Selected B-Rep Face${selectedFaceIds.length > 1 ? 's' : ''} (${selectedFaceIds.join(', ')})`
                      : `Whole Solid Body (${firstBodyId})`}
                  </div>
                  <div className="text-[10px] text-cad-textMuted">
                    {selectedFaceIds.length > 0
                      ? 'Overrides only the selected face(s) — mass & material density remain unchanged.'
                      : 'Select individual face(s) in the 3D viewport (Shift+Click) to paint specific faces.'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={rebuilding}
                  onClick={() => void assignAppearance(firstBodyId, selectedFaceIds, null)}
                  className="flex items-center gap-1 rounded border border-cad-border bg-cad-panel px-2.5 py-1 text-[10.5px] font-medium text-cad-textMuted hover:border-red-400 hover:text-red-500"
                >
                  <Eraser className="h-3 w-3" />
                  Clear Override
                </button>
              </div>

              {/* Industrial Finish Presets */}
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                  <Sparkles className="h-3.5 w-3.5 text-cad-accent" />
                  Industrial Finish Presets
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {appearancePresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={rebuilding}
                      onClick={() => {
                        setCustomApp(preset.appearance);
                        void assignAppearance(firstBodyId, selectedFaceIds, preset.appearance);
                      }}
                      className="flex items-center gap-2 rounded-md border border-cad-border bg-cad-surface p-2 text-left transition hover:border-cad-accent hover:bg-cad-accentSoft"
                    >
                      <span
                        className="h-6 w-6 shrink-0 rounded-full border border-black/20 shadow-inner"
                        style={{
                          background: `radial-gradient(circle at 30% 30%, #ffffffaa, ${preset.appearance.color} 55%, #00000044)`,
                          opacity: Math.max(0.4, preset.appearance.opacity),
                        }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-cad-text">{preset.name}</div>
                        <div className="text-[9.5px] text-cad-textSubtle">{preset.category}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom PBR Sliders */}
              <div className="rounded-md border border-cad-border bg-cad-surface p-3 space-y-2.5">
                <div className="font-semibold text-cad-text">Custom PBR Finish Override</div>
                <div className="grid grid-cols-4 gap-3 items-center">
                  <label className="flex flex-col gap-1 text-[10px] text-cad-textMuted">
                    Hex Color ({customApp.color})
                    <input
                      type="color"
                      value={customApp.color}
                      onChange={(e) => setCustomApp((p) => ({ ...p, color: e.target.value }))}
                      className="h-7 w-full cursor-pointer rounded border border-cad-border bg-transparent"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-cad-textMuted">
                    Metalness: <span className="font-mono text-cad-text">{customApp.metalness.toFixed(2)}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={customApp.metalness}
                      onChange={(e) => setCustomApp((p) => ({ ...p, metalness: Number(e.target.value) }))}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-cad-textMuted">
                    Roughness: <span className="font-mono text-cad-text">{customApp.roughness.toFixed(2)}</span>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.02}
                      value={customApp.roughness}
                      onChange={(e) => setCustomApp((p) => ({ ...p, roughness: Number(e.target.value) }))}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-cad-textMuted">
                    Opacity: <span className="font-mono text-cad-text">{customApp.opacity.toFixed(2)}</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.02}
                      value={customApp.opacity}
                      onChange={(e) => setCustomApp((p) => ({ ...p, opacity: Number(e.target.value) }))}
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  {selectedFaceIds.length > 0 && (
                    <button
                      type="button"
                      disabled={rebuilding}
                      onClick={() => void assignAppearance(firstBodyId, [], customApp)}
                      className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] font-medium text-cad-text hover:border-cad-accent"
                    >
                      Apply to Whole Body
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={rebuilding}
                    onClick={() => void assignAppearance(firstBodyId, selectedFaceIds, customApp)}
                    className="rounded bg-cad-accent px-3.5 py-1 text-[11px] font-semibold text-white hover:brightness-110"
                  >
                    Apply to {selectedFaceIds.length > 0 ? `${selectedFaceIds.length} Face(s)` : `Body ${firstBodyId}`}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-cad-border bg-cad-surface px-4 py-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded bg-cad-accent px-3.5 py-1 text-[11px] font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
