import React, { useEffect, useState } from 'react';
import { Box, Download, FileDown, FileSpreadsheet, Layers, X } from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';

type Format3D = 'step' | 'iges' | 'stl' | '3mf' | 'obj' | 'glb';
type MeshPreset = 'draft' | 'standard' | 'fine' | 'ultra_fine';

const FORMATS_3D: Array<{
  id: Format3D;
  label: string;
  ext: string;
  badge: string;
  desc: string;
  isMesh: boolean;
}> = [
  { id: 'step', label: 'STEP (AP214)', ext: '.step', badge: 'Exact B-Rep', desc: 'Industry standard solid & assembly exchange preserving transforms & colors', isMesh: false },
  { id: 'iges', label: 'IGES', ext: '.iges', badge: 'Exact B-Rep', desc: 'Classic CAD surface/solid exchange format', isMesh: false },
  { id: 'stl', label: 'STL', ext: '.stl', badge: '3D Print', desc: 'Binary or ASCII triangle mesh with configurable resolution presets', isMesh: true },
  { id: '3mf', label: '3MF', ext: '.3mf', badge: '3D Print', desc: 'Modern slicer format preserving mm units & multi-part grouping', isMesh: true },
  { id: 'obj', label: 'Wavefront OBJ', ext: '.obj', badge: 'Mesh', desc: 'Grouped triangle mesh with vertex normals for DCC & rendering', isMesh: true },
  { id: 'glb', label: 'glTF Binary (GLB)', ext: '.glb', badge: 'Web / PBR', desc: 'Compact binary glTF 2.0 with PBR metallic-roughness materials', isMesh: true },
];

