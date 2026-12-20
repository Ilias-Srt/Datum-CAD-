import React, { useState } from 'react';
import {
  Archive,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  History,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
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
    reader.onerror = () => reject(new Error('Failed to read .datum archive'));
    reader.readAsDataURL(file);
  });
}

export const ProjectDashboardModal: React.FC = () => {
  const open = useCadStore((s) => s.projectModalOpen);
  const setOpen = useCadStore((s) => s.setProjectModalOpen);
  const summary = useCadStore((s) => s.projectSummary);
  const lastAutoSaveAt = useCadStore((s) => s.lastAutoSaveAt);
  const openDatumProjectFile = useCadStore((s) => s.openDatumProjectFile);
  const triggerAutoSave = useCadStore((s) => s.triggerAutoSave);
  const recoverAutoSave = useCadStore((s) => s.recoverAutoSave);
  const createNewBlankProject = useCadStore((s) => s.createNewBlankProject);
  const resetDemoProject = useCadStore((s) => s.resetDemoProject);
  const loadSliderCrankDemo = useCadStore((s) => s.loadSliderCrankDemo);
  const showToast = useCadStore((s) => s.showToast);

  const [newName, setNewName] = useState('Custom_Part_01');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleOpenDatum = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const b64 = await fileToBase64(file);
      await openDatumProjectFile(file.name, b64);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="w-[540px] max-w-[95vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                Project Dashboard &amp; Native `.datum` Persistence
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Portable ZIP bundling Part History, Assemblies, 2D Drawings, Parameters &amp; Custom Materials
              </p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-cad-textMuted hover:text-cad-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-4 text-[11.5px]">
          {/* Active Project Stats Card */}
          <div className="rounded-md border border-cad-border bg-cad-surface p-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                  Active Workspace Project
                </div>
                <div className="font-mono text-[13px] font-bold text-cad-text">
                  {summary?.project_name ?? 'Bracket_6061_T6'}.datum
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <a
                  href={cadApi.getProjectSaveUrl(summary?.project_name ?? 'Datum_Project')}
                  onClick={() => showToast('Downloading portable .datum project archive…')}
                  className="flex items-center gap-1.5 rounded bg-cad-accent px-3 py-1.5 text-[11px] font-semibold text-white hover:brightness-110"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save .datum
                </a>
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-cad-border bg-cad-panel px-3 py-1.5 text-[11px] font-semibold text-cad-text hover:border-cad-accent hover:text-cad-accent">
                  <FolderOpen className="h-3.5 w-3.5" />
                  {busy ? 'Opening…' : 'Open .datum'}
                  <input type="file" accept=".datum,.zip" onChange={(e) => void handleOpenDatum(e)} className="hidden" />
                </label>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[
                ['Part Features', summary?.feature_count ?? '—'],
                ['Asm Instances', summary?.component_count ?? '—'],
                ['Drawing Sheets', summary?.sheet_count ?? '—'],
                ['Custom Mats', summary?.custom_material_count ?? 0],
              ].map(([lbl, val]) => (
                <div key={String(lbl)} className="rounded border border-cad-border bg-cad-panel py-1.5">
                  <div className="font-mono text-[13px] font-bold text-cad-accent">{val}</div>
                  <div className="text-[9.5px] text-cad-textMuted">{lbl}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Local Auto-Save & Recovery */}
          <div className="flex items-center justify-between rounded-md border border-cad-border bg-cad-surface px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald-600 shrink-0" />
              <div>
                <div className="font-semibold text-cad-text">Local Auto-Save &amp; Workspace Recovery</div>
                <div className="font-mono text-[10px] text-cad-textMuted">
                  {summary?.autosave?.exists
                    ? `Backup ready (${(summary.autosave.size_bytes / 1024).toFixed(1)} KB · ${new Date(summary.autosave.saved_at).toLocaleTimeString()})`
                    : lastAutoSaveAt
                    ? `Last saved at ${new Date(lastAutoSaveAt).toLocaleTimeString()}`
                    : 'Auto-saves automatically every 2 minutes while working'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void triggerAutoSave(false)}
                className="flex items-center gap-1 rounded border border-cad-border bg-cad-panel px-2.5 py-1 text-[10.5px] font-medium text-cad-text hover:border-cad-accent hover:text-cad-accent"
              >
                <Save className="h-3 w-3" />
                Backup Now
              </button>
              <button
                type="button"
                disabled={!summary?.autosave?.exists}
                onClick={() => void recoverAutoSave()}
                className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-700 disabled:opacity-35 dark:text-emerald-300"
              >
                <History className="h-3 w-3" />
                Recover
              </button>
            </div>
          </div>

          {/* Showcase Demo Banner */}
          <div className="flex items-center justify-between rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
              <div>
                <div className="font-semibold text-cad-text">Showcase Demo: Slider-Crank Mechanism</div>
                <div className="text-[10px] text-cad-textMuted">
                  4 parametric parts · Animated Revolute/Slider Assembly · 2D Section Drawing + BOM + Balloons
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadSliderCrankDemo()}
              className="shrink-0 rounded bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              Load Showcase
            </button>
          </div>

          {/* New Blank Project vs Reset to Demo */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-md border border-cad-border bg-cad-surface p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                <FilePlus2 className="h-3.5 w-3.5 text-cad-accent" />
                New Blank Project
              </div>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Project name"
                className="w-full rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-[11px] text-cad-text"
              />
              <button
                type="button"
                onClick={() => void createNewBlankProject(newName)}
                className="w-full rounded border border-cad-accent/40 bg-cad-accentSoft py-1.5 text-[11px] font-semibold text-cad-accent hover:brightness-105"
              >
                Create Blank Workspace
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-md border border-cad-border bg-cad-surface p-3 space-y-2">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-cad-text">
                  <RefreshCw className="h-3.5 w-3.5 text-amber-600" />
                  Demo Engineering Project
                </div>
                <p className="mt-1 text-[10px] text-cad-textMuted">
                  Restore the complete 12-feature Machined Bracket, 8-part Pivot Assembly, and 2-sheet HLR Drawing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void resetDemoProject()}
                className="w-full rounded border border-cad-border bg-cad-panel py-1.5 text-[11px] font-semibold text-cad-text hover:border-amber-500 hover:text-amber-600"
              >
                Reset to Demo Project
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
