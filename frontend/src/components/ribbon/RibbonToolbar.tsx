import React from 'react';
import {
  ArrowUpFromLine,
  Axis3d,
  Box,
  Check,
  Circle,
  CircleDot,
  Compass,
  Copy,
  Crosshair,
  Download,
  Expand,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileUp,
  FlipHorizontal2,
  Grid2x2,
  Hand,
  Hexagon,
  Layers,
  LayoutGrid,
  Link2,
  Magnet,
  Maximize2,
  MessageSquare,
  Minus,
  MousePointer2,
  Move,
  MoveHorizontal,
  PackagePlus,
  Palette,
  PenTool,
  Play,
  Plus,
  RectangleHorizontal,
  RefreshCw,
  RotateCw,
  Ruler,
  Scale,
  Scissors,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Square,
  Table2,
  Triangle,
  X,
  ZoomIn,
} from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';
import type { DisplayStyle } from '../../types/cad';
import type { ConstraintType, SketchTool } from '../../types/sketch';

interface RibbonBtnProps {
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onClick: () => void;
  title?: string;
  compact?: boolean;
}

const RibbonButton: React.FC<RibbonBtnProps> = ({
  label,
  icon,
  active,
  onClick,
  title,
  compact,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title ?? label}
    className={`flex flex-col items-center justify-center rounded border px-1.5 py-1 transition ${
      compact ? 'min-w-[44px]' : 'min-w-[50px]'
    } ${
      active
        ? 'border-cad-accent/50 bg-cad-accentSoft text-cad-accent'
        : 'border-transparent text-cad-textMuted hover:border-cad-border hover:bg-cad-surfaceHover hover:text-cad-text'
    }`}
  >
    <span className="mb-0.5">{icon}</span>
    <span className="whitespace-nowrap text-[9.5px] font-medium leading-none">{label}</span>
  </button>
);

const ConstraintChip: React.FC<{
  glyph: string;
  title: string;
  onClick: () => void;
}> = ({ glyph, title, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className="flex h-[21px] min-w-[24px] items-center justify-center rounded border border-cad-border bg-cad-surface px-1 font-mono text-[10px] font-semibold text-cad-text transition hover:border-cad-accent hover:bg-cad-accentSoft hover:text-cad-accent"
  >
    {glyph}
  </button>
);

const RibbonGroup: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="flex h-full shrink-0 flex-col justify-between border-r border-cad-border px-2 py-1 last:border-r-0">
    <div className="flex items-center gap-0.5">{children}</div>
    <div className="mt-0.5 text-center text-[8.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
      {title}
    </div>
  </div>
);

