import React from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import { AxisTriad } from '../../viewport/AxisTriad';
import { CadViewport } from '../../viewport/CadViewport';
import { ViewCube } from '../../viewport/ViewCube';
import { SectionAndMeasureOverlay } from '../../components/viewport/SectionAndMeasureOverlay';
import { SketchOverlay } from '../sketch/SketchOverlay';
import { ContextMiniToolbar } from './ContextMiniToolbar';
import { FeatureDialog } from './FeatureDialog';

export const PartWorkspace: React.FC = () => {
  const loadingPart = useCadStore((s) => s.loadingPart);
  const rebuilding = useCadStore((s) => s.rebuilding);
  const partError = useCadStore((s) => s.partError);
  const part = useCadStore((s) => s.part);
  const loadInitialData = useCadStore((s) => s.loadInitialData);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <CadViewport />
      <SketchOverlay />
      <ContextMiniToolbar />
      <FeatureDialog />
      <SectionAndMeasureOverlay />
      <ViewCube />
      <AxisTriad />

      {/* Initial Loading Overlay */}
      {loadingPart && !part && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-cad-bg/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-2.5 rounded-lg border border-cad-border bg-cad-panel px-4 py-3 shadow-lg">
            <Loader2 className="h-4 w-4 animate-spin text-cad-accent" />
            <span className="text-[12px] font-medium text-cad-text">
              Tessellating OpenCASCADE B-Rep solid…
            </span>
          </div>
        </div>
      )}

      {/* Live Rebuild Indicator */}
      {rebuilding && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full border border-cad-accent/40 bg-cad-panel/95 px-3 py-1 text-[11px] font-medium text-cad-accent shadow-md backdrop-blur-sm">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Recomputing OpenCASCADE B-Rep…</span>
          </div>
        </div>
      )}

      {/* Backend Connection Error State */}
      {partError && !part && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-cad-bg/75 p-4 backdrop-blur-[2px]">
          <div className="max-w-md rounded-lg border border-cad-borderStrong bg-cad-panel p-5 shadow-xl">
            <div className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <h3 className="text-[13px] font-semibold text-cad-text">
                OpenCASCADE Kernel Service Unreachable
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-cad-textMuted">
              Start the Python FastAPI backend on <code className="font-mono text-cad-text">http://127.0.0.1:8000</code> so Datum CAD can compute real B-Rep geometry.
            </p>
            <div className="mt-2.5 rounded border border-cad-border bg-cad-surface px-2.5 py-1.5 font-mono text-[10.5px] text-cad-textMuted break-all">
              {partError}
            </div>
            <button
              type="button"
              onClick={() => void loadInitialData()}
              className="mt-3.5 flex items-center gap-1.5 rounded bg-cad-accent px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:brightness-110"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Connection
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
