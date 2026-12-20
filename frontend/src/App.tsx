import React, { useEffect } from 'react';
import { ModelBrowser } from './components/browser/ModelBrowser';
import { InspectorDrawer } from './components/inspector/InspectorDrawer';
import { MaterialsDialog } from './components/inspector/MaterialsDialog';
import { ParametersDialog } from './components/inspector/ParametersDialog';
import { PhysicalPropertiesModal } from './components/inspector/PhysicalPropertiesModal';
import { ExportModal } from './components/io/ExportModal';
import { CommandPaletteModal } from './components/io/CommandPaletteModal';
import { ImportModal } from './components/io/ImportModal';
import { ProjectDashboardModal } from './components/io/ProjectDashboardModal';
import { StandardPartsModal } from './components/io/StandardPartsModal';
import { RibbonToolbar } from './components/ribbon/RibbonToolbar';
import { TopBar } from './components/ribbon/TopBar';
import { StatusBar } from './components/StatusBar';
import { AssemblyWorkspace } from './modes/assembly/AssemblyWorkspace';
import { BomModal } from './modes/assembly/BomModal';
import { PlaceComponentDialog } from './modes/assembly/PlaceComponentDialog';
import { DrawingWorkspace } from './modes/drawing/DrawingWorkspace';
import { PartWorkspace } from './modes/part/PartWorkspace';
import { useCadStore } from './state/useCadStore';

export const App: React.FC = () => {
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const toastMessage = useCadStore((s) => s.toastMessage);
  const loadInitialData = useCadStore((s) => s.loadInitialData);
  const triggerAutoSave = useCadStore((s) => s.triggerAutoSave);
  const setProjectModalOpen = useCadStore((s) => s.setProjectModalOpen);
  const setCommandPaletteOpen = useCadStore((s) => s.setCommandPaletteOpen);
  const activeTool = useCadStore((s) => s.activeTool);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const runBrepMeasure = useCadStore((s) => s.runBrepMeasure);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Auto-compute exact OpenCASCADE BRepExtrema Measure when Measure tool is active
  useEffect(() => {
    if (activeTool === 'Measure') {
      void runBrepMeasure();
    }
  }, [activeTool, selectedEntities, runBrepMeasure]);

  // Periodic workspace auto-save + Global Ergonomic CAD Keyboard Shortcuts
  useEffect(() => {
    const timer = window.setInterval(() => {
      void triggerAutoSave(true);
    }, 120_000);
    const onKey = (e: KeyboardEvent) => {
      const inInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement;

      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setCommandPaletteOpen(!useCadStore.getState().commandPaletteOpen);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void triggerAutoSave(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        setProjectModalOpen(true);
        return;
      }
      if (inInput || e.ctrlKey || e.metaKey || e.altKey) return;

      const st = useCadStore.getState();
      if (e.key === 'Home') {
        e.preventDefault();
        st.issueCameraHome();
        return;
      }
      if (st.workspaceMode === 'part' && st.sketchMode === 'none' && !st.activeFeatureDialog) {
        const k = e.key.toLowerCase();
        if (k === 'm') {
          st.setInspectorOpen(true);
          st.setActiveTool(
            'Measure',
            'Select 1 or 2 B-Rep entities (Shift+Click) for exact OpenCASCADE BRepExtrema measurement'
          );
          void st.runBrepMeasure();
        } else if (k === 'e') {
          st.openFeatureDialog('extrude');
        } else if (k === 'r') {
          st.openFeatureDialog('revolve');
        } else if (k === 'h') {
          st.openFeatureDialog('hole');
        } else if (k === 'f') {
          if (st.selectedEntities.some((ent) => ent.kind === 'edge')) {
            st.openFeatureDialog('fillet');
          } else {
            st.issueCameraFit();
          }
        } else if (e.key === ' ') {
          e.preventDefault();
          st.issueCameraHome();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [triggerAutoSave, setProjectModalOpen, setCommandPaletteOpen]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-cad-bg text-cad-text">
      <TopBar />
      <RibbonToolbar />

      {/* Main Engineering Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <ModelBrowser />

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {workspaceMode === 'part' && <PartWorkspace />}
          {workspaceMode === 'assembly' && <AssemblyWorkspace />}
          {workspaceMode === 'drawing' && <DrawingWorkspace />}

          {/* Subtle Studio Toast Feedback */}
          {toastMessage && (
            <div className="pointer-events-none absolute bottom-4 left-1/2 z-40 -translate-x-1/2">
              <div className="rounded-md border border-cad-borderStrong bg-cad-panel/95 px-3.5 py-1.5 text-[11.5px] font-medium text-cad-text shadow-lg backdrop-blur-sm">
                {toastMessage}
              </div>
            </div>
          )}
        </main>

        <InspectorDrawer />
      </div>

      <StatusBar />
      <ParametersDialog />
      <MaterialsDialog />
      <PhysicalPropertiesModal />
      <PlaceComponentDialog />
      <BomModal />
      <ExportModal />
      <ImportModal />
      <ProjectDashboardModal />
      <StandardPartsModal />
      <CommandPaletteModal />
    </div>
  );
};

export default App;
