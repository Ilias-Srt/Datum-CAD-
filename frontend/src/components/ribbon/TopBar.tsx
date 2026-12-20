import React from 'react';
import {
  Box,
  Boxes,
  FileDown,
  FileSpreadsheet,
  FileUp,
  FolderOpen,
  Moon,
  Redo2,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';
import type { WorkspaceMode } from '../../types/cad';

const MODE_TABS: Array<{ id: WorkspaceMode; label: string; icon: React.ReactNode }> = [
  { id: 'part', label: 'Part', icon: <Box className="h-3.5 w-3.5" /> },
  { id: 'assembly', label: 'Assembly', icon: <Boxes className="h-3.5 w-3.5" /> },
  { id: 'drawing', label: 'Drawing', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
];

export const TopBar: React.FC = () => {
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const setWorkspaceMode = useCadStore((s) => s.setWorkspaceMode);
  const part = useCadStore((s) => s.part);
  const assembly = useCadStore((s) => s.assembly);
  const drawing = useCadStore((s) => s.drawing);
  const theme = useCadStore((s) => s.theme);
  const toggleTheme = useCadStore((s) => s.toggleTheme);
  const units = useCadStore((s) => s.units);
  const toggleUnits = useCadStore((s) => s.toggleUnits);
  const setParametersModalOpen = useCadStore((s) => s.setParametersModalOpen);
  const setExportModalOpen = useCadStore((s) => s.setExportModalOpen);
  const setImportModalOpen = useCadStore((s) => s.setImportModalOpen);
  const setProjectModalOpen = useCadStore((s) => s.setProjectModalOpen);
  const setCommandPaletteOpen = useCadStore((s) => s.setCommandPaletteOpen);
  const loadSliderCrankDemo = useCadStore((s) => s.loadSliderCrankDemo);
  const triggerAutoSave = useCadStore((s) => s.triggerAutoSave);
  const showToast = useCadStore((s) => s.showToast);
  const undoPart = useCadStore((s) => s.undoPart);
  const redoPart = useCadStore((s) => s.redoPart);

  return (
    <header className="flex h-10 shrink-0 items-center justify-between border-b border-cad-border bg-cad-panel px-2.5">
      {/* Brand + Quick File / History Actions */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-2 pr-1">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-cad-accent text-white shadow-sm">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 1.5L14 4.8V11.2L8 14.5L2 11.2V4.8L8 1.5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path d="M8 1.5V8M8 8L14 4.8M8 8L2 4.8" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[12.5px] font-semibold tracking-tight text-cad-text">
              Datum CAD
            </span>
            <span className="rounded bg-cad-surface px-1 py-0.5 font-mono text-[9.5px] font-medium text-cad-textSubtle border border-cad-border">
              OCCT
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-cad-border" />

        {/* Quick File, Import/Export & Undo/Redo */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setProjectModalOpen(true)}
            title="Project Dashboard · Open / New / Reset .datum Project (Ctrl+O)"
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              void triggerAutoSave(true);
              const pname = (part?.name ?? 'Datum_Project').replace('.dprt', '');
              window.open(cadApi.getProjectSaveUrl(pname), '_blank');
              showToast(`Saved ${pname}.datum archive + local recovery backup.`);
            }}
            title="Save Portable .datum Project Archive (Ctrl+S)"
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            title="Import STEP / IGES Solid, DXF Sketch, or STL/OBJ Mesh"
            className="flex h-7 items-center gap-1 rounded px-1.5 text-[10.5px] font-medium text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Import</span>
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            title="Export STEP, IGES, STL, 3MF, OBJ, GLB, Drawing PDF / DXF / SVG"
            className="flex h-7 items-center gap-1 rounded px-1.5 text-[10.5px] font-medium text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Export</span>
          </button>
          <div className="mx-0.5 h-3.5 w-px bg-cad-border" />
          <button
            type="button"
            disabled={!part?.can_undo}
            onClick={() => void undoPart()}
            title="Undo (Ctrl+Z)"
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!part?.can_redo}
            onClick={() => void redoPart()}
            title="Redo (Ctrl+Y)"
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-cad-border" />

        {/* Active Document Tab */}
        <div className="hidden items-center gap-1.5 rounded-t border border-cad-border bg-cad-surface px-2.5 py-1 md:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-cad-constrained" />
          <span className="font-mono text-[11px] font-medium text-cad-text">
            {workspaceMode === 'assembly'
              ? assembly?.name ?? 'Bracket_Pivot_Assembly.dasm'
              : workspaceMode === 'drawing'
              ? drawing?.name ?? 'Bracket_Engineering_Drawings.ddwg'
              : part?.name ?? 'Bracket_6061_T6.dprt'}
          </span>
        </div>
      </div>

      {/* Center Workspace Mode Switcher (Part | Assembly | Drawing) */}
      <nav
        className="flex items-center rounded-md border border-cad-border bg-cad-surface p-0.5"
        aria-label="CAD Workspace Mode"
      >
        {MODE_TABS.map((tab) => {
          const active = workspaceMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setWorkspaceMode(tab.id)}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11.5px] font-medium transition ${
                active
                  ? 'bg-cad-panel text-cad-accent shadow-sm ring-1 ring-cad-border'
                  : 'text-cad-textMuted hover:text-cad-text'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Precision Controls: Demo, Ctrl+K, Parameters fx, Units, Theme */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void loadSliderCrankDemo()}
          title="Load 4-Part Slider-Crank Showcase Demo (Animated Assembly + 2D Drawing + BOM)"
          className="hidden h-7 items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 text-[10.5px] font-semibold text-amber-700 transition hover:bg-amber-500/20 lg:flex dark:text-amber-300"
        >
          <Sparkles className="h-3 w-3" />
          <span>Demo: Slider-Crank</span>
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Command Palette — Fuzzy search commands, features & materials (Ctrl+K)"
          className="flex h-7 items-center gap-1 rounded border border-cad-border bg-cad-surface px-2 text-[10.5px] font-medium text-cad-textMuted transition hover:border-cad-accent hover:text-cad-accent"
        >
          <Search className="h-3 w-3" />
          <kbd className="hidden font-mono text-[9.5px] sm:inline">Ctrl+K</kbd>
        </button>

        <button
          type="button"
          onClick={() => setParametersModalOpen(true)}
          title="Parametric Dimensions & Equations (fx)"
          className="flex h-7 items-center gap-1 rounded border border-cad-border bg-cad-surface px-2 text-[11px] font-medium text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
        >
          <SlidersHorizontal className="h-3 w-3 text-cad-accent" />
          <span className="font-mono italic font-semibold">fx</span>
          <span className="hidden sm:inline">Parameters</span>
        </button>

        <button
          type="button"
          onClick={toggleUnits}
          title="Toggle Document Display Units (mm / in)"
          className="flex h-7 items-center rounded border border-cad-border bg-cad-surface px-2 font-mono text-[11px] font-semibold text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
        >
          {units}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={
            theme === 'light'
              ? 'Switch to Dark Workshop Theme'
              : 'Switch to Light Engineering Studio Theme'
          }
          className="flex h-7 w-7 items-center justify-center rounded border border-cad-border bg-cad-surface text-cad-textMuted transition hover:border-cad-accent hover:text-cad-accent"
        >
          {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        </button>
      </div>
    </header>
  );
};
