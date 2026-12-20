import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Layers, Settings2, Square, X } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type {
  PaperOrientation,
  PaperSize,
  ProjectionStandard,
  TitleBlockData,
  ViewOrientation,
  ViewSource,
  ViewStyle,
} from '../../types/drawing';

const SCALE_PRESETS = [
  { label: '1:1', value: 1.0 },
  { label: '1:1.5', value: 0.68 },
  { label: '1:2', value: 0.5 },
  { label: '1:5', value: 0.2 },
  { label: '2:1', value: 2.0 },
];

export const BaseViewModal: React.FC = () => {
  const open = useCadStore((s) => s.baseViewModalOpen);
  const setOpen = useCadStore((s) => s.setBaseViewModalOpen);
  const addBaseDrawingView = useCadStore((s) => s.addBaseDrawingView);
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);

  const [source, setSource] = useState<ViewSource>('part');
  const [orientation, setOrientation] = useState<ViewOrientation>('front');
  const [scale, setScale] = useState<number>(1.0);
  const [style, setStyle] = useState<ViewStyle>('hidden_lines');
  const [showTangent, setShowTangent] = useState(true);

  if (!open) return null;
  const sheet = drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[420px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-cad-text">
            <Square className="h-4 w-4 text-cad-accent" />
            Place Base View (OpenCASCADE HLR)
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-[11.5px]">
          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">
              3D Model Source
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['part', 'Active Part'],
                  ['assembly', 'Assembly'],
                  ['assembly_exploded', 'Exploded'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSource(val)}
                  className={`rounded border py-1.5 text-[11px] font-medium transition ${
                    source === val
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">
              View Orientation
            </label>
            <div className="grid grid-cols-4 gap-1">
              {(['front', 'top', 'right', 'left', 'back', 'bottom', 'iso', 'iso_back'] as ViewOrientation[]).map(
                (ori) => (
                  <button
                    key={ori}
                    type="button"
                    onClick={() => setOrientation(ori)}
                    className={`rounded border py-1 text-[10.5px] font-medium uppercase transition ${
                      orientation === ori
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                    }`}
                  >
                    {ori.replace('_', ' ')}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">
                Scale Preset / Custom
              </label>
              <div className="flex flex-wrap gap-1 mb-1.5">
                {SCALE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setScale(p.value)}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                      Math.abs(scale - p.value) < 0.02
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                type="number"
                step="0.1"
                min={0.1}
                max={10}
                value={scale}
                onChange={(e) => setScale(Math.max(0.1, Number(e.target.value) || 1))}
                className="w-full rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-[11px] text-cad-text"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">
                Display Style
              </label>
              <div className="space-y-1">
                {(
                  [
                    ['hidden_lines', 'Hidden Lines'],
                    ['no_hidden_lines', 'No Hidden Lines'],
                    ['shaded', 'Shaded + Edges'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setStyle(val)}
                    className={`block w-full rounded border px-2 py-1 text-left text-[10.5px] font-medium ${
                      style === val
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px] text-cad-text">
            <input
              type="checkbox"
              checked={showTangent}
              onChange={(e) => setShowTangent(e.target.checked)}
              className="accent-cad-accent"
            />
            Show smooth tangent edges (fillet seams)
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] font-medium text-cad-textMuted hover:text-cad-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              void addBaseDrawingView({
                source,
                orientation,
                scale,
                style,
                show_tangent_edges: showTangent,
                x: (sheet?.width_mm ?? 420) * 0.45,
                y: (sheet?.height_mm ?? 297) * 0.45,
              })
            }
            className="rounded bg-cad-accent px-4 py-1 text-[11px] font-semibold text-white hover:brightness-110"
          >
            Place View
          </button>
        </div>
      </div>
    </div>
  );
};

