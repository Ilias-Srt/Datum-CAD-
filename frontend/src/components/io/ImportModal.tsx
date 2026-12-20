import React, { useState } from 'react';
import { Box, Eye, EyeOff, FileUp, PenTool, Trash2, Upload, X } from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const ImportModal: React.FC = () => {
  const open = useCadStore((s) => s.importModalOpen);
  const setOpen = useCadStore((s) => s.setImportModalOpen);
  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const mutateActiveSketch = useCadStore((s) => s.mutateActiveSketch);
  const importCadToWorkspace = useCadStore((s) => s.importCadToWorkspace);
  const importReferenceMeshFile = useCadStore((s) => s.importReferenceMeshFile);
  const referenceMeshes = useCadStore((s) => s.referenceMeshes);
  const updateReferenceMesh = useCadStore((s) => s.updateReferenceMesh);
  const deleteReferenceMesh = useCadStore((s) => s.deleteReferenceMesh);
  const showToast = useCadStore((s) => s.showToast);

  const [tab, setTab] = useState<'cad' | 'dxf' | 'mesh'>(sketchMode === 'editing' ? 'dxf' : 'cad');
  const [cadTarget, setCadTarget] = useState<'part_add' | 'part_replace' | 'assembly'>('part_add');
  const [unitScale, setUnitScale] = useState<number>(1.0);
  const [busy, setBusy] = useState(false);

  // DXF Staging Preview before committing into Active Sketch
  const [dxfStaging, setDxfStaging] = useState<{
    filename: string;
    b64: string;
    entityCount: number;
    widthMm: number;
    heightMm: number;
  } | null>(null);

  if (!open) return null;

  const handleCadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const b64 = await fileToBase64(file);
      await importCadToWorkspace({
        filename: file.name,
        content_base64: b64,
        scale: unitScale,
        target: cadTarget === 'assembly' ? 'assembly' : 'part',
        replace_part: cadTarget === 'part_replace',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDxfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const b64 = await fileToBase64(file);
      const parsed = await cadApi.importDxfSketch({ filename: file.name, content_base64: b64, scale: unitScale });
      setDxfStaging({
        filename: file.name,
        b64,
        entityCount: parsed.entity_count,
        widthMm: parsed.width_mm,
        heightMm: parsed.height_mm,
      });
    } catch (err) {
      showToast(`DXF parse error: ${err instanceof Error ? err.message : 'failed'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCommitDxf = async () => {
    if (!dxfStaging || !activeSketch) {
      showToast('Enter 2D Sketch Mode first to insert imported DXF entities.');
      return;
    }
    setBusy(true);
    try {
      const parsed = await cadApi.importDxfSketch({
        filename: dxfStaging.filename,
        content_base64: dxfStaging.b64,
        scale: unitScale,
      });
      await mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...parsed.entities],
        constraints: doc.constraints,
      }));
      showToast(`Inserted ${parsed.entity_count} editable 2D entities from ${dxfStaging.filename}.`);
      setDxfStaging(null);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleMeshFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const b64 = await fileToBase64(file);
      await importReferenceMeshFile(file.name, b64, unitScale);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[520px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <FileUp className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">Import CAD Solids, DXF Sketches &amp; Meshes</h2>
              <p className="text-[10.5px] text-cad-textMuted">
                STEP/IGES B-Rep BaseFeature · Editable 2D DXF · STL/OBJ Visual Reference
              </p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-cad-textMuted hover:text-cad-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-cad-border bg-cad-surface px-4 pt-1.5 text-[11.5px]">
          <button
            type="button"
            onClick={() => setTab('cad')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 font-semibold ${
              tab === 'cad' ? 'border-cad-accent text-cad-accent' : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            STEP / IGES Solid
          </button>
          <button
            type="button"
            onClick={() => setTab('dxf')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 font-semibold ${
              tab === 'dxf' ? 'border-cad-accent text-cad-accent' : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            DXF 2D Sketch
          </button>
          <button
            type="button"
            onClick={() => setTab('mesh')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 font-semibold ${
              tab === 'mesh' ? 'border-cad-accent text-cad-accent' : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            STL / OBJ Reference ({referenceMeshes.length})
          </button>
        </div>

        <div className="space-y-3 p-4 text-[11.5px]">
          {/* Common Unit Scale Selector */}
          <div className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-3 py-2">
            <span className="text-[11px] font-medium text-cad-text">Source Units / Scale</span>
            <div className="flex gap-1">
              {[
                { label: 'mm (1×)', val: 1.0 },
                { label: 'cm (10×)', val: 10.0 },
                { label: 'in (25.4×)', val: 25.4 },
                { label: 'm (1000×)', val: 1000.0 },
              ].map((u) => (
                <button
                  key={u.label}
                  type="button"
                  onClick={() => setUnitScale(u.val)}
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                    Math.abs(unitScale - u.val) < 1e-4
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                      : 'border-cad-border bg-cad-panel text-cad-textMuted'
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>

          {tab === 'cad' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['part_add', 'Add to Active Part', 'New solid body BaseFeature'],
                    ['part_replace', 'Replace Active Part', 'Start fresh from imported B-Rep'],
                    ['assembly', 'Place in Assembly', 'Insert as component instance'],
                  ] as const
                ).map(([id, title, sub]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCadTarget(id)}
                    className={`rounded border p-2 text-left ${
                      cadTarget === id
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-text'
                    }`}
                  >
                    <div className="font-semibold text-[11px]">{title}</div>
                    <div className="mt-0.5 text-[9.5px] text-cad-textMuted">{sub}</div>
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-cad-borderStrong bg-cad-surface p-6 text-center transition hover:border-cad-accent">
                <Upload className="h-6 w-6 text-cad-accent" />
                <span className="mt-2 font-semibold text-cad-text">
                  {busy ? 'Reading OpenCASCADE B-Rep Solid…' : 'Choose STEP (.step/.stp) or IGES (.igs/.iges) File'}
                </span>
                <span className="mt-1 text-[10px] text-cad-textMuted">
                  Imports as genuine editable B-Rep geometry — measure, sketch on faces, cut holes &amp; fillet immediately.
                </span>
                <input
                  type="file"
                  accept=".step,.stp,.igs,.iges"
                  disabled={busy}
                  onChange={(e) => void handleCadFile(e)}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {tab === 'dxf' && (
            <div className="space-y-3">
              {sketchMode !== 'editing' && (
                <div className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[10.5px] text-amber-700 dark:text-amber-300">
                  Tip: Enter <strong>2D Sketch Mode</strong> on any plane or planar face first so imported DXF geometry inserts directly into your active sketch.
                </div>
              )}

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-cad-borderStrong bg-cad-surface p-5 text-center transition hover:border-cad-accent">
                <PenTool className="h-5 w-5 text-cad-accent" />
                <span className="mt-1.5 font-semibold text-cad-text">
                  {busy ? 'Parsing DXF via ezdxf…' : 'Select 2D DXF File (.dxf)'}
                </span>
                <span className="mt-0.5 text-[10px] text-cad-textMuted">
                  Converts LINE, CIRCLE, ARC, LWPOLYLINE, and SPLINE entities into editable 2D sketch geometry.
                </span>
                <input
                  type="file"
                  accept=".dxf"
                  disabled={busy}
                  onChange={(e) => void handleDxfFile(e)}
                  className="hidden"
                />
              </label>

              {dxfStaging && (
                <div className="rounded-md border border-cad-accent/40 bg-cad-accentSoft p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cad-text">{dxfStaging.filename}</span>
                    <span className="font-mono text-[10.5px] font-semibold text-cad-accent">
                      {dxfStaging.entityCount} entities
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-cad-textMuted">
                    Scaled Bounding Box: {(dxfStaging.widthMm).toFixed(2)} × {(dxfStaging.heightMm).toFixed(2)} mm
                  </div>
                  <button
                    type="button"
                    disabled={busy || sketchMode !== 'editing'}
                    onClick={() => void handleCommitDxf()}
                    className="w-full rounded bg-cad-accent py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    Insert into Active Sketch ({activeSketch?.name ?? 'No Active Sketch'})
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'mesh' && (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-cad-borderStrong bg-cad-surface p-5 text-center transition hover:border-cad-accent">
                <Upload className="h-5 w-5 text-amber-600" />
                <span className="mt-1.5 font-semibold text-cad-text">
                  {busy ? 'Loading Reference Mesh…' : 'Load STL or OBJ Visual Reference Mesh'}
                </span>
                <span className="mt-0.5 text-[10px] text-cad-textMuted">
                  Renders as translucent reference overlay in the 3D viewport for reverse-engineering &amp; packaging checks.
                </span>
                <input
                  type="file"
                  accept=".stl,.obj"
                  disabled={busy}
                  onChange={(e) => void handleMeshFile(e)}
                  className="hidden"
                />
              </label>

              {referenceMeshes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                    Loaded Reference Meshes
                  </div>
                  {referenceMeshes.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-cad-text">{m.name}</div>
                        <div className="font-mono text-[9.5px] text-cad-textMuted">
                          {m.triangle_count.toLocaleString()} tris ·{' '}
                          {(m.bbox_max[0] - m.bbox_min[0]).toFixed(1)}×{(m.bbox_max[1] - m.bbox_min[1]).toFixed(1)}×{(m.bbox_max[2] - m.bbox_min[2]).toFixed(1)} mm
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateReferenceMesh(m.id, { visible: !m.visible })}
                          className="rounded p-1 text-cad-textMuted hover:text-cad-text"
                          title="Toggle Visibility"
                        >
                          {m.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteReferenceMesh(m.id)}
                          className="rounded p-1 text-cad-textMuted hover:text-red-500"
                          title="Remove Reference Mesh"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-cad-border bg-cad-surface px-4 py-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-4 py-1 text-[11px] font-medium text-cad-text"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