export const ExportModal: React.FC = () => {
  const open = useCadStore((s) => s.exportModalOpen);
  const setOpen = useCadStore((s) => s.setExportModalOpen);
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const showToast = useCadStore((s) => s.showToast);

  const [tab, setTab] = useState<'3d' | 'drawing'>(workspaceMode === 'drawing' ? 'drawing' : '3d');
  const [scope, setScope] = useState<'part' | 'assembly'>(workspaceMode === 'assembly' ? 'assembly' : 'part');
  const [format3d, setFormat3d] = useState<Format3D>('step');
  const [preset, setPreset] = useState<MeshPreset>('standard');
  const [stlBinary, setStlBinary] = useState(true);
  const [customLin, setCustomLin] = useState('');
  const [customAng, setCustomAng] = useState('');

  const [drawFmt, setDrawFmt] = useState<'pdf' | 'dxf' | 'svg'>('pdf');
  const [allSheetsPdf, setAllSheetsPdf] = useState(true);

  useEffect(() => {
    if (open) {
      setTab(workspaceMode === 'drawing' ? 'drawing' : '3d');
      setScope(workspaceMode === 'assembly' ? 'assembly' : 'part');
    }
  }, [open, workspaceMode]);

  if (!open) return null;

  const selectedMeta = FORMATS_3D.find((f) => f.id === format3d)!;

  const handleDownload3d = () => {
    const url = cadApi.get3dExportUrl({
      format: format3d,
      scope,
      preset,
      binary: stlBinary,
      linearDeflection: customLin ? Number(customLin) : undefined,
      angularDeflection: customAng ? Number(customAng) : undefined,
    });
    window.open(url, '_blank');
    showToast(`Exporting ${scope === 'part' ? 'Active Part' : 'Assembly'} as ${selectedMeta.label}…`);
    setOpen(false);
  };

  const handleDownloadDrawing = () => {
    const sid = drawFmt === 'pdf' && allSheetsPdf ? null : activeSheetId;
    const url = cadApi.getDrawingExportUrl(drawFmt, sid);
    window.open(url, '_blank');
    showToast(`Exporting 2D Drawing as ${drawFmt.toUpperCase()}…`);
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[540px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <FileDown className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">Export CAD &amp; Manufacturing Files</h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Exact OpenCASCADE B-Rep, 3D-Printing Mesh &amp; 1:1 Vector Drawing Output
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
            onClick={() => setTab('3d')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 font-semibold transition ${
              tab === '3d' ? 'border-cad-accent text-cad-accent' : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            3D CAD &amp; Mesh
          </button>
          <button
            type="button"
            onClick={() => setTab('drawing')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 font-semibold transition ${
              tab === 'drawing' ? 'border-cad-accent text-cad-accent' : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            2D Drawing Sheet
          </button>
        </div>

        {tab === '3d' ? (
          <div className="space-y-3 p-4 text-[11.5px]">
            {/* Scope */}
            <div className="flex items-center justify-between rounded border border-cad-border bg-cad-surface px-3 py-2">
              <span className="font-medium text-cad-text">Export Source</span>
              <div className="flex gap-1.5">
                {(['part', 'assembly'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setScope(sc)}
                    className={`rounded border px-3 py-1 text-[11px] font-semibold capitalize ${
                      scope === sc
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-panel text-cad-textMuted'
                    }`}
                  >
                    {sc === 'part' ? 'Active Part' : 'Full Assembly'}
                  </button>
                ))}
              </div>
            </div>

            {/* Format Grid */}
            <div className="grid grid-cols-2 gap-1.5">
              {FORMATS_3D.map((f) => {
                const active = format3d === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFormat3d(f.id)}
                    className={`rounded-md border p-2.5 text-left transition ${
                      active
                        ? 'border-cad-accent bg-cad-accentSoft ring-1 ring-cad-accent/30'
                        : 'border-cad-border bg-cad-surface hover:border-cad-borderStrong'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`font-semibold ${active ? 'text-cad-accent' : 'text-cad-text'}`}>{f.label}</span>
                      <span className="rounded bg-cad-panel px-1.5 py-0.5 font-mono text-[9.5px] text-cad-textMuted border border-cad-border">
                        {f.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-cad-textMuted">{f.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Mesh Resolution Controls (STL, 3MF, OBJ, GLB) */}
            {selectedMeta.isMesh && (
              <div className="space-y-2 rounded-md border border-cad-border bg-cad-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                    Tessellation Quality Preset
                  </span>
                  {format3d === 'stl' && (
                    <div className="flex items-center gap-1 text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => setStlBinary(true)}
                        className={`rounded border px-2 py-0.5 font-mono ${stlBinary ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold' : 'border-cad-border bg-cad-panel text-cad-textMuted'}`}
                      >
                        Binary
                      </button>
                      <button
                        type="button"
                        onClick={() => setStlBinary(false)}
                        className={`rounded border px-2 py-0.5 font-mono ${!stlBinary ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold' : 'border-cad-border bg-cad-panel text-cad-textMuted'}`}
                      >
                        ASCII
                      </button>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ['draft', 'Draft', '0.45 mm'],
                      ['standard', 'Standard', '0.12 mm'],
                      ['fine', 'Fine', '0.04 mm'],
                      ['ultra_fine', 'Ultra-Fine', '0.015 mm'],
                    ] as const
                  ).map(([id, lbl, tol]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setPreset(id);
                        setCustomLin('');
                        setCustomAng('');
                      }}
                      className={`rounded border py-1.5 text-center ${
                        preset === id && !customLin
                          ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                          : 'border-cad-border bg-cad-panel text-cad-textMuted'
                      }`}
                    >
                      <div className="text-[10.5px]">{lbl}</div>
                      <div className="font-mono text-[9px] opacity-75">{tol}</div>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Custom Linear Deflection (mm)
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Auto from preset"
                      value={customLin}
                      onChange={(e) => setCustomLin(e.target.value)}
                      className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[11px] text-cad-text"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10px] text-cad-textMuted">
                    Custom Angular Deflection (rad)
                    <input
                      type="number"
                      step="0.02"
                      placeholder="Auto from preset"
                      value={customAng}
                      onChange={(e) => setCustomAng(e.target.value)}
                      className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[11px] text-cad-text"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 p-4 text-[11.5px]">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['pdf', 'Vector PDF', 'True 1:1 mm print sheet via ReportLab'],
                  ['dxf', 'Layered DXF', 'CAD layers: VISIBLE, HIDDEN, CENTER, HATCH, DIMS'],
                  ['svg', 'Vector SVG', 'Clean 1:1 mm scalable drawing SVG'],
                ] as const
              ).map(([id, title, desc]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDrawFmt(id)}
                  className={`rounded-md border p-2.5 text-left transition ${
                    drawFmt === id
                      ? 'border-cad-accent bg-cad-accentSoft'
                      : 'border-cad-border bg-cad-surface hover:border-cad-borderStrong'
                  }`}
                >
                  <div className={`font-semibold ${drawFmt === id ? 'text-cad-accent' : 'text-cad-text'}`}>{title}</div>
                  <p className="mt-1 text-[10px] text-cad-textMuted">{desc}</p>
                </button>
              ))}
            </div>

            {drawFmt === 'pdf' && (
              <label className="flex items-center gap-2 rounded border border-cad-border bg-cad-surface px-3 py-2 text-[11px] text-cad-text">
                <input
                  type="checkbox"
                  checked={allSheetsPdf}
                  onChange={(e) => setAllSheetsPdf(e.target.checked)}
                  className="accent-cad-accent"
                />
                Export all drawing sheets into a multi-page Vector PDF
              </label>
            )}

            <div className="flex items-center gap-2 rounded border border-cad-border bg-cad-surface px-3 py-2 text-[10.5px] text-cad-textMuted">
              <Layers className="h-3.5 w-3.5 text-cad-accent shrink-0" />
              <span>
                Tip: For direct Laser/CNC flat profiles, right-click any Sketch in the Model Browser or click any planar 3D Face to export 1:1 DXF/SVG.
              </span>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] text-cad-textMuted hover:text-cad-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={tab === '3d' ? handleDownload3d : handleDownloadDrawing}
            className="flex items-center gap-1.5 rounded bg-cad-accent px-4 py-1 text-[11.5px] font-semibold text-white hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            Export {tab === '3d' ? selectedMeta.ext.toUpperCase() : `.${drawFmt.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
};