export const SheetSetupModal: React.FC = () => {
  const open = useCadStore((s) => s.sheetSetupModalOpen);
  const setOpen = useCadStore((s) => s.setSheetSetupModalOpen);
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const updateActiveDrawingSheet = useCadStore((s) => s.updateActiveDrawingSheet);

  const sheet = drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0];
  const [name, setName] = useState(sheet?.name ?? 'Sheet 1');
  const [paperSize, setPaperSize] = useState<PaperSize>(sheet?.paper_size ?? 'A3');
  const [orientation, setOrientation] = useState<PaperOrientation>(sheet?.orientation ?? 'landscape');
  const [standard, setStandard] = useState<ProjectionStandard>(sheet?.projection_standard ?? 'first_angle');

  useEffect(() => {
    if (sheet && open) {
      setName(sheet.name);
      setPaperSize(sheet.paper_size);
      setOrientation(sheet.orientation);
      setStandard(sheet.projection_standard);
    }
  }, [sheet, open]);

  if (!open || !sheet) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[400px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-cad-text">
            <Settings2 className="h-4 w-4 text-cad-accent" />
            Sheet Setup (ISO / DIN / ANSI)
          </span>
          <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-cad-textMuted hover:text-cad-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-[11.5px]">
          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">Sheet Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-cad-border bg-cad-surface px-2.5 py-1.5 text-cad-text"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">Paper Standard &amp; Size</label>
            <div className="grid grid-cols-4 gap-1">
              {(['A4', 'A3', 'A2', 'A1', 'ANSI_A', 'ANSI_B', 'ANSI_C', 'ANSI_D'] as PaperSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaperSize(sz)}
                  className={`rounded border py-1 font-mono text-[10.5px] font-medium ${
                    paperSize === sz
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted hover:text-cad-text'
                  }`}
                >
                  {sz.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">Orientation</label>
              <div className="flex gap-1">
                {(['landscape', 'portrait'] as PaperOrientation[]).map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setOrientation(o)}
                    className={`flex-1 rounded border py-1 capitalize ${
                      orientation === o
                        ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                        : 'border-cad-border bg-cad-surface text-cad-textMuted'
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-cad-textMuted">Projection Angle</label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setStandard('first_angle')}
                  className={`flex-1 rounded border py-1 text-[10.5px] ${
                    standard === 'first_angle'
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted'
                  }`}
                >
                  1st (ISO)
                </button>
                <button
                  type="button"
                  onClick={() => setStandard('third_angle')}
                  className={`flex-1 rounded border py-1 text-[10.5px] ${
                    standard === 'third_angle'
                      ? 'border-cad-accent bg-cad-accentSoft text-cad-accent font-semibold'
                      : 'border-cad-border bg-cad-surface text-cad-textMuted'
                  }`}
                >
                  3rd (ANSI)
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] text-cad-textMuted"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void updateActiveDrawingSheet({
                name,
                paper_size: paperSize,
                orientation,
                projection_standard: standard,
              });
              setOpen(false);
            }}
            className="rounded bg-cad-accent px-4 py-1 text-[11px] font-semibold text-white"
          >
            Apply Sheet Setup
          </button>
        </div>
      </div>
    </div>
  );
};

export const TitleBlockModal: React.FC = () => {
  const open = useCadStore((s) => s.titleBlockModalOpen);
  const setOpen = useCadStore((s) => s.setTitleBlockModalOpen);
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const updateActiveDrawingSheet = useCadStore((s) => s.updateActiveDrawingSheet);

  const sheet = drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0];
  const [draft, setDraft] = useState<TitleBlockData | null>(null);

  useEffect(() => {
    if (sheet && open) {
      setDraft({ ...sheet.title_block });
    }
  }, [sheet, open]);

  if (!open || !sheet || !draft) return null;

  const field = (key: keyof TitleBlockData, label: string) => (
    <label className="flex flex-col gap-0.5 text-[10.5px] text-cad-textMuted">
      {label}
      <input
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className="rounded border border-cad-border bg-cad-surface px-2 py-1 text-[11.5px] text-cad-text"
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[480px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-cad-text">
            <FileSpreadsheet className="h-4 w-4 text-cad-accent" />
            Edit Engineering Title Block
          </span>
          <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-cad-textMuted hover:text-cad-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 p-4">
          <div className="col-span-2">{field('title', 'Drawing Title')}</div>
          {field('drawing_no', 'Drawing Number')}
          {field('company', 'Company / Studio')}
          {field('material', 'Material')}
          {field('mass', 'Mass')}
          {field('scale', 'Primary Scale')}
          {field('revision', 'Revision')}
          {field('author', 'Drawn By / Author')}
          {field('date', 'Date')}
          <div className="col-span-2">{field('notes', 'General Tolerance / Sheet Note')}</div>
        </div>

        <div className="flex justify-end gap-2 border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-3 py-1 text-[11px] text-cad-textMuted"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void updateActiveDrawingSheet({ title_block: draft });
              setOpen(false);
            }}
            className="flex items-center gap-1.5 rounded bg-cad-accent px-4 py-1 text-[11px] font-semibold text-white"
          >
            <Layers className="h-3.5 w-3.5" />
            Save Title Block
          </button>
        </div>
      </div>
    </div>
  );
};
