import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, Sparkles } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';

interface PaletteAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

export const CommandPaletteModal: React.FC = () => {
  const open = useCadStore((s) => s.commandPaletteOpen);
  const setOpen = useCadStore((s) => s.setCommandPaletteOpen);
  const materials = useCadStore((s) => s.materials);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const s = useCadStore.getState();
    const list: PaletteAction[] = [
      // Showcase & Projects
      { id: 'demo_sc', label: 'Load Showcase Demo: Slider-Crank Mechanism', category: 'Showcase', run: () => void s.loadSliderCrankDemo() },
      { id: 'proj_dash', label: 'Project Dashboard (.datum Save / Open / New / Reset)', category: 'Project', shortcut: 'Ctrl+O', run: () => s.setProjectModalOpen(true) },
      { id: 'export', label: 'Export CAD / Mesh / PDF / DXF / SVG', category: 'File I/O', run: () => s.setExportModalOpen(true) },
      { id: 'import', label: 'Import STEP / IGES Solid, DXF Sketch, or STL/OBJ Mesh', category: 'File I/O', run: () => s.setImportModalOpen(true) },
      { id: 'std_parts', label: 'Insert Standard Part (Bolts, Bearings, Involute Gears, T-Slot)', category: 'Content Center', run: () => s.setStandardPartsModalOpen(true) },

      // Workspaces
      { id: 'ws_part', label: 'Switch to Part Studio', category: 'Workspace', run: () => s.setWorkspaceMode('part') },
      { id: 'ws_asm', label: 'Switch to Assembly Studio', category: 'Workspace', run: () => s.setWorkspaceMode('assembly') },
      { id: 'ws_dwg', label: 'Switch to 2D Technical Drawings Studio', category: 'Workspace', run: () => s.setWorkspaceMode('drawing') },

      // Part Features
      { id: 'sketch_start', label: 'Start 2D Sketch', category: 'Part Modeling', run: () => { s.setWorkspaceMode('part'); s.startSketchPlanePick(); } },
      { id: 'feat_extrude', label: 'Extrude Feature', category: 'Part Modeling', shortcut: 'E', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('extrude'); } },
      { id: 'feat_revolve', label: 'Revolve Feature', category: 'Part Modeling', shortcut: 'R', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('revolve'); } },
      { id: 'feat_fillet', label: 'Fillet Edges', category: 'Part Modeling', shortcut: 'F', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('fillet'); } },
      { id: 'feat_chamfer', label: 'Chamfer Edges', category: 'Part Modeling', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('chamfer'); } },
      { id: 'feat_hole', label: 'ISO Metric Hole Wizard', category: 'Part Modeling', shortcut: 'H', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('hole'); } },
      { id: 'feat_shell', label: 'Shell Solid Body', category: 'Part Modeling', run: () => { s.setWorkspaceMode('part'); s.openFeatureDialog('shell'); } },

      // Inspect & Analysis
      { id: 'tool_measure', label: 'Precision B-Rep Measure Tool', category: 'Inspect', shortcut: 'M', run: () => { s.setInspectorOpen(true); s.setActiveTool('Measure', 'Select 1 or 2 B-Rep entities (Shift+Click) for exact OpenCASCADE BRepExtrema measurement'); } },
      { id: 'tool_section', label: 'Toggle Live 3D Section Analysis Clipping Plane', category: 'Inspect', run: () => s.updateSectionAnalysis({ enabled: !s.sectionAnalysis.enabled }) },
      { id: 'iprops', label: 'Physical Properties (Mass, CoM, Inertia Tensor)', category: 'Inspect', run: () => s.setPhysicalPropsModalOpen(true) },
      { id: 'com_toggle', label: 'Toggle 3D Center of Mass Marker', category: 'Inspect', run: () => s.toggleShowCenterOfMass() },
      { id: 'params_fx', label: 'Global Parameters & Equations (fx)', category: 'Inspect', run: () => s.setParametersModalOpen(true) },

      // Assembly Tools
      { id: 'asm_joint', label: 'Assembly: Add Smart Joint (Revolute / Slider / Rigid)', category: 'Assembly', run: () => { s.setWorkspaceMode('assembly'); s.openRelationDialog('joint', 'revolute'); } },
      { id: 'asm_constrain', label: 'Assembly: Add Classic Inventor Constraint (Insert / Mate)', category: 'Assembly', run: () => { s.setWorkspaceMode('assembly'); s.openRelationDialog('constraint', 'insert'); } },
      { id: 'asm_inter', label: 'Assembly: Run OpenCASCADE Interference Check', category: 'Assembly', run: () => { s.setWorkspaceMode('assembly'); void s.runAssemblyInterferenceCheck(); } },
      { id: 'asm_bom', label: 'Assembly: Open Bill of Materials (BOM)', category: 'Assembly', run: () => { s.setWorkspaceMode('assembly'); s.setBomModalOpen(true); } },

      // View & Preferences
      { id: 'view_fit', label: 'Zoom Fit All', category: 'View', shortcut: 'F', run: () => s.issueCameraFit() },
      { id: 'view_home', label: 'Reset Camera Home Isometric', category: 'View', shortcut: 'Home', run: () => s.issueCameraHome() },
      { id: 'theme_toggle', label: 'Toggle Light Studio / Dark Workshop Theme', category: 'Preferences', run: () => s.toggleTheme() },
      { id: 'units_toggle', label: 'Toggle Display Units (mm / in)', category: 'Preferences', run: () => s.toggleUnits() },
    ];

    for (const m of materials) {
      list.push({
        id: `mat_${m.id}`,
        label: `Assign Material: ${m.name} (${m.density_g_cm3} g/cm³)`,
        category: 'Material',
        run: () => void s.assignMaterial(m.id),
      });
    }
    return list;
  }, [materials, open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [actions, query]);

  if (!open) return null;

  const execute = (act: PaletteAction) => {
    setOpen(false);
    act.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/35 pt-[12vh] backdrop-blur-[1px]"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-[540px] max-w-[94vw] overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-cad-border px-3.5 py-2.5">
          <Search className="h-4 w-4 text-cad-accent" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIndex]) {
                e.preventDefault();
                execute(filtered[activeIndex]);
              }
            }}
            placeholder="Search commands, CAD features, standard parts, or materials…"
            className="flex-1 bg-transparent text-[13px] text-cad-text outline-none placeholder:text-cad-textSubtle"
          />
          <kbd className="rounded border border-cad-border bg-cad-surface px-1.5 py-0.5 font-mono text-[10px] text-cad-textMuted">
            ESC
          </kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[11.5px] text-cad-textSubtle">
              No matching commands or materials.
            </div>
          ) : (
            filtered.map((act, idx) => (
              <button
                key={act.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => execute(act)}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[11.5px] transition ${
                  idx === activeIndex
                    ? 'bg-cad-accentSoft text-cad-accent'
                    : 'text-cad-text hover:bg-cad-surfaceHover'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  {act.category === 'Showcase' ? (
                    <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  ) : (
                    <Command className="h-3.5 w-3.5 opacity-60 shrink-0" />
                  )}
                  <span className="truncate font-medium">{act.label}</span>
                </div>
                <div className="ml-2 flex shrink-0 items-center gap-1.5">
                  <span className="rounded bg-cad-surface px-1.5 py-0.5 text-[9.5px] text-cad-textMuted border border-cad-border">
                    {act.category}
                  </span>
                  {act.shortcut && (
                    <kbd className="rounded border border-cad-borderStrong bg-cad-panel px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-cad-textMuted">
                      {act.shortcut}
                    </kbd>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