export const RibbonToolbar: React.FC = () => {
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const displayStyle = useCadStore((s) => s.displayStyle);
  const setDisplayStyle = useCadStore((s) => s.setDisplayStyle);
  const showOriginPlanes = useCadStore((s) => s.showOriginPlanes);
  const toggleOriginPlanes = useCadStore((s) => s.toggleOriginPlanes);
  const showVertices = useCadStore((s) => s.showVertices);
  const toggleVertices = useCadStore((s) => s.toggleVertices);
  const activeTool = useCadStore((s) => s.activeTool);
  const setActiveTool = useCadStore((s) => s.setActiveTool);
  const issueCameraFit = useCadStore((s) => s.issueCameraFit);
  const setParametersModalOpen = useCadStore((s) => s.setParametersModalOpen);
  const setInspectorOpen = useCadStore((s) => s.setInspectorOpen);
  const showToast = useCadStore((s) => s.showToast);

  // Stage 2 Sketch Mode state
  const sketchMode = useCadStore((s) => s.sketchMode);
  const sketchTool = useCadStore((s) => s.sketchTool);
  const sketchShowGrid = useCadStore((s) => s.sketchShowGrid);
  const sketchGridSnap = useCadStore((s) => s.sketchGridSnap);
  const sketchPeek3D = useCadStore((s) => s.sketchPeek3D);
  const startSketchPlanePick = useCadStore((s) => s.startSketchPlanePick);
  const setSketchTool = useCadStore((s) => s.setSketchTool);
  const toggleSketchShowGrid = useCadStore((s) => s.toggleSketchShowGrid);
  const toggleSketchGridSnap = useCadStore((s) => s.toggleSketchGridSnap);
  const toggleSketchPeek3D = useCadStore((s) => s.toggleSketchPeek3D);
  const lookAtSketchPlane = useCadStore((s) => s.lookAtSketchPlane);
  const toggleConstructionOnSelection = useCadStore((s) => s.toggleConstructionOnSelection);
  const applyConstraintToSelection = useCadStore((s) => s.applyConstraintToSelection);
  const finishSketch = useCadStore((s) => s.finishSketch);
  const cancelSketch = useCadStore((s) => s.cancelSketch);
  const openFeatureDialog = useCadStore((s) => s.openFeatureDialog);
  const activeFeatureDialog = useCadStore((s) => s.activeFeatureDialog);
  const showWorkGeometry = useCadStore((s) => s.showWorkGeometry);
  const toggleWorkGeometry = useCadStore((s) => s.toggleWorkGeometry);
  const openMaterialsModal = useCadStore((s) => s.openMaterialsModal);
  const setPhysicalPropsModalOpen = useCadStore((s) => s.setPhysicalPropsModalOpen);
  const showCenterOfMass = useCadStore((s) => s.showCenterOfMass);
  const toggleShowCenterOfMass = useCadStore((s) => s.toggleShowCenterOfMass);

  // Stage 5 Assembly state & actions
  const assembly = useCadStore((s) => s.assembly);
  const assemblyToolMode = useCadStore((s) => s.assemblyToolMode);
  const setAssemblyToolMode = useCadStore((s) => s.setAssemblyToolMode);
  const selectedInstanceId = useCadStore((s) => s.selectedInstanceId);
  const activeRelationDialog = useCadStore((s) => s.activeRelationDialog);
  const openRelationDialog = useCadStore((s) => s.openRelationDialog);
  const setPlaceComponentModalOpen = useCadStore((s) => s.setPlaceComponentModalOpen);
  const setBomModalOpen = useCadStore((s) => s.setBomModalOpen);
  const explodePanelOpen = useCadStore((s) => s.explodePanelOpen);
  const setExplodePanelOpen = useCadStore((s) => s.setExplodePanelOpen);
  const interferencePanelOpen = useCadStore((s) => s.interferencePanelOpen);
  const runAssemblyInterferenceCheck = useCadStore((s) => s.runAssemblyInterferenceCheck);
  const patternAssemblyComponent = useCadStore((s) => s.patternAssemblyComponent);
  const setDrivingRelationId = useCadStore((s) => s.setDrivingRelationId);
  const drivingRelationId = useCadStore((s) => s.drivingRelationId);
  const resetAssembly = useCadStore((s) => s.resetAssembly);

  // Stage 6 Drawing state & actions
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const drawingTool = useCadStore((s) => s.drawingTool);
  const setDrawingTool = useCadStore((s) => s.setDrawingTool);
  const setBaseViewModalOpen = useCadStore((s) => s.setBaseViewModalOpen);
  const setSheetSetupModalOpen = useCadStore((s) => s.setSheetSetupModalOpen);
  const setTitleBlockModalOpen = useCadStore((s) => s.setTitleBlockModalOpen);
  const updateAllDrawingViews = useCadStore((s) => s.updateAllDrawingViews);
  const updateActiveDrawingSheet = useCadStore((s) => s.updateActiveDrawingSheet);
  const resetDrawing = useCadStore((s) => s.resetDrawing);
  const setImportModalOpen = useCadStore((s) => s.setImportModalOpen);
  const setExportModalOpen = useCadStore((s) => s.setExportModalOpen);
  const setStandardPartsModalOpen = useCadStore((s) => s.setStandardPartsModalOpen);
  const sectionAnalysis = useCadStore((s) => s.sectionAnalysis);
  const updateSectionAnalysis = useCadStore((s) => s.updateSectionAnalysis);
  const runBrepMeasure = useCadStore((s) => s.runBrepMeasure);
  const activeDrawingSheet =
    drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0] ?? null;

  const displayButtons: Array<{ id: DisplayStyle; label: string; icon: React.ReactNode }> = [
    { id: 'shaded_edges', label: 'Shaded+E', icon: <Box className="h-4 w-4" /> },
    { id: 'shaded', label: 'Shaded', icon: <Sparkles className="h-4 w-4" /> },
    { id: 'wireframe', label: 'Wireframe', icon: <Grid2x2 className="h-4 w-4" /> },
    { id: 'hidden_edges', label: 'Hidden', icon: <Eye className="h-4 w-4" /> },
  ];

  // Contextual 2D Sketch Ribbon when actively editing a sketch!
  if (sketchMode === 'editing') {
    const pickTool = (t: SketchTool) => setSketchTool(t);
    const addCon = (c: ConstraintType) => void applyConstraintToSelection(c);

    const rectTools: SketchTool[] = ['rect_2pt', 'rect_center', 'rect_3pt'];
    const circleTools: SketchTool[] = ['circle_center', 'circle_3pt'];
    const arcTools: SketchTool[] = ['arc_3pt', 'arc_center', 'arc_tangent'];

    return (
      <div className="flex h-[70px] shrink-0 items-stretch overflow-x-auto border-b border-cad-border bg-cad-panel px-1">
        {/* Finish / Cancel prominently anchored on the left (Inventor style) */}
        <div className="flex h-full shrink-0 items-center gap-1.5 border-r border-cad-border px-2.5">
          <button
            type="button"
            onClick={() => void finishSketch()}
            className="flex h-11 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-emerald-700"
            title="Save and exit 2D Sketch"
          >
            <Check className="h-4 w-4" />
            <span className="leading-tight text-left">
              Finish
              <br />
              Sketch
            </span>
          </button>
          <button
            type="button"
            onClick={cancelSketch}
            title="Discard sketch changes"
            className="flex h-11 w-7 items-center justify-center rounded-md border border-cad-border bg-cad-surface text-cad-textMuted transition hover:border-red-400 hover:text-red-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Create 2D Geometry */}
        <RibbonGroup title="Create 2D">
          <RibbonButton
            label="Select"
            compact
            icon={<MousePointer2 className="h-4 w-4" />}
            active={sketchTool === 'select'}
            onClick={() => pickTool('select')}
          />
          <RibbonButton
            label="Line (L)"
            compact
            icon={<Minus className="h-4 w-4 -rotate-45" />}
            active={sketchTool === 'line'}
            onClick={() => pickTool('line')}
          />
          <RibbonButton
            label="Center"
            compact
            icon={<Minus className="h-4 w-4 -rotate-45 text-amber-600" />}
            active={sketchTool === 'centerline'}
            onClick={() => pickTool('centerline')}
            title="Construction Centerline"
          />

          {/* Rectangle with variant selector */}
          <div className="flex flex-col items-center gap-0.5">
            <RibbonButton
              label={
                sketchTool === 'rect_center'
                  ? 'Rect Ctr'
                  : sketchTool === 'rect_3pt'
                  ? 'Rect 3Pt'
                  : 'Rect 2Pt'
              }
              compact
              icon={<RectangleHorizontal className="h-4 w-4" />}
              active={rectTools.includes(sketchTool)}
              onClick={() => {
                const idx = rectTools.indexOf(sketchTool);
                pickTool(idx >= 0 ? rectTools[(idx + 1) % rectTools.length] : 'rect_2pt');
              }}
              title="Click to cycle: 2-Point Corner, Center Rectangle, 3-Point Oriented (R)"
            />
          </div>

          {/* Circle with variant selector */}
          <RibbonButton
            label={sketchTool === 'circle_3pt' ? 'Circ 3Pt' : 'Circle'}
            compact
            icon={<Circle className="h-4 w-4" />}
            active={circleTools.includes(sketchTool)}
            onClick={() => pickTool(sketchTool === 'circle_center' ? 'circle_3pt' : 'circle_center')}
            title="Click to cycle: Center-Radius Circle / 3-Point Circle (C)"
          />

          {/* Arc with variant selector */}
          <RibbonButton
            label={
              sketchTool === 'arc_center'
                ? 'Arc Ctr'
                : sketchTool === 'arc_tangent'
                ? 'Arc Tan'
                : 'Arc 3Pt'
            }
            compact
            icon={<Compass className="h-4 w-4" />}
            active={arcTools.includes(sketchTool)}
            onClick={() => {
              const idx = arcTools.indexOf(sketchTool);
              pickTool(idx >= 0 ? arcTools[(idx + 1) % arcTools.length] : 'arc_3pt');
            }}
            title="Click to cycle: 3-Point Arc, Center-Start-End Arc, Tangent Arc"
          />

          <RibbonButton
            label="Slot"
            compact
            icon={<MoveHorizontal className="h-4 w-4" />}
            active={sketchTool === 'slot'}
            onClick={() => pickTool('slot')}
            title="Center-to-Center Straight Slot"
          />
          <RibbonButton
            label="Polygon"
            compact
            icon={<Hexagon className="h-4 w-4" />}
            active={sketchTool === 'polygon'}
            onClick={() => pickTool('polygon')}
            title="Regular Polygon (N=3..64, Inscribed/Circumscribed)"
          />
          <RibbonButton
            label="Spline"
            compact
            icon={<Spline className="h-4 w-4" />}
            active={sketchTool === 'spline'}
            onClick={() => pickTool('spline')}
            title="Smooth Cubic B-Spline"
          />
          <RibbonButton
            label="Point"
            compact
            icon={<Plus className="h-4 w-4" />}
            active={sketchTool === 'point'}
            onClick={() => pickTool('point')}
            title="Sketch Point (for holes & references)"
          />
          <RibbonButton
            label="Project"
            compact
            icon={<Layers className="h-4 w-4 text-purple-600" />}
            active={sketchTool === 'project'}
            onClick={() => pickTool('project')}
            title="Project Geometry: Click any 3D edge or face to project onto sketch plane"
          />
          <RibbonButton
            label="Imp DXF"
            compact
            icon={<FileUp className="h-4 w-4 text-emerald-600" />}
            onClick={() => setImportModalOpen(true)}
            title="Import 2D DXF curves directly into this sketch"
          />
        </RibbonGroup>

        {/* Modify Tools */}
        <RibbonGroup title="Modify">
          <RibbonButton
            label="Trim (T)"
            compact
            icon={<Scissors className="h-4 w-4" />}
            active={sketchTool === 'trim'}
            onClick={() => pickTool('trim')}
          />
          <RibbonButton
            label="Extend"
            compact
            icon={<ArrowUpFromLine className="h-4 w-4 rotate-90" />}
            active={sketchTool === 'extend'}
            onClick={() => pickTool('extend')}
          />
          <RibbonButton
            label="Offset"
            compact
            icon={<Copy className="h-4 w-4" />}
            active={sketchTool === 'offset'}
            onClick={() => pickTool('offset')}
          />
          <RibbonButton
            label="Fillet"
            compact
            icon={<Compass className="h-4 w-4" />}
            active={sketchTool === 'fillet_2d'}
            onClick={() => pickTool('fillet_2d')}
            title="2D Corner Fillet between two lines"
          />
          <RibbonButton
            label="Mirror"
            compact
            icon={<FlipHorizontal2 className="h-4 w-4" />}
            active={sketchTool === 'mirror'}
            onClick={() => pickTool('mirror')}
          />
          <RibbonButton
            label="Lin Pat"
            compact
            icon={<LayoutGrid className="h-4 w-4" />}
            active={sketchTool === 'pattern_linear'}
            onClick={() => {
              setInspectorOpen(true);
              pickTool('pattern_linear');
            }}
          />
          <RibbonButton
            label="Circ Pat"
            compact
            icon={<RotateCw className="h-4 w-4" />}
            active={sketchTool === 'pattern_circular'}
            onClick={() => {
              setInspectorOpen(true);
              pickTool('pattern_circular');
            }}
          />
        </RibbonGroup>

        {/* Dimension & Geometric Constraints */}
        <RibbonGroup title="Constrain">
          <RibbonButton
            label="Dim (D)"
            compact
            icon={<Ruler className="h-4 w-4 text-cad-accent" />}
            active={sketchTool === 'dimension'}
            onClick={() => pickTool('dimension')}
            title="Driving Dimension (supports formulas like base_w / 2)"
          />
          <RibbonButton
            label="Const (X)"
            compact
            icon={<Minus className="h-4 w-4 text-amber-600" />}
            onClick={() => void toggleConstructionOnSelection()}
            title="Toggle Construction Geometry on selected entities (X)"
          />
          <div className="ml-1 grid grid-cols-6 gap-0.5">
            <ConstraintChip glyph="●" title="Coincident" onClick={() => addCon('coincident')} />
            <ConstraintChip glyph="H" title="Horizontal" onClick={() => addCon('horizontal')} />
            <ConstraintChip glyph="V" title="Vertical" onClick={() => addCon('vertical')} />
            <ConstraintChip glyph="∥" title="Parallel" onClick={() => addCon('parallel')} />
            <ConstraintChip glyph="⊥" title="Perpendicular" onClick={() => addCon('perpendicular')} />
            <ConstraintChip glyph="T" title="Tangent" onClick={() => addCon('tangent')} />
            <ConstraintChip glyph="◎" title="Concentric" onClick={() => addCon('concentric')} />
            <ConstraintChip glyph="=" title="Equal" onClick={() => addCon('equal')} />
            <ConstraintChip glyph="M" title="Midpoint" onClick={() => addCon('midpoint')} />
            <ConstraintChip glyph="⫯" title="Symmetric" onClick={() => addCon('symmetric')} />
            <ConstraintChip glyph="⏚" title="Fix" onClick={() => addCon('fix')} />
          </div>
        </RibbonGroup>

        {/* Sketch View & Snap Controls */}
        <RibbonGroup title="Sketch View">
          <RibbonButton
            label="Grid"
            compact
            icon={<Grid2x2 className="h-4 w-4" />}
            active={sketchShowGrid}
            onClick={toggleSketchShowGrid}
          />
          <RibbonButton
            label="Snap"
            compact
            icon={<Magnet className="h-4 w-4" />}
            active={sketchGridSnap}
            onClick={toggleSketchGridSnap}
            title="Toggle Grid & Geometric Snapping (hold Ctrl to bypass)"
          />
          <RibbonButton
            label="3D Peek"
            compact
            icon={<Eye className="h-4 w-4" />}
            active={sketchPeek3D}
            onClick={toggleSketchPeek3D}
            title="Temporarily unlock 3D Orbit to inspect part context"
          />
          <RibbonButton
            label="Normal"
            compact
            icon={<Crosshair className="h-4 w-4" />}
            onClick={lookAtSketchPlane}
            title="Align Camera Normal To Sketch Plane"
          />
        </RibbonGroup>
      </div>
    );
  }

  return (
    <div className="flex h-[68px] shrink-0 items-stretch overflow-x-auto border-b border-cad-border bg-cad-panel px-1">
      {workspaceMode === 'part' && (
        <>
          <RibbonGroup title="Sketch">
            <RibbonButton
              label="Select"
              icon={<MousePointer2 className="h-4 w-4" />}
              active={activeTool === 'Select' && sketchMode === 'none'}
              onClick={() =>
                setActiveTool(
                  'Select',
                  'Click faces or edges to inspect analytical B-Rep properties · Shift+Click to multi-select'
                )
              }
            />
            <RibbonButton
              label="2D Sketch"
              icon={<PenTool className="h-4 w-4 text-cad-accent" />}
              active={sketchMode === 'picking_plane'}
              onClick={startSketchPlanePick}
              title="Start 2D Sketch on an Origin Plane or any Planar B-Rep Face"
            />
          </RibbonGroup>

          <RibbonGroup title="Create">
            <RibbonButton
              label="Extrude (E)"
              compact
              icon={<ArrowUpFromLine className="h-4 w-4 text-cad-accent" />}
              active={activeFeatureDialog?.featureType === 'extrude'}
              onClick={() => openFeatureDialog('extrude')}
            />
            <RibbonButton
              label="Revolve (R)"
              compact
              icon={<RotateCw className="h-4 w-4 text-cad-accent" />}
              active={activeFeatureDialog?.featureType === 'revolve'}
              onClick={() => openFeatureDialog('revolve')}
            />
            <RibbonButton
              label="Sweep"
              compact
              icon={<Spline className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'sweep'}
              onClick={() => openFeatureDialog('sweep')}
            />
            <RibbonButton
              label="Loft"
              compact
              icon={<Layers className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'loft'}
              onClick={() => openFeatureDialog('loft')}
            />
            <RibbonButton
              label="Rib"
              compact
              icon={<Minus className="h-4 w-4 rotate-45" />}
              active={activeFeatureDialog?.featureType === 'rib'}
              onClick={() => openFeatureDialog('rib')}
            />
            <RibbonButton
              label="Hole (H)"
              compact
              icon={<CircleDot className="h-4 w-4 text-emerald-600" />}
              active={activeFeatureDialog?.featureType === 'hole'}
              onClick={() => openFeatureDialog('hole')}
            />
            <RibbonButton
              label="Std Parts"
              compact
              icon={<PackagePlus className="h-4 w-4 text-amber-600" />}
              onClick={() => setStandardPartsModalOpen(true)}
              title="Content Center: ISO Bolts/Nuts/Washers, Ball Bearings, Involute Spur Gears & T-Slot Extrusions"
            />
          </RibbonGroup>

          <RibbonGroup title="Modify">
            <RibbonButton
              label="Fillet (F)"
              compact
              icon={<Compass className="h-4 w-4 text-sky-600" />}
              active={activeFeatureDialog?.featureType === 'fillet'}
              onClick={() => openFeatureDialog('fillet')}
            />
            <RibbonButton
              label="Chamfer"
              compact
              icon={<Triangle className="h-4 w-4 text-amber-600" />}
              active={activeFeatureDialog?.featureType === 'chamfer'}
              onClick={() => openFeatureDialog('chamfer')}
            />
            <RibbonButton
              label="Shell"
              compact
              icon={<Square className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'shell'}
              onClick={() => openFeatureDialog('shell')}
            />
            <RibbonButton
              label="Draft"
              compact
              icon={<MoveHorizontal className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'draft'}
              onClick={() => openFeatureDialog('draft')}
            />
            <RibbonButton
              label="Lin Pat"
              compact
              icon={<LayoutGrid className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'pattern_linear'}
              onClick={() => openFeatureDialog('pattern_linear')}
            />
            <RibbonButton
              label="Circ Pat"
              compact
              icon={<RotateCw className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'pattern_circular'}
              onClick={() => openFeatureDialog('pattern_circular')}
            />
            <RibbonButton
              label="Mirror"
              compact
              icon={<FlipHorizontal2 className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'mirror_3d'}
              onClick={() => openFeatureDialog('mirror_3d')}
            />
            <RibbonButton
              label="Combine"
              compact
              icon={<Copy className="h-4 w-4" />}
              active={activeFeatureDialog?.featureType === 'combine'}
              onClick={() => openFeatureDialog('combine')}
            />
          </RibbonGroup>

          <RibbonGroup title="Work Geo">
            <RibbonButton
              label="Plane"
              compact
              icon={<Layers className="h-4 w-4 text-amber-600" />}
              active={activeFeatureDialog?.featureType === 'work_plane'}
              onClick={() => openFeatureDialog('work_plane')}
              title="Work Plane (Offset, Angle, Midplane, 3-Point)"
            />
            <RibbonButton
              label="Axis"
              compact
              icon={<Axis3d className="h-4 w-4 text-amber-600" />}
              active={activeFeatureDialog?.featureType === 'work_axis'}
              onClick={() => openFeatureDialog('work_axis')}
              title="Work Axis (Cylinder, 2 Planes, 2 Points)"
            />
            <RibbonButton
              label="Point"
              compact
              icon={<Plus className="h-4 w-4 text-amber-600" />}
              active={activeFeatureDialog?.featureType === 'work_point'}
              onClick={() => openFeatureDialog('work_point')}
              title="Work Point (Center, Vertex, Midpoint, Coords)"
            />
            <RibbonButton
              label="Show WG"
              compact
              icon={<Eye className="h-4 w-4" />}
              active={showWorkGeometry}
              onClick={toggleWorkGeometry}
              title="Toggle Work Geometry Visibility"
            />
          </RibbonGroup>

          <RibbonGroup title="Display">
            {displayButtons.map((btn) => (
              <RibbonButton
                key={btn.id}
                label={btn.label}
                icon={btn.icon}
                compact
                active={displayStyle === btn.id}
                onClick={() => setDisplayStyle(btn.id)}
              />
            ))}
            <RibbonButton
              label="Planes"
              icon={<Layers className="h-4 w-4" />}
              compact
              active={showOriginPlanes}
              onClick={toggleOriginPlanes}
              title="Toggle Origin Datum Planes"
            />
            <RibbonButton
              label="Vertices"
              icon={<Crosshair className="h-4 w-4" />}
              compact
              active={showVertices}
              onClick={toggleVertices}
              title="Toggle B-Rep Vertices"
            />
            <RibbonButton
              label="Fit All"
              icon={<Maximize2 className="h-4 w-4" />}
              compact
              onClick={issueCameraFit}
              title="Zoom Fit All (F)"
            />
          </RibbonGroup>

          <RibbonGroup title="Inspect">
            <RibbonButton
              label="Measure (M)"
              compact
              icon={<Ruler className="h-4 w-4 text-cad-accent" />}
              active={activeTool === 'Measure'}
              onClick={() => {
                setInspectorOpen(true);
                setActiveTool(
                  'Measure',
                  'Select 1 or 2 faces, edges, or vertices (Shift+Click) for exact OpenCASCADE BRepExtrema distance, ΔX/ΔY/ΔZ & angle'
                );
                void runBrepMeasure();
              }}
            />
            <RibbonButton
              label="Section"
              compact
              icon={<Scissors className="h-4 w-4 text-amber-600" />}
              active={sectionAnalysis.enabled}
              onClick={() => updateSectionAnalysis({ enabled: !sectionAnalysis.enabled })}
              title="Live 3D Section Analysis Clipping Plane"
            />
            <RibbonButton
              label="iProperties"
              compact
              icon={<Scale className="h-4 w-4 text-cad-accent" />}
              onClick={() => setPhysicalPropsModalOpen(true)}
              title="Open Physical Properties (Mass, CoM, Inertia Tensors, Principal Axes)"
            />
            <RibbonButton
              label="Show CoM"
              compact
              icon={<Crosshair className="h-4 w-4 text-amber-600" />}
              active={showCenterOfMass}
              onClick={toggleShowCenterOfMass}
              title="Toggle 3D Center of Mass Target Marker (X-Ray)"
            />
            <RibbonButton
              label="Materials"
              compact
              icon={<Palette className="h-4 w-4 text-sky-600" />}
              onClick={() => openMaterialsModal('materials')}
              title="Engineering Materials & Per-Face Appearances"
            />
            <RibbonButton
              label="Params"
              compact
              icon={<SlidersHorizontal className="h-4 w-4" />}
              onClick={() => setParametersModalOpen(true)}
            />
          </RibbonGroup>
        </>
      )}

      {workspaceMode === 'assembly' && (
        <>
          <RibbonGroup title="Component">
            <RibbonButton
              label="Place"
              compact
              icon={<Box className="h-4 w-4 text-cad-accent" />}
              onClick={() => setPlaceComponentModalOpen(true)}
              title="Insert project parts or import external STEP file"
            />
            <RibbonButton
              label="Std Parts"
              compact
              icon={<PackagePlus className="h-4 w-4 text-amber-600" />}
              onClick={() => setStandardPartsModalOpen(true)}
              title="Insert Parametric ISO Fasteners, Ball Bearings, Involute Gears & T-Slot Extrusions"
            />
            <RibbonButton
              label="Pattern"
              compact
              icon={<LayoutGrid className="h-4 w-4" />}
              onClick={() => {
                const targetId =
                  selectedInstanceId ?? assembly?.components[assembly.components.length - 1]?.instance_id;
                if (!targetId) {
                  showToast('Select a component in the Assembly Tree first.');
                  return;
                }
                void patternAssemblyComponent(targetId, 'linear', 3, 25);
              }}
              title="Linear Component Pattern (3× @ 25 mm along X on selected component)"
            />
            <RibbonButton
              label="Reset"
              compact
              icon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void resetAssembly()}
              title="Reset Demo Pivot Assembly"
            />
          </RibbonGroup>

          <RibbonGroup title="Relationships">
            <RibbonButton
              label="Smart Joint"
              compact
              icon={<Axis3d className="h-4 w-4 text-cad-accent" />}
              active={activeRelationDialog?.category === 'joint'}
              onClick={() => openRelationDialog('joint', 'revolute')}
              title="1-Click Kinematic Smart Joint (Rigid, Revolute, Slider, Cylindrical, Planar, Ball)"
            />
            <RibbonButton
              label="Constrain"
              compact
              icon={<Link2 className="h-4 w-4 text-emerald-600" />}
              active={activeRelationDialog?.category === 'constraint'}
              onClick={() => openRelationDialog('constraint', 'insert')}
              title="Classic Inventor Constraints (Insert, Mate, Flush, Concentric, Angle, Distance, Gear Ratio)"
            />
          </RibbonGroup>

          <RibbonGroup title="Motion">
            <RibbonButton
              label="Select"
              compact
              icon={<MousePointer2 className="h-4 w-4" />}
              active={assemblyToolMode === 'select'}
              onClick={() => setAssemblyToolMode('select')}
            />
            <RibbonButton
              label="Drag DOF"
              compact
              icon={<Hand className="h-4 w-4 text-cad-accent" />}
              active={assemblyToolMode === 'drag_motion'}
              onClick={() => setAssemblyToolMode('drag_motion')}
              title="Interactive Drag-to-Test kinematic motion along remaining DOFs"
            />
            <RibbonButton
              label="Move (G)"
              compact
              icon={<Move className="h-4 w-4" />}
              active={assemblyToolMode === 'free_move'}
              onClick={() => setAssemblyToolMode('free_move')}
              title="Free-Move Triad Gizmo (G)"
            />
            <RibbonButton
              label="Rotate (R)"
              compact
              icon={<RotateCw className="h-4 w-4" />}
              active={assemblyToolMode === 'free_rotate'}
              onClick={() => setAssemblyToolMode('free_rotate')}
              title="Free-Rotate Component (R)"
            />
            <RibbonButton
              label="Drive"
              compact
              icon={<Play className="h-4 w-4 text-emerald-600" />}
              active={Boolean(drivingRelationId)}
              onClick={() => {
                if (drivingRelationId) {
                  setDrivingRelationId(null);
                  return;
                }
                const drivable = assembly?.relations.find((r) =>
                  ['revolute', 'slider', 'cylindrical', 'angle', 'distance'].includes(r.relation_type)
                );
                if (drivable) {
                  setDrivingRelationId(drivable.id);
                } else {
                  showToast('No drivable Revolute, Slider, Angle, or Distance relation found.');
                }
              }}
              title="Drive mechanism animation on Revolute / Slider / Angle / Distance mate"
            />
          </RibbonGroup>

          <RibbonGroup title="Analyze">
            <RibbonButton
              label="Interference"
              compact
              icon={<Scissors className="h-4 w-4 text-red-500" />}
              active={interferencePanelOpen}
              onClick={() => void runAssemblyInterferenceCheck()}
              title="OpenCASCADE BRepAlgoAPI_Common Interference / Collision Check"
            />
            <RibbonButton
              label="Explode"
              compact
              icon={<Expand className="h-4 w-4 text-amber-600" />}
              active={explodePanelOpen || (assembly?.explode_factor ?? 0) > 0.001}
              onClick={() => setExplodePanelOpen(!explodePanelOpen)}
              title="Exploded View Slider & Assembly Trail Lines"
            />
            <RibbonButton
              label="Section"
              compact
              icon={<Scissors className="h-4 w-4 text-amber-600" />}
              active={sectionAnalysis.enabled}
              onClick={() => updateSectionAnalysis({ enabled: !sectionAnalysis.enabled })}
              title="Live 3D Section Analysis Clipping Plane"
            />
            <RibbonButton
              label="BOM"
              compact
              icon={<Table2 className="h-4 w-4 text-cad-accent" />}
              onClick={() => setBomModalOpen(true)}
              title="Bill of Materials (Structured & Parts-Only) + CSV Export"
            />
            <RibbonButton
              label="iProperties"
              compact
              icon={<Scale className="h-4 w-4 text-cad-accent" />}
              onClick={() => setPhysicalPropsModalOpen(true)}
              title="Combined Assembly Mass, CoM & Steiner 3×3 Inertia Tensor"
            />
            <RibbonButton
              label="Show CoM"
              compact
              icon={<Crosshair className="h-4 w-4 text-amber-600" />}
              active={showCenterOfMass}
              onClick={toggleShowCenterOfMass}
              title="Toggle 3D Combined Assembly Center of Mass Marker"
            />
          </RibbonGroup>

          <RibbonGroup title="Display">
            {displayButtons.map((btn) => (
              <RibbonButton
                key={btn.id}
                label={btn.label}
                icon={btn.icon}
                compact
                active={displayStyle === btn.id}
                onClick={() => setDisplayStyle(btn.id)}
              />
            ))}
            <RibbonButton
              label="Fit All"
              icon={<Maximize2 className="h-4 w-4" />}
              compact
              onClick={issueCameraFit}
            />
          </RibbonGroup>
        </>
      )}

      {workspaceMode === 'drawing' && (
        <>
          <RibbonGroup title="Create Views">
            <RibbonButton
              label="Select"
              compact
              icon={<MousePointer2 className="h-4 w-4" />}
              active={drawingTool === 'select'}
              onClick={() => setDrawingTool('select')}
            />
            <RibbonButton
              label="Base View"
              compact
              icon={<Square className="h-4 w-4 text-cad-accent" />}
              onClick={() => setBaseViewModalOpen(true)}
              title="Place OpenCASCADE HLR Base View (Part, Assembly, or Exploded)"
            />
            <RibbonButton
              label="Projected"
              compact
              icon={<LayoutGrid className="h-4 w-4 text-cad-accent" />}
              active={drawingTool === 'projected_view'}
              onClick={() => setDrawingTool('projected_view')}
              title="Click a Base View & drag right/left/up/down/diagonal for aligned orthographic or iso projection"
            />
            <RibbonButton
              label="Section"
              compact
              icon={<Scissors className="h-4 w-4 text-amber-600" />}
              active={drawingTool === 'section_view'}
              onClick={() => setDrawingTool('section_view')}
              title="Draw cutting line A-A across a view to slice with BRepAlgoAPI_Cut + diagonal hatching"
            />
            <RibbonButton
              label="Detail"
              compact
              icon={<ZoomIn className="h-4 w-4 text-sky-600" />}
              active={drawingTool === 'detail_view'}
              onClick={() => setDrawingTool('detail_view')}
              title="Draw circular detail crop magnified at 2:1"
            />
            <RibbonButton
              label="Update"
              compact
              icon={
                <RefreshCw
                  className={`h-4 w-4 ${drawing?.is_stale ? 'text-amber-500' : 'text-emerald-600'}`}
                />
              }
              active={Boolean(drawing?.is_stale)}
              onClick={() => void updateAllDrawingViews()}
              title="Re-project all views from live 3D Part & Assembly"
            />
          </RibbonGroup>

          <RibbonGroup title="Annotate">
            <RibbonButton
              label="Dim (D)"
              compact
              icon={<Ruler className="h-4 w-4 text-cad-accent" />}
              active={drawingTool === 'dimension'}
              onClick={() => setDrawingTool('dimension')}
              title="Smart Dimension: Click circles for Ø/R, lines for length, or 2 snap points (D)"
            />
            <RibbonButton
              label="Ctr Mark"
              compact
              icon={<Crosshair className="h-4 w-4 text-red-500" />}
              active={drawingTool === 'centermark'}
              onClick={() => setDrawingTool('centermark')}
              title="1-click ISO Centermark on projected circle or hole"
            />
            <RibbonButton
              label="Ctr Line"
              compact
              icon={<Minus className="h-4 w-4 text-red-500" />}
              active={drawingTool === 'centerline'}
              onClick={() => setDrawingTool('centerline')}
              title="2-point bisector Centerline"
            />
            <RibbonButton
              label="Note"
              compact
              icon={<MessageSquare className="h-4 w-4" />}
              active={drawingTool === 'note'}
              onClick={() => setDrawingTool('note')}
              title="Leader Note callout"
            />
            <RibbonButton
              label="Roughness"
              compact
              icon={<Triangle className="h-4 w-4 rotate-180" />}
              active={drawingTool === 'surface_finish'}
              onClick={() => setDrawingTool('surface_finish')}
              title="ISO Surface Finish / Ra roughness symbol"
            />
            <RibbonButton
              label="Weld"
              compact
              icon={<Triangle className="h-4 w-4" />}
              active={drawingTool === 'weld'}
              onClick={() => setDrawingTool('weld')}
              title="ISO / AWS Weld symbol callout"
            />
          </RibbonGroup>

          <RibbonGroup title="Assembly">
            <RibbonButton
              label="Parts List"
              compact
              icon={<Table2 className="h-4 w-4 text-cad-accent" />}
              active={Boolean(activeDrawingSheet?.bom_table.visible)}
              onClick={() => {
                if (!activeDrawingSheet) return;
                void updateActiveDrawingSheet({
                  bom_table: {
                    ...activeDrawingSheet.bom_table,
                    visible: !activeDrawingSheet.bom_table.visible,
                  },
                });
              }}
              title="Toggle Assembly BOM Parts List table on active sheet"
            />
            <RibbonButton
              label="Balloon"
              compact
              icon={<CircleDot className="h-4 w-4 text-cad-accent" />}
              active={drawingTool === 'balloon'}
              onClick={() => setDrawingTool('balloon')}
              title="Click any component edge in an assembly view to attach a numbered BOM Balloon"
            />
          </RibbonGroup>

          <RibbonGroup title="Sheet">
            <RibbonButton
              label="Setup"
              compact
              icon={<Settings2 className="h-4 w-4" />}
              onClick={() => setSheetSetupModalOpen(true)}
              title="Paper Size (A4–A1, ANSI A–D) & First/Third-Angle Projection Standard"
            />
            <RibbonButton
              label="Title Blk"
              compact
              icon={<FileSpreadsheet className="h-4 w-4" />}
              onClick={() => setTitleBlockModalOpen(true)}
              title="Edit Title Block fields (or double-click Title Block on sheet)"
            />
            <RibbonButton
              label="Reset"
              compact
              icon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void resetDrawing()}
              title="Reset default Part & Assembly drawing sheets"
            />
          </RibbonGroup>

          <RibbonGroup title="Export">
            <RibbonButton
              label="PDF Sheet"
              compact
              icon={<Download className="h-4 w-4 text-red-600" />}
              onClick={() => {
                window.open(cadApi.getDrawingExportUrl('pdf', null), '_blank');
                showToast('Exporting 1:1 Multi-Sheet Vector PDF via ReportLab…');
              }}
              title="Export print-ready 1:1 Vector PDF (All Sheets)"
            />
            <RibbonButton
              label="DXF"
              compact
              icon={<FileDown className="h-4 w-4 text-cad-accent" />}
              onClick={() => {
                window.open(cadApi.getDrawingExportUrl('dxf', activeSheetId), '_blank');
                showToast('Exporting layered CAD DXF (VISIBLE/HIDDEN/CENTER/HATCH/DIMS)…');
              }}
              title="Export active sheet as layered CAD DXF via ezdxf"
            />
            <RibbonButton
              label="SVG"
              compact
              icon={<FileDown className="h-4 w-4 text-emerald-600" />}
              onClick={() => {
                window.open(cadApi.getDrawingExportUrl('svg', activeSheetId), '_blank');
                showToast('Exporting 1:1 Vector SVG…');
              }}
              title="Export active sheet as standalone 1:1 SVG"
            />
            <RibbonButton
              label="All..."
              compact
              icon={<Box className="h-4 w-4" />}
              onClick={() => setExportModalOpen(true)}
              title="Open Full Export Dialog (STEP, IGES, STL, 3MF, OBJ, GLB, PDF, DXF, SVG)"
            />
          </RibbonGroup>
        </>
      )}
    </div>
  );
};
