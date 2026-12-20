import React from 'react';
import { FlipHorizontal2, Ruler, Scissors, X } from 'lucide-react';
import { formatLength } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';

export const SectionAndMeasureOverlay: React.FC = () => {
  const section = useCadStore((s) => s.sectionAnalysis);
  const updateSectionAnalysis = useCadStore((s) => s.updateSectionAnalysis);
  const activeTool = useCadStore((s) => s.activeTool);
  const setActiveTool = useCadStore((s) => s.setActiveTool);
  const measureResult = useCadStore((s) => s.measureResult);
  const clearMeasureResult = useCadStore((s) => s.clearMeasureResult);
  const units = useCadStore((s) => s.units);

  return (
    <>
      {/* Live 3D Section Analysis Floating Pill */}
      {section.enabled && (
        <div className="absolute left-3.5 top-3 z-20 w-[268px] rounded-lg border border-cad-borderStrong bg-cad-panel/95 p-3 shadow-xl backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-cad-text">
              <Scissors className="h-3.5 w-3.5 text-amber-600" />
              3D Section Analysis
            </span>
            <button
              type="button"
              onClick={() => updateSectionAnalysis({ enabled: false })}
              className="rounded p-0.5 text-cad-textMuted hover:text-cad-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 mb-2">
            {(['xy', 'xz', 'yz'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => updateSectionAnalysis({ plane: p })}
                className={`rounded border py-1 font-mono text-[10.5px] font-semibold uppercase ${
                  section.plane === p
                    ? 'border-cad-accent bg-cad-accentSoft text-cad-accent'
                    : 'border-cad-border bg-cad-surface text-cad-textMuted'
                }`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              onClick={() => updateSectionAnalysis({ flipped: !section.flipped })}
              title="Flip Section Side"
              className={`flex items-center justify-center gap-1 rounded border py-1 text-[10px] font-semibold ${
                section.flipped
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-cad-border bg-cad-surface text-cad-textMuted'
              }`}
            >
              <FlipHorizontal2 className="h-3 w-3" />
              Flip
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="range"
              min={-80}
              max={160}
              step={1}
              value={section.offset}
              onChange={(e) => updateSectionAnalysis({ offset: Number(e.target.value) })}
              className="flex-1 accent-cad-accent"
            />
            <span className="w-14 text-right font-mono-num text-[10.5px] font-semibold text-cad-accent">
              {section.offset.toFixed(0)} mm
            </span>
          </div>
        </div>
      )}

      {/* Precision OpenCASCADE B-Rep Measure HUD Card */}
      {activeTool === 'Measure' && (
        <div className="absolute left-3.5 bottom-16 z-20 w-[300px] rounded-lg border border-cad-accent/45 bg-cad-panel/95 p-3 shadow-xl backdrop-blur-sm">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-cad-accent">
              <Ruler className="h-3.5 w-3.5" />
              Precision B-Rep Measure (OCCT)
            </span>
            <button
              type="button"
              onClick={() => {
                clearMeasureResult();
                setActiveTool('Select', 'Click faces or edges to inspect · Shift+Click to multi-select');
              }}
              className="rounded p-0.5 text-cad-textMuted hover:text-cad-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {!measureResult ? (
            <p className="text-[10.5px] text-cad-textMuted">
              Click any face, edge, or vertex — hold <kbd className="rounded border border-cad-border px-1 font-mono">Shift</kbd> and click a second entity for exact <code className="font-mono">BRepExtrema</code> distance, ΔX/ΔY/ΔZ, center-to-center &amp; angle.
            </p>
          ) : measureResult.mode === 'single' ? (
            <div className="rounded border border-cad-border bg-cad-surface px-2.5 py-2 font-mono text-[11.5px] font-semibold text-cad-text">
              {measureResult.summary}
            </div>
          ) : (
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between rounded border border-cad-accent/35 bg-cad-accentSoft px-2.5 py-1.5">
                <span className="font-medium text-cad-text">Min Distance</span>
                <span className="font-mono-num text-[13px] font-bold text-cad-accent">
                  {formatLength(measureResult.min_distance_mm ?? 0, units)}
                </span>
              </div>
              {measureResult.delta_mm && (
                <div className="grid grid-cols-3 gap-1 text-center font-mono-num text-[10px]">
                  <div className="rounded border border-cad-border bg-cad-surface py-1">
                    <span className="text-red-500 font-bold">ΔX </span>
                    {measureResult.delta_mm[0].toFixed(2)}
                  </div>
                  <div className="rounded border border-cad-border bg-cad-surface py-1">
                    <span className="text-emerald-600 font-bold">ΔY </span>
                    {measureResult.delta_mm[1].toFixed(2)}
                  </div>
                  <div className="rounded border border-cad-border bg-cad-surface py-1">
                    <span className="text-blue-500 font-bold">ΔZ </span>
                    {measureResult.delta_mm[2].toFixed(2)}
                  </div>
                </div>
              )}
              {measureResult.center_to_center_mm != null && (
                <div className="flex justify-between px-1 font-mono-num text-[10.5px]">
                  <span className="text-cad-textMuted">Center-to-Center</span>
                  <span className="font-semibold text-cad-text">
                    {formatLength(measureResult.center_to_center_mm, units)}
                  </span>
                </div>
              )}
              {measureResult.angle_deg != null && (
                <div className="flex justify-between px-1 font-mono-num text-[10.5px]">
                  <span className="text-cad-textMuted">Exact Angle</span>
                  <span className="font-semibold text-cad-text">
                    {measureResult.angle_deg.toFixed(2)}°
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
};
