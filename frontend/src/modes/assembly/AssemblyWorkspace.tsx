import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Expand,
  Loader2,
  RefreshCw,
  Scissors,
  X,
} from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import { AssemblyViewport } from '../../viewport/AssemblyViewport';
import { AxisTriad } from '../../viewport/AxisTriad';
import { ViewCube } from '../../viewport/ViewCube';
import { SectionAndMeasureOverlay } from '../../components/viewport/SectionAndMeasureOverlay';
import { DriveBar } from './DriveBar';
import { RelationDialog } from './RelationDialog';

export const AssemblyWorkspace: React.FC = () => {
  const assembly = useCadStore((s) => s.assembly);
  const assemblyLoading = useCadStore((s) => s.assemblyLoading);
  const loadAssembly = useCadStore((s) => s.loadAssembly);
  const explodePanelOpen = useCadStore((s) => s.explodePanelOpen);
  const setExplodePanelOpen = useCadStore((s) => s.setExplodePanelOpen);
  const setAssemblyExplode = useCadStore((s) => s.setAssemblyExplode);
  const interferencePanelOpen = useCadStore((s) => s.interferencePanelOpen);
  const setInterferencePanelOpen = useCadStore((s) => s.setInterferencePanelOpen);
  const runAssemblyInterferenceCheck = useCadStore((s) => s.runAssemblyInterferenceCheck);
  const setSelectedInstanceId = useCadStore((s) => s.setSelectedInstanceId);
  const isolatedInstanceId = useCadStore((s) => s.isolatedInstanceId);
  const toggleIsolateInstance = useCadStore((s) => s.toggleIsolateInstance);

  const explodePct = Math.round((assembly?.explode_factor ?? 0) * 100);
  const interferences = assembly?.interferences ?? [];

  return (
    <div className="relative h-full w-full overflow-hidden">
      <AssemblyViewport />
      <RelationDialog />
      <DriveBar />
      <SectionAndMeasureOverlay />
      <ViewCube />
      <AxisTriad />

      {/* Solver Conflict Banner */}
      {assembly && assembly.solver_status === 'conflicting' && (
        <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-md border border-red-500/60 bg-red-950/90 px-3.5 py-1.5 text-[11px] font-medium text-red-100 shadow-lg backdrop-blur-sm">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{assembly.solver_message || 'Conflicting assembly constraint detected.'}</span>
          </div>
        </div>
      )}

      {/* Isolated Component Banner */}
      {isolatedInstanceId && assembly && (
        <div className="absolute left-3.5 top-3 z-20 flex items-center gap-2 rounded-md border border-cad-accent/50 bg-cad-panel/95 px-2.5 py-1 text-[11px] shadow-md backdrop-blur-sm">
          <span className="font-semibold text-cad-accent">
            Isolated:{' '}
            {assembly.components.find((i) => i.instance_id === isolatedInstanceId)?.name ??
              isolatedInstanceId}
          </span>
          <button
            type="button"
            onClick={() => toggleIsolateInstance(null)}
            className="rounded border border-cad-border bg-cad-surface px-1.5 py-0.5 text-[10px] font-medium text-cad-text hover:border-cad-accent hover:text-cad-accent"
          >
            Exit Isolate
          </button>
        </div>
      )}

      {/* Floating Exploded View Slider Pill */}
      {explodePanelOpen && assembly && (
        <div className="absolute right-4 top-[148px] z-20 w-[250px] rounded-lg border border-cad-borderStrong bg-cad-panel/95 p-3 shadow-xl backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-cad-text">
              <Expand className="h-3.5 w-3.5 text-cad-accent" />
              Exploded View
            </span>
            <button
              type="button"
              onClick={() => setExplodePanelOpen(false)}
              className="rounded p-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              step={2}
              value={explodePct}
              onChange={(e) => void setAssemblyExplode(Number(e.target.value) / 100)}
              className="flex-1 accent-cad-accent"
            />
            <span className="w-10 text-right font-mono-num text-[11px] font-semibold text-cad-accent">
              {explodePct}%
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => void setAssemblyExplode(0)}
              className="flex-1 rounded border border-cad-border bg-cad-surface py-1 text-[10.5px] font-medium text-cad-textMuted hover:text-cad-text"
            >
              Collapse (0%)
            </button>
            <button
              type="button"
              onClick={() => void setAssemblyExplode(1)}
              className="flex-1 rounded border border-cad-accent/40 bg-cad-accentSoft py-1 text-[10.5px] font-semibold text-cad-accent hover:brightness-105"
            >
              Full (100%)
            </button>
          </div>
          <p className="mt-2 text-[9.5px] leading-snug text-cad-textSubtle">
            Dashed trail lines show disassembly vectors. Select any component to customize per-part explode offset in the Inspector.
          </p>
        </div>
      )}

      {/* Floating Interference Check Results Card */}
      {interferencePanelOpen && assembly && (
        <div className="absolute left-3.5 bottom-16 z-20 w-[320px] max-w-[92vw] rounded-lg border border-cad-borderStrong bg-cad-panel/95 shadow-xl backdrop-blur-sm">
          <div className="flex items-center justify-between border-b border-cad-border px-3 py-2">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-cad-text">
              <Scissors className="h-3.5 w-3.5 text-red-500" />
              OpenCASCADE Interference Check
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void runAssemblyInterferenceCheck()}
                title="Re-run BRepAlgoAPI_Common check"
                className="rounded p-1 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInterferencePanelOpen(false)}
                className="rounded p-1 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[220px] overflow-y-auto p-2.5 text-[11px]">
            {interferences.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">0 Interferences Detected</div>
                  <div className="text-[10px] opacity-85">
                    All non-suppressed solids clear via exact B-Rep boolean intersection.
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-red-500">
                  {interferences.length} Colliding Pair{interferences.length === 1 ? '' : 's'} (Highlighted in Crimson)
                </div>
                {interferences.map((pair, idx) => (
                  <div
                    key={`${pair.instance_a}-${pair.instance_b}-${idx}`}
                    onClick={() => setSelectedInstanceId(pair.instance_a)}
                    className="cursor-pointer rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 transition hover:bg-red-500/15"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-cad-text">
                        {pair.name_a} ↔ {pair.name_b}
                      </span>
                      <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-white">
                        {pair.volume_mm3.toFixed(2)} mm³
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Initial Loading Overlay */}
      {assemblyLoading && !assembly && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-cad-bg/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-2.5 rounded-lg border border-cad-border bg-cad-panel px-4 py-3 shadow-lg">
            <Loader2 className="h-4 w-4 animate-spin text-cad-accent" />
            <span className="text-[12px] font-medium text-cad-text">
              Solving OpenCASCADE Assembly &amp; Kinematics…
            </span>
          </div>
        </div>
      )}

      {/* Retry Overlay if Assembly failed to load */}
      {!assemblyLoading && !assembly && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-cad-bg/60 p-4 backdrop-blur-[2px]">
          <div className="rounded-lg border border-cad-borderStrong bg-cad-panel p-4 text-center shadow-xl">
            <p className="text-[12px] font-medium text-cad-text">
              Assembly workspace not loaded yet.
            </p>
            <button
              type="button"
              onClick={() => void loadAssembly()}
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-cad-accent px-3 py-1.5 text-[11.5px] font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Load Assembly
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
