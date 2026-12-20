import React, { useRef } from 'react';
import { Box, Plus, Upload, X } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';

export const PlaceComponentDialog: React.FC = () => {
  const open = useCadStore((s) => s.placeComponentModalOpen);
  const setOpen = useCadStore((s) => s.setPlaceComponentModalOpen);
  const assembly = useCadStore((s) => s.assembly);
  const placeAssemblyComponent = useCadStore((s) => s.placeAssemblyComponent);
  const importStepToAssembly = useCadStore((s) => s.importStepToAssembly);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open || !assembly) return null;

  const handleStepFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await importStepToAssembly(file.name, text);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="flex max-h-[82vh] w-[540px] max-w-[94vw] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">Place Component</h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Insert project parts (shared B-Rep instances) or import external STEP (.step/.stp) files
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

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {assembly.part_library.map((item) => (
            <div
              key={item.part_id}
              className="flex items-center justify-between gap-3 rounded-md border border-cad-border bg-cad-surface px-3 py-2 hover:border-cad-borderStrong"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-cad-text">
                  <span>{item.name}</span>
                  <span className="rounded bg-cad-panel px-1.5 py-0.5 text-[9.5px] font-medium text-cad-textMuted border border-cad-border">
                    {item.category}
                  </span>
                </div>
                <div className="text-[10.5px] text-cad-textMuted">{item.description}</div>
                <div className="font-mono text-[9.5px] text-cad-textSubtle">{item.material_name}</div>
              </div>
              <button
                type="button"
                onClick={() => void placeAssemblyComponent(item.part_id)}
                className="flex shrink-0 items-center gap-1 rounded bg-cad-accent px-3 py-1.5 text-[11px] font-semibold text-white hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                Place
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2.5">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".step,.stp"
              onChange={(e) => void handleStepFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded border border-cad-accent/50 bg-cad-accentSoft px-3 py-1.5 text-[11px] font-semibold text-cad-accent hover:brightness-110"
            >
              <Upload className="h-3.5 w-3.5" />
              Import External STEP (.step / .stp)
            </button>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-cad-border bg-cad-panel px-3 py-1.5 text-[11px] font-medium text-cad-textMuted"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
