import React from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import { DrawingCanvas } from './DrawingCanvas';
import { BaseViewModal, SheetSetupModal, TitleBlockModal } from './DrawingModals';

export const DrawingWorkspace: React.FC = () => {
  const drawing = useCadStore((s) => s.drawing);
  const drawingLoading = useCadStore((s) => s.drawingLoading);
  const loadDrawing = useCadStore((s) => s.loadDrawing);
  const updateAllDrawingViews = useCadStore((s) => s.updateAllDrawingViews);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <DrawingCanvas />
      <BaseViewModal />
      <SheetSetupModal />
      <TitleBlockModal />

      {/* Stale Drawing Views Alert Banner */}
      {drawing?.is_stale && (
        <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <div className="flex items-center gap-2.5 rounded-md border border-amber-500/60 bg-amber-950/90 px-3.5 py-1.5 text-[11px] font-medium text-amber-100 shadow-lg backdrop-blur-sm">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>3D Part or Assembly changed — HLR drawing views are out of date.</span>
            <button
              type="button"
              onClick={() => void updateAllDrawingViews()}
              className="flex items-center gap-1 rounded bg-amber-500 px-2 py-0.5 text-[10.5px] font-semibold text-slate-950 hover:bg-amber-400"
            >
              <RefreshCw className="h-3 w-3" />
              Update Views
            </button>
          </div>
        </div>
      )}

      {/* Initial / Computing HLR Overlay */}
      {drawingLoading && (
        <div className="pointer-events-none absolute left-1/2 bottom-12 z-30 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full border border-cad-accent/40 bg-cad-panel/95 px-3.5 py-1.5 text-[11px] font-medium text-cad-accent shadow-lg backdrop-blur-sm">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Computing OpenCASCADE HLRBRep Vector Projection…</span>
          </div>
        </div>
      )}

      {/* Fallback Load Prompt */}
      {!drawingLoading && !drawing && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-cad-bg/60 p-4 backdrop-blur-[2px]">
          <div className="rounded-lg border border-cad-borderStrong bg-cad-panel p-4 text-center shadow-xl">
            <p className="text-[12px] font-medium text-cad-text">
              2D Technical Drawing Studio not loaded yet.
            </p>
            <button
              type="button"
              onClick={() => void loadDrawing()}
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-cad-accent px-3 py-1.5 text-[11.5px] font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Generate HLR Sheets
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
