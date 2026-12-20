import React from 'react';
import { AlertTriangle, CheckCircle2, Filter, Loader2, WifiOff } from 'lucide-react';
import { formatLengthValue } from '../api/cadApi';
import { useCadStore } from '../state/useCadStore';
import type { SelectionFilter } from '../types/cad';

const FILTER_OPTIONS: Array<{ id: SelectionFilter; label: string }> = [
  { id: 'smart', label: 'Smart' },
  { id: 'faces', label: 'Faces' },
  { id: 'edges', label: 'Edges' },
  { id: 'vertices', label: 'Vertices' },
  { id: 'bodies', label: 'Bodies' },
];

export const StatusBar: React.FC = () => {
  const activeTool = useCadStore((s) => s.activeTool);
  const toolHint = useCadStore((s) => s.toolHint);
  const cursorCoords = useCadStore((s) => s.cursorCoords);
  const selectionFilter = useCadStore((s) => s.selectionFilter);
  const setSelectionFilter = useCadStore((s) => s.setSelectionFilter);
  const units = useCadStore((s) => s.units);
  const toggleUnits = useCadStore((s) => s.toggleUnits);
  const backendStatus = useCadStore((s) => s.backendStatus);
  const backendInfo = useCadStore((s) => s.backendInfo);
  const loadInitialData = useCadStore((s) => s.loadInitialData);

  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const sketchSolving = useCadStore((s) => s.sketchSolving);

  const dofBadge = (() => {
    if (sketchMode !== 'editing' || !activeSketch) return null;
    if (sketchSolving) {
      return (
        <span className="flex items-center gap-1 rounded bg-cad-accentSoft px-2 py-0.5 font-mono text-[10px] font-semibold text-cad-accent">
          <Loader2 className="h-3 w-3 animate-spin" />
          Solving…
        </span>
      );
    }
    if (activeSketch.status === 'conflicting' || activeSketch.status === 'over_constrained') {
      return (
        <span className="flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-600 dark:text-red-400">
          <AlertTriangle className="h-3 w-3" />
          {activeSketch.status === 'conflicting' ? 'Conflicting' : 'Over-Constrained'}
        </span>
      );
    }
    if (activeSketch.status === 'fully_constrained' && activeSketch.entities.length > 0) {
      return (
        <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-cad-constrained">
          <CheckCircle2 className="h-3 w-3" />
          Fully Constrained
        </span>
      );
    }
    return (
      <span className="rounded bg-cad-accentSoft px-2 py-0.5 font-mono text-[10px] font-semibold text-cad-accent">
        {activeSketch.dof} Dimension{activeSketch.dof === 1 ? '' : 's'} Needed
      </span>
    );
  })();

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-cad-border bg-cad-panel px-2.5 text-[11px] text-cad-textMuted">
      {/* Left: Active Tool & Context Hint */}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <span className="shrink-0 rounded bg-cad-accentSoft px-1.5 py-0.5 text-[10px] font-semibold text-cad-accent">
          {activeTool}
        </span>
        <span className="truncate text-cad-textMuted">{toolHint}</span>
      </div>

      {/* Right: Live DOF Counter (in Sketch Mode), Cursor Coords, Selection Filter, Units, OCCT Status */}
      <div className="flex shrink-0 items-center gap-2.5">
        {dofBadge && <div className="border-l border-cad-border pl-2.5">{dofBadge}</div>}

        {/* Live 3D / Sketch UV Cursor Readout */}
        <div className="hidden items-center gap-2 border-l border-cad-border pl-2.5 font-mono-num text-[10.5px] lg:flex">
          <span className="text-red-500 font-semibold">{sketchMode === 'editing' ? 'U' : 'X'}</span>
          <span className="w-14 text-right text-cad-text">
            {cursorCoords ? formatLengthValue(cursorCoords[0], units) : '—'}
          </span>
          <span className="text-emerald-600 font-semibold">{sketchMode === 'editing' ? 'V' : 'Y'}</span>
          <span className="w-14 text-right text-cad-text">
            {cursorCoords ? formatLengthValue(cursorCoords[1], units) : '—'}
          </span>
          {sketchMode !== 'editing' && (
            <>
              <span className="text-blue-500 font-semibold">Z</span>
              <span className="w-14 text-right text-cad-text">
                {cursorCoords ? formatLengthValue(cursorCoords[2], units) : '—'}
              </span>
            </>
          )}
        </div>

        {/* Selection Filter (in 3D mode) */}
        {sketchMode === 'none' && (
          <div className="flex items-center gap-1 border-l border-cad-border pl-2.5">
            <Filter className="h-3 w-3 text-cad-textSubtle" />
            <select
              aria-label="Selection Filter"
              value={selectionFilter}
              onChange={(e) => setSelectionFilter(e.target.value as SelectionFilter)}
              className="cursor-pointer rounded border border-cad-border bg-cad-surface px-1.5 py-0.5 text-[10.5px] font-medium text-cad-text outline-none hover:border-cad-accent"
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Unit Indicator */}
        <button
          type="button"
          onClick={toggleUnits}
          title="Switch Display Units (mm / in)"
          className="border-l border-cad-border pl-2.5 font-mono text-[10.5px] font-semibold text-cad-text hover:text-cad-accent"
        >
          {units === 'mm' ? 'mm (ISO)' : 'in (ANSI)'}
        </button>

        {/* Backend Connection Status */}
        <div className="flex items-center border-l border-cad-border pl-2.5">
          {backendStatus === 'connected' && (
            <span
              className="flex items-center gap-1 text-[10.5px] font-medium text-cad-constrained"
              title={`Engine: ${backendInfo?.engine ?? 'OpenCASCADE'} · CadQuery ${backendInfo?.cadquery_version ?? ''}`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                OCCT {backendInfo?.cadquery_version ? `CQ ${backendInfo.cadquery_version}` : 'Ready'}
              </span>
            </span>
          )}
          {backendStatus === 'connecting' && (
            <span className="flex items-center gap-1 text-[10.5px] text-cad-textMuted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cad-accent" />
              <span>Connecting…</span>
            </span>
          )}
          {backendStatus === 'error' && (
            <button
              type="button"
              onClick={() => void loadInitialData()}
              className="flex items-center gap-1 text-[10.5px] font-medium text-red-500 hover:underline"
              title="Click to reconnect to Python OpenCASCADE backend"
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Kernel Offline</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
};
