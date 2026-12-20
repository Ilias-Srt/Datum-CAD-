import { create } from 'zustand';
import { cadApi } from '../api/cadApi';
import {
  cloneEntityRotated,
  cloneEntityTranslated,
  nextSketchId,
} from '../modes/sketch/sketchMath';
import type {
  ActiveRelationDialogState,
  AssemblyResponse,
  AssemblyToolMode,
  MateConnectorRef,
  RelationType,
} from '../types/assembly';
import type {
  BomTablePlacement,
  DimType,
  DrawingDocumentResponse,
  DrawingTool,
  NoteKind,
  PaperOrientation,
  PaperSize,
  ProjectionStandard,
  TitleBlockData,
  ToleranceType,
  ViewOrientation,
  ViewSource,
  ViewStyle,
} from '../types/drawing';
import type {
  BackendHealth,
  CameraCommand,
  DisplayStyle,
  PartResponse,
  ProjectionMode,
  SelectedEntity,
  SelectionFilter,
  ThemeMode,
  UnitSystem,
  WorkspaceMode,
} from '../types/cad';

export interface ReferenceMesh {
  id: string;
  name: string;
  positions: number[];
  normals: number[];
  triangle_count: number;
  bbox_min: [number, number, number];
  bbox_max: [number, number, number];
  scale: number;
  visible: boolean;
}

export interface ProjectSummary {
  project_name: string;
  part_name: string;
  assembly_name: string;
  drawing_name: string;
  feature_count: number;
  body_count: number;
  component_count: number;
  sheet_count: number;
  custom_material_count: number;
  autosave: { exists: boolean; size_bytes: number; saved_at: string } | null;
}

export interface BrepMeasureResult {
  mode: 'single' | 'pair';
  entity_a: Record<string, unknown>;
  entity_b?: Record<string, unknown>;
  summary?: string;
  min_distance_mm?: number;
  delta_mm?: [number, number, number];
  point_a?: [number, number, number];
  point_b?: [number, number, number];
  center_to_center_mm?: number | null;
  angle_deg?: number | null;
}

export interface SectionAnalysisState {
  enabled: boolean;
  plane: 'xy' | 'xz' | 'yz' | 'custom';
  offset: number;
  flipped: boolean;
  customNormal?: [number, number, number];
  customOrigin?: [number, number, number];
}
import type {
  ActiveFeatureDialogState,
  FeaturePreviewResponse,
  FeatureType,
  TopologyRef,
} from '../types/features';
import type {
  AppearancePreset,
  MaterialSpec,
  PbrAppearance,
} from '../types/materials';
import type {
  ConstraintType,
  GlobalParameter,
  PointRef,
  SketchConstraint,
  SketchDocument,
  SketchEntity,
  SketchPlane,
  SketchTool,
} from '../types/sketch';

export function entityKey(e: SelectedEntity): string {
  if (e.kind === 'origin' || e.kind === 'work_plane' || e.kind === 'work_axis' || e.kind === 'work_point') {
    return `${e.kind}:${e.id}`;
  }
  return `${e.kind}:${e.bodyId}:${e.id}`;
}

export function buildTopologyRef(part: PartResponse | null, e: SelectedEntity): TopologyRef {
  if (e.kind === 'origin') {
    return { kind: 'origin', entity_id: e.id };
  }
  if (e.kind === 'work_plane' || e.kind === 'work_axis' || e.kind === 'work_point') {
    return { kind: e.kind, entity_id: e.id };
  }
  const body = part?.bodies.find((b) => b.body_id === e.bodyId);
  if (e.kind === 'face') {
    const f = body?.faces.find((x) => x.face_id === e.id);
    return {
      kind: 'face',
      entity_id: e.id,
      body_id: e.bodyId,
      signature: f
        ? {
            geom_type: f.metadata.surface_type,
            centroid: f.metadata.center,
            normal: f.metadata.normal,
            axis: f.metadata.axis,
            area_or_length: f.metadata.area,
            radius: f.metadata.radius,
          }
        : null,
    };
  }
  if (e.kind === 'edge') {
    const ed = body?.edges.find((x) => x.edge_id === e.id);
    const mid: [number, number, number] | null = ed
      ? ed.metadata.center ?? [
          (ed.metadata.start[0] + ed.metadata.end[0]) * 0.5,
          (ed.metadata.start[1] + ed.metadata.end[1]) * 0.5,
          (ed.metadata.start[2] + ed.metadata.end[2]) * 0.5,
        ]
      : null;
    return {
      kind: 'edge',
      entity_id: e.id,
      body_id: e.bodyId,
      signature: ed
        ? {
            geom_type: ed.metadata.curve_type,
            centroid: mid,
            axis: ed.metadata.axis,
            area_or_length: ed.metadata.length,
            radius: ed.metadata.radius,
          }
        : null,
    };
  }
  if (e.kind === 'vertex') {
    const v = body?.vertices.find((x) => x.vertex_id === e.id);
    return {
      kind: 'vertex',
      entity_id: e.id,
      body_id: e.bodyId,
      signature: v ? { geom_type: 'vertex', centroid: v.position } : null,
    };
  }
  return { kind: 'face', entity_id: e.id, body_id: e.bodyId };
}

export interface SketchToolOptions {
  polygonSides: number;
  polygonInscribed: boolean;
  filletRadius: number;
  offsetDistance: number;
  patternCountX: number;
  patternSpacingX: number;
  patternCountY: number;
  patternSpacingY: number;
  circularCount: number;
  circularAngleDeg: number;
}

interface CadStoreState {
  theme: ThemeMode;
  units: UnitSystem;
  workspaceMode: WorkspaceMode;
  displayStyle: DisplayStyle;
  projectionMode: ProjectionMode;
  selectionFilter: SelectionFilter;

  showOriginPlanes: boolean;
  showOriginAxes: boolean;
  showVertices: boolean;

  browserOpen: boolean;
  inspectorOpen: boolean;
  parametersModalOpen: boolean;

  activeTool: string;
  toolHint: string;
  toastMessage: string | null;

  backendStatus: 'connecting' | 'connected' | 'error';
  backendInfo: BackendHealth | null;

  part: PartResponse | null;
  loadingPart: boolean;
  rebuilding: boolean;
  partError: string | null;

  bodyVisibility: Record<string, boolean>;
  sketchVisibility: Record<string, boolean>;
  selectedEntities: SelectedEntity[];
  hoveredEntity: SelectedEntity | null;
  hoveredFeatureFaceIds: string[];
  cursorCoords: [number, number, number] | null;

  cameraCommand: CameraCommand | null;

  // Stage 2: Parametric 2D Sketcher state
  sketchMode: 'none' | 'picking_plane' | 'editing';
  activeSketch: SketchDocument | null;
  activeSketchBeforeEdit: SketchDocument | null;
  sketchTool: SketchTool;
  sketchToolOptions: SketchToolOptions;
  sketchGridSnap: boolean;
  sketchShowGrid: boolean;
  sketchPeek3D: boolean;
  sketchSolving: boolean;
  sketchSolveMessage: string;
  sketchSelectedEntityIds: string[];
  sketchSelectedPointRefs: PointRef[];
  sketchHoveredEntityId: string | null;
  sketchEditingConstraintId: string | null;
  previousProjectionBeforeSketch: ProjectionMode;

  // Stage 3: Parametric 3D Feature Modeling & History state
  activeFeatureDialog: ActiveFeatureDialogState | null;
  featurePreview: FeaturePreviewResponse | null;
  previewLoading: boolean;
  showWorkGeometry: boolean;
  miniToolbarPos: [number, number] | null;

  // Stage 4: Materials, Appearances & Physical Properties state
  materials: MaterialSpec[];
  appearancePresets: AppearancePreset[];
  materialsModalOpen: boolean;
  materialsModalTab: 'materials' | 'appearances';
  physicalPropsModalOpen: boolean;
  showCenterOfMass: boolean;
  showPrincipalAxes: boolean;

  // Stage 5: Assembly Studio state
  assembly: AssemblyResponse | null;
  assemblyLoading: boolean;
  assemblyToolMode: AssemblyToolMode;
  selectedInstanceId: string | null;
  isolatedInstanceId: string | null;
  activeRelationDialog: ActiveRelationDialogState | null;
  placeComponentModalOpen: boolean;
  bomModalOpen: boolean;
  drivingRelationId: string | null;
  interferencePanelOpen: boolean;
  explodePanelOpen: boolean;

  // Stage 6: 2D Technical Drawings Studio state
  drawing: DrawingDocumentResponse | null;
  drawingLoading: boolean;
  activeSheetId: string;
  drawingTool: DrawingTool;
  selectedDrawingViewId: string | null;
  selectedDimensionId: string | null;
  selectedNoteId: string | null;
  baseViewModalOpen: boolean;
  sheetSetupModalOpen: boolean;
  titleBlockModalOpen: boolean;

  // Stage 7: Import/Export, Reference Meshes & Native .datum Project state
  exportModalOpen: boolean;
  importModalOpen: boolean;
  projectModalOpen: boolean;
  referenceMeshes: ReferenceMesh[];
  projectSummary: ProjectSummary | null;
  lastAutoSaveAt: string | null;

  // Stage 8: Standard Parts, Command Palette, Measure & 3D Section Analysis
  standardPartsModalOpen: boolean;
  commandPaletteOpen: boolean;
  measureResult: BrepMeasureResult | null;
  sectionAnalysis: SectionAnalysisState;

  // General Actions
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setUnits: (units: UnitSystem) => void;
  toggleUnits: () => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setDisplayStyle: (style: DisplayStyle) => void;
  setProjectionMode: (mode: ProjectionMode) => void;
  toggleProjectionMode: () => void;
  setSelectionFilter: (filter: SelectionFilter) => void;

  toggleOriginPlanes: () => void;
  toggleOriginAxes: () => void;
  toggleVertices: () => void;
  toggleBodyVisibility: (bodyId: string) => void;
  toggleSketchVisibility: (sketchId: string) => void;

  setBrowserOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setParametersModalOpen: (open: boolean) => void;

  setActiveTool: (tool: string, hint: string) => void;
  showToast: (message: string) => void;

  selectEntity: (entity: SelectedEntity | null, additive?: boolean, screenPos?: [number, number] | null) => void;
  clearSelection: () => void;
  setMiniToolbarPos: (pos: [number, number] | null) => void;
  toggleWorkGeometry: () => void;

  // Stage 3: 3D Feature Modeling, Rollback & Undo/Redo Actions
  openFeatureDialog: (
    featureType: FeatureType,
    initialParams?: Record<string, unknown>,
    editing?: { id: string; name: string; params: Record<string, unknown> }
  ) => void;
  updateFeatureDialogParams: (partial: Record<string, unknown>) => void;
  setFeatureDialogName: (name: string) => void;
  closeFeatureDialog: () => void;
  requestFeaturePreview: () => Promise<void>;
  commitFeatureDialog: () => Promise<void>;
  deleteFeatureById: (featureId: string) => Promise<void>;
  toggleSuppressFeatureById: (featureId: string) => Promise<void>;
  renameFeatureById: (featureId: string, name: string) => Promise<void>;
  rollbackTo: (rollbackIndex: number) => Promise<void>;
  undoPart: () => Promise<void>;
  redoPart: () => Promise<void>;
  expandTangentLoopInDialog: () => Promise<void>;
  appendSelectedEntityToFeatureDialog: (entity: SelectedEntity) => void;

  // Stage 4: Materials, Appearances & CoM Actions
  openMaterialsModal: (tab?: 'materials' | 'appearances') => void;
  setMaterialsModalOpen: (open: boolean) => void;
  setPhysicalPropsModalOpen: (open: boolean) => void;
  toggleShowCenterOfMass: () => void;
  toggleShowPrincipalAxes: () => void;
  assignMaterial: (materialId: string, bodyId?: string | null) => Promise<void>;
  assignAppearance: (bodyId: string, faceIds: string[], appearance: PbrAppearance | null) => Promise<void>;
  saveCustomMaterial: (payload: {
    id?: string;
    name: string;
    density_g_cm3: number;
    appearance: PbrAppearance;
    youngs_modulus_gpa?: number | null;
    yield_strength_mpa?: number | null;
    notes?: string;
  }) => Promise<void>;
  deleteCustomMaterial: (materialId: string) => Promise<void>;

  // Stage 5: Assembly Studio Actions
  loadAssembly: () => Promise<void>;
  resetAssembly: () => Promise<void>;
  setAssemblyToolMode: (mode: AssemblyToolMode) => void;
  setSelectedInstanceId: (id: string | null) => void;
  toggleIsolateInstance: (id: string | null) => void;
  setPlaceComponentModalOpen: (open: boolean) => void;
  setBomModalOpen: (open: boolean) => void;
  setInterferencePanelOpen: (open: boolean) => void;
  setExplodePanelOpen: (open: boolean) => void;
  setDrivingRelationId: (id: string | null) => void;

  openRelationDialog: (category: 'joint' | 'constraint', relationType: RelationType) => void;
  updateRelationDialog: (partial: Partial<ActiveRelationDialogState>) => void;
  assignMateConnectorPick: (conn: MateConnectorRef) => void;
  closeRelationDialog: () => void;
  commitRelationDialog: () => Promise<void>;

  placeAssemblyComponent: (partId: string) => Promise<void>;
  importStepToAssembly: (filename: string, content: string, materialId?: string) => Promise<void>;
  updateAssemblyComponent: (
    instanceId: string,
    payload: {
      name?: string;
      grounded?: boolean;
      visible?: boolean;
      transparent?: boolean;
      suppressed?: boolean;
      position?: [number, number, number];
      quaternion?: [number, number, number, number];
      explode_offset?: [number, number, number];
    }
  ) => Promise<void>;
  duplicateAssemblyComponent: (instanceId: string) => Promise<void>;
  deleteAssemblyComponent: (instanceId: string) => Promise<void>;
  patternAssemblyComponent: (
    sourceId: string,
    mode: 'linear' | 'circular',
    count: number,
    spacingOrAngle: number
  ) => Promise<void>;
  updateAssemblyRelation: (
    relationId: string,
    payload: { flip?: boolean; offset?: number; angle_deg?: number; suppressed?: boolean }
  ) => Promise<void>;
  deleteAssemblyRelation: (relationId: string) => Promise<void>;
  dragAssemblyComponent: (
    instanceId: string,
    pos: [number, number, number],
    quat?: [number, number, number, number]
  ) => Promise<void>;
  driveAssemblyRelation: (relationId: string, value: number) => Promise<void>;
  runAssemblyInterferenceCheck: () => Promise<void>;
  setAssemblyExplode: (factor: number) => Promise<void>;

  // Stage 6: 2D Technical Drawings Actions
  loadDrawing: () => Promise<void>;
  resetDrawing: () => Promise<void>;
  updateAllDrawingViews: () => Promise<void>;
  setActiveSheetId: (sheetId: string) => void;
  setDrawingTool: (tool: DrawingTool) => void;
  setSelectedDrawingViewId: (viewId: string | null) => void;
  setSelectedDimensionId: (dimId: string | null) => void;
  setSelectedNoteId: (noteId: string | null) => void;
  setBaseViewModalOpen: (open: boolean) => void;
  setSheetSetupModalOpen: (open: boolean) => void;
  setTitleBlockModalOpen: (open: boolean) => void;

  addDrawingSheet: (payload?: {
    name?: string;
    paper_size?: PaperSize;
    orientation?: PaperOrientation;
    projection_standard?: ProjectionStandard;
  }) => Promise<void>;
  updateActiveDrawingSheet: (payload: {
    name?: string;
    paper_size?: PaperSize;
    orientation?: PaperOrientation;
    projection_standard?: ProjectionStandard;
    title_block?: TitleBlockData;
    bom_table?: BomTablePlacement;
  }) => Promise<void>;
  deleteDrawingSheet: (sheetId: string) => Promise<void>;
  addBaseDrawingView: (payload: {
    source: ViewSource;
    orientation: ViewOrientation;
    scale: number;
    style: ViewStyle;
    show_tangent_edges?: boolean;
    x: number;
    y: number;
    label?: string;
  }) => Promise<void>;
  addProjectedDrawingView: (
    parentViewId: string,
    direction: 'right' | 'left' | 'top' | 'bottom' | 'iso',
    distanceMm?: number
  ) => Promise<void>;
  addSectionDrawingView: (payload: {
    parent_view_id: string;
    label: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    flip?: boolean;
    x: number;
    y: number;
    scale?: number;
  }) => Promise<void>;
  addDetailDrawingView: (payload: {
    parent_view_id: string;
    label: string;
    cx: number;
    cy: number;
    radius: number;
    scale: number;
    x: number;
    y: number;
  }) => Promise<void>;
  updateDrawingView: (
    viewId: string,
    payload: {
      x?: number;
      y?: number;
      scale?: number;
      style?: ViewStyle;
      show_tangent_edges?: boolean;
      label?: string;
    }
  ) => Promise<void>;
  deleteDrawingView: (viewId: string) => Promise<void>;
  addDrawingDimension: (payload: {
    view_id: string;
    dim_type: DimType;
    p1: [number, number];
    p2: [number, number];
    p3?: [number, number] | null;
    text_offset?: [number, number];
    value: number;
    precision?: number;
    prefix?: string;
    suffix?: string;
    tolerance_type?: ToleranceType;
    tol_plus?: number;
    tol_minus?: number;
    override_text?: string;
    inspection?: boolean;
  }) => Promise<void>;
  updateDrawingDimension: (
    dimId: string,
    payload: {
      text_offset?: [number, number];
      precision?: number;
      prefix?: string;
      suffix?: string;
      tolerance_type?: ToleranceType;
      tol_plus?: number;
      tol_minus?: number;
      override_text?: string;
      inspection?: boolean;
    }
  ) => Promise<void>;
  deleteDrawingDimension: (dimId: string) => Promise<void>;
  addDrawingCenter: (payload: {
    view_id: string;
    kind: 'centermark' | 'centerline';
    p1: [number, number];
    p2?: [number, number] | null;
    radius?: number;
  }) => Promise<void>;
  deleteDrawingCenter: (centerId: string) => Promise<void>;
  addDrawingNote: (payload: {
    view_id?: string | null;
    kind: NoteKind;
    anchor_sheet: [number, number];
    elbow_sheet: [number, number];
    text: string;
    symbol_code?: string;
  }) => Promise<void>;
  updateDrawingNote: (
    noteId: string,
    payload: { text?: string; symbol_code?: string }
  ) => Promise<void>;
  deleteDrawingNote: (noteId: string) => Promise<void>;
  addDrawingBalloon: (payload: {
    view_id: string;
    component_id: string;
    item_no?: string;
    part_name?: string;
    anchor_model: [number, number];
    bubble_sheet: [number, number];
  }) => Promise<void>;
  deleteDrawingBalloon: (balloonId: string) => Promise<void>;

  // Stage 7: Import / Export / .datum Project Actions
  setExportModalOpen: (open: boolean) => void;
  setImportModalOpen: (open: boolean) => void;
  setProjectModalOpen: (open: boolean) => void;
  refreshProjectSummary: () => Promise<void>;
  importCadToWorkspace: (payload: {
    filename: string;
    content_base64: string;
    scale?: number;
    replace_part?: boolean;
    target?: 'part' | 'assembly';
    material_id?: string;
  }) => Promise<void>;
  importReferenceMeshFile: (filename: string, contentBase64: string, scale?: number) => Promise<void>;
  updateReferenceMesh: (id: string, partial: Partial<Pick<ReferenceMesh, 'scale' | 'visible'>>) => void;
  deleteReferenceMesh: (id: string) => void;
  openDatumProjectFile: (filename: string, contentBase64: string) => Promise<void>;
  triggerAutoSave: (silent?: boolean) => Promise<void>;
  recoverAutoSave: () => Promise<void>;
  createNewBlankProject: (name: string) => Promise<void>;
  resetDemoProject: () => Promise<void>;

  // Stage 8 Actions
  setStandardPartsModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  updateSectionAnalysis: (partial: Partial<SectionAnalysisState>) => void;
  runBrepMeasure: () => Promise<void>;
  clearMeasureResult: () => void;
  insertStandardPart: (payload: Parameters<typeof cadApi.insertStandardPart>[0]) => Promise<void>;
  loadSliderCrankDemo: () => Promise<void>;
  setHoveredEntity: (entity: SelectedEntity | null) => void;
  setHoveredFeatureFaceIds: (faceIds: string[]) => void;
  setCursorCoords: (coords: [number, number, number] | null) => void;

  issueCameraPreset: (direction: [number, number, number], up?: [number, number, number]) => void;
  issueCameraFit: () => void;
  issueCameraHome: () => void;

  loadInitialData: () => Promise<void>;
  rebuildPart: (params: Record<string, number>) => Promise<void>;
  resetPart: () => Promise<void>;
  saveUserParameters: (params: GlobalParameter[]) => Promise<void>;

  // Stage 2: Sketch Actions
  startSketchPlanePick: () => void;
  cancelSketchPlanePick: () => void;
  enterSketchOnPlane: (plane: SketchPlane, existing?: SketchDocument) => void;
  editExistingSketch: (sketchId: string) => void;
  finishSketch: () => Promise<void>;
  cancelSketch: () => void;
  deleteSavedSketch: (sketchId: string) => Promise<void>;

  setSketchTool: (tool: SketchTool) => void;
  updateSketchToolOptions: (partial: Partial<SketchToolOptions>) => void;
  toggleSketchGridSnap: () => void;
  toggleSketchShowGrid: () => void;
  toggleSketchPeek3D: () => void;
  lookAtSketchPlane: () => void;

  setSketchSelection: (entityIds: string[], pointRefs?: PointRef[]) => void;
  toggleSketchEntitySelection: (entityId: string, additive: boolean) => void;
  setSketchHoveredEntityId: (entityId: string | null) => void;
  setSketchEditingConstraintId: (cid: string | null) => void;

  mutateActiveSketch: (
    updater: (doc: SketchDocument) => { entities: SketchEntity[]; constraints: SketchConstraint[] }
  ) => Promise<void>;
  solveActiveSketchNow: () => Promise<void>;
  toggleConstructionOnSelection: () => Promise<void>;
  deleteSelectedSketchEntities: () => Promise<void>;
  applyConstraintToSelection: (type: ConstraintType) => Promise<void>;
  updateDimensionConstraint: (cid: string, expressionOrValue: string) => Promise<void>;
  deleteConstraintById: (cid: string) => Promise<void>;
  project3DTargetToSketch: (kind: 'edge' | 'face', targetId: string) => Promise<void>;
  applyLinearPatternToSelection: () => Promise<void>;
  applyCircularPatternToSelection: () => Promise<void>;
}

let cameraCommandCounter = 1;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let solveRequestSeq = 0;
let previewRequestSeq = 0;
let previewDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function getCombinedParamMap(part: PartResponse | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!part) return out;
  for (const p of part.parameters) out[p.name] = p.value;
  for (const up of part.user_parameters ?? []) out[up.name] = up.value;
  return out;
}

const SKETCH_TOOL_HINTS: Record<SketchTool, string> = {
  select: 'Click sketch geometry to select · Drag endpoints to move · Press D for Dimension · X for Construction · Del to delete',
  line: 'Line: Click start and next points (chains automatically) · Right-click or Esc to finish chain · Hold Ctrl to disable snap',
  centerline: 'Construction Line: Click two points to draw a centerline / mirror axis (dashed amber)',
  rect_2pt: '2-Point Rectangle: Click opposite corners to create a constrained rectangle',
  rect_center: 'Center Rectangle: Click center point, then click a corner point',
  rect_3pt: '3-Point Oriented Rectangle: Click base start, base end, then height point',
  circle_center: 'Center Circle: Click center point, then click a radius point',
  circle_3pt: '3-Point Circle: Click three points along the circumference',
  arc_3pt: '3-Point Arc: Click start point, end point, then a point along the arc curve',
  arc_center: 'Center-Start-End Arc: Click arc center, start point, then end angle point',
  arc_tangent: 'Tangent Arc: Click an existing line endpoint, then click the arc destination point',
  slot: 'Straight Slot: Click center 1, center 2, then click to set slot width/radius',
  polygon: 'Regular Polygon: Adjust sides N (3–64) in Inspector, click center then vertex/flat point',
  spline: 'Cubic B-Spline: Click control points · Double-click or press Enter/Esc to finish spline',
  point: 'Point: Click anywhere on the sketch plane to place a reference / hole center point',
  dimension: 'Driving Dimension (D): Click a line, circle/arc, two points, or two lines · Double-click label to type formula (e.g. base_w / 2)',
  project: 'Project Geometry: Click any 3D edge or face on the solid model to project exact reference curves onto this sketch',
  trim: 'Trim: Click any segment to trim it cleanly to the nearest intersecting sketch entities',
  extend: 'Extend: Click near a line endpoint to extend it to the nearest intersecting entity',
  offset: 'Offset: Select entities, set offset distance in Inspector, and click Apply Offset (or click an entity directly)',
  fillet_2d: '2D Fillet: Set radius in Inspector, then click two intersecting lines to create a tangent corner fillet',
  mirror: 'Mirror: Select entities first, then click a centerline/line to mirror symmetrically across it',
  pattern_linear: 'Linear Pattern: Select sketch entities, configure Count & Spacing in Inspector, then click Apply',
  pattern_circular: 'Circular Pattern: Select sketch entities, configure Count & Angle in Inspector, then click Apply',
};

export const useCadStore = create<CadStoreState>((set, get) => ({
  theme: 'light',
  units: 'mm',
  workspaceMode: 'part',
  displayStyle: 'shaded_edges',
  projectionMode: 'perspective',
  selectionFilter: 'smart',

  showOriginPlanes: true,
  showOriginAxes: true,
  showVertices: false,

  browserOpen: true,
  inspectorOpen: true,
  parametersModalOpen: false,

  activeTool: 'Select',
  toolHint:
    'Click faces or edges to inspect analytical B-Rep properties · Shift+Click to multi-select · Drag Right/Middle to orbit · F to Fit All',
  toastMessage: null,

  backendStatus: 'connecting',
  backendInfo: null,

  part: null,
  loadingPart: true,
  rebuilding: false,
  partError: null,

  bodyVisibility: {},
  sketchVisibility: {},
  selectedEntities: [],
  hoveredEntity: null,
  hoveredFeatureFaceIds: [],
  cursorCoords: null,

  cameraCommand: null,

  sketchMode: 'none',
  activeSketch: null,
  activeSketchBeforeEdit: null,
  sketchTool: 'select',
  sketchToolOptions: {
    polygonSides: 6,
    polygonInscribed: true,
    filletRadius: 4,
    offsetDistance: 5,
    patternCountX: 3,
    patternSpacingX: 15,
    patternCountY: 1,
    patternSpacingY: 15,
    circularCount: 6,
    circularAngleDeg: 360,
  },
  sketchGridSnap: true,
  sketchShowGrid: true,
  sketchPeek3D: false,
  sketchSolving: false,
  sketchSolveMessage: '',
  sketchSelectedEntityIds: [],
  sketchSelectedPointRefs: [],
  sketchHoveredEntityId: null,
  sketchEditingConstraintId: null,
  previousProjectionBeforeSketch: 'perspective',

  activeFeatureDialog: null,
  featurePreview: null,
  previewLoading: false,
  showWorkGeometry: true,
  miniToolbarPos: null,

  materials: [],
  appearancePresets: [],
  materialsModalOpen: false,
  materialsModalTab: 'materials',
  physicalPropsModalOpen: false,
  showCenterOfMass: false,
  showPrincipalAxes: false,

  assembly: null,
  assemblyLoading: false,
  assemblyToolMode: 'select',
  selectedInstanceId: null,
  isolatedInstanceId: null,
  activeRelationDialog: null,
  placeComponentModalOpen: false,
  bomModalOpen: false,
  drivingRelationId: null,
  interferencePanelOpen: false,
  explodePanelOpen: false,

  drawing: null,
  drawingLoading: false,
  activeSheetId: 'sheet_1',
  drawingTool: 'select',
  selectedDrawingViewId: null,
  selectedDimensionId: null,
  selectedNoteId: null,
  baseViewModalOpen: false,
  sheetSetupModalOpen: false,
  titleBlockModalOpen: false,

  exportModalOpen: false,
  importModalOpen: false,
  projectModalOpen: false,
  referenceMeshes: [],
  projectSummary: null,
  lastAutoSaveAt: null,

  standardPartsModalOpen: false,
  commandPaletteOpen: false,
  measureResult: null,
  sectionAnalysis: {
    enabled: false,
    plane: 'xz',
    offset: 0,
    flipped: false,
  },

  setTheme: (theme) => {
    document.documentElement.dataset.theme = theme;
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    set({ theme: next });
  },

  setUnits: (units) => set({ units }),
  toggleUnits: () => set((s) => ({ units: s.units === 'mm' ? 'in' : 'mm' })),

  setWorkspaceMode: (workspaceMode) => {
    if (get().sketchMode !== 'none') {
      get().showToast('Finish or cancel the active 2D Sketch before switching workspaces.');
      return;
    }
    const hints: Record<WorkspaceMode, string> = {
      part: 'Part Studio · Click B-Rep faces or edges to inspect · Shift+Click to measure between entities',
      assembly: 'Assembly Studio · Click Smart Joint or Constrain to mate · Right-click joints to Drive · Press G/R to Move/Rotate',
      drawing: 'Drawing Studio · OpenCASCADE HLR 2D Vector Projection · Drag views to reposition · Press D for Smart Dimensions',
    };
    set({ workspaceMode, activeTool: 'Select', toolHint: hints[workspaceMode] });
    if (workspaceMode === 'assembly' && !get().assembly) {
      void get().loadAssembly();
    }
    if (workspaceMode === 'drawing') {
      void get().loadDrawing();
    }
  },

  setDisplayStyle: (displayStyle) => set({ displayStyle }),
  setProjectionMode: (projectionMode) => set({ projectionMode }),
  toggleProjectionMode: () =>
    set((s) => ({
      projectionMode: s.projectionMode === 'perspective' ? 'orthographic' : 'perspective',
    })),

  setSelectionFilter: (selectionFilter) => set({ selectionFilter }),

  toggleOriginPlanes: () => set((s) => ({ showOriginPlanes: !s.showOriginPlanes })),
  toggleOriginAxes: () => set((s) => ({ showOriginAxes: !s.showOriginAxes })),
  toggleVertices: () => set((s) => ({ showVertices: !s.showVertices })),
  toggleBodyVisibility: (bodyId) =>
    set((s) => ({
      bodyVisibility: {
        ...s.bodyVisibility,
        [bodyId]: s.bodyVisibility[bodyId] === false ? true : false,
      },
    })),
  toggleSketchVisibility: (sketchId) =>
    set((s) => ({
      sketchVisibility: {
        ...s.sketchVisibility,
        [sketchId]: s.sketchVisibility[sketchId] === false ? true : false,
      },
    })),

  setBrowserOpen: (browserOpen) => set({ browserOpen }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  setParametersModalOpen: (parametersModalOpen) => set({ parametersModalOpen }),

  setActiveTool: (activeTool, toolHint) => set({ activeTool, toolHint }),

  showToast: (message) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: message });
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
    }, 3400);
  },

  selectEntity: (entity, additive = false, screenPos = null) => {
    if (!entity) {
      if (!additive) set({ selectedEntities: [], miniToolbarPos: null });
      return;
    }
    const key = entityKey(entity);
    set((s) => {
      if (!additive) {
        return { selectedEntities: [entity], miniToolbarPos: screenPos ?? s.miniToolbarPos };
      }
      const exists = s.selectedEntities.some((e) => entityKey(e) === key);
      if (exists) {
        const next = s.selectedEntities.filter((e) => entityKey(e) !== key);
        return { selectedEntities: next, miniToolbarPos: next.length ? screenPos : null };
      }
      return { selectedEntities: [...s.selectedEntities, entity], miniToolbarPos: screenPos ?? s.miniToolbarPos };
    });
  },

  clearSelection: () => set({ selectedEntities: [], miniToolbarPos: null }),
  setMiniToolbarPos: (miniToolbarPos) => set({ miniToolbarPos }),
  toggleWorkGeometry: () => set((s) => ({ showWorkGeometry: !s.showWorkGeometry })),

  // -------------------------------------------------------------------------
  // Stage 3: 3D Feature Dialogs, Preview, Rollback, Undo/Redo
  // -------------------------------------------------------------------------

  openFeatureDialog: (featureType, initialParams = {}, editing) => {
    const state = get();
    if (state.sketchMode !== 'none') {
      state.showToast('Finish or cancel the active 2D Sketch first.');
      return;
    }
    const part = state.part;
    const sel = state.selectedEntities;
    const sketchesWithProfiles = (part?.sketches ?? []).filter((s) => s.profiles.length > 0);
    const lastSketch = sketchesWithProfiles[sketchesWithProfiles.length - 1] ?? part?.sketches?.[part.sketches.length - 1];
    const selFaces = sel.filter((e) => e.kind === 'face').map((e) => buildTopologyRef(part, e));
    const selEdges = sel.filter((e) => e.kind === 'edge').map((e) => buildTopologyRef(part, e));
    const selPlane = sel.find((e) => e.kind === 'face' || e.kind === 'origin' || e.kind === 'work_plane');
    const firstBodyId = part?.bodies[0]?.body_id ?? 'B0';

    let defaults: Record<string, unknown> = {};
    if (featureType === 'extrude') {
      defaults = {
        sketch_id: lastSketch?.id ?? '',
        operation: 'join',
        extent_type: 'distance',
        distance: 20,
        distance_2: 10,
        direction: 1,
        taper_angle_deg: 0,
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'revolve') {
      defaults = {
        sketch_id: lastSketch?.id ?? '',
        axis_ref: { kind: 'origin', entity_id: 'AXIS_Z' },
        angle_deg: 360,
        operation: 'join',
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'sweep') {
      const sks = part?.sketches ?? [];
      defaults = {
        profile_sketch_id: sketchesWithProfiles[0]?.id ?? '',
        path_sketch_id: sks.find((s) => s.id !== sketchesWithProfiles[0]?.id)?.id ?? '',
        operation: 'join',
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'loft') {
      defaults = {
        sketch_ids: sketchesWithProfiles.slice(-2).map((s) => s.id),
        ruled: false,
        operation: 'join',
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'rib') {
      defaults = {
        sketch_id: part?.sketches?.[part.sketches.length - 1]?.id ?? '',
        thickness: 4,
        depth: 20,
        direction: 1,
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'fillet') {
      defaults = {
        edge_refs: selEdges,
        radius: 3,
        tangent_chain: false,
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'chamfer') {
      defaults = {
        edge_refs: selEdges,
        mode: 'equal',
        distance: 2,
        distance_2: 3,
        angle_deg: 45,
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'shell') {
      defaults = {
        face_refs: selFaces,
        thickness: 2.5,
        direction: 'inward',
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'draft') {
      defaults = {
        pull_ref: { kind: 'origin', entity_id: 'PLANE_XY' },
        face_refs: selFaces,
        angle_deg: 3,
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'hole') {
      const pointSketch = (part?.sketches ?? []).find((s) => s.entities.some((e) => e.type === 'point'));
      const mode = selEdges.length > 0 ? 'concentric_edge' : selFaces.length > 0 ? 'face_point' : 'sketch_points';
      defaults = {
        hole_type: 'simple',
        placement_mode: mode,
        sketch_id: pointSketch?.id ?? '',
        face_ref: selFaces[0] ?? null,
        edge_refs: selEdges,
        iso_preset: 'M6',
        fit: 'clearance',
        diameter: 6.6,
        cbore_diameter: 11.0,
        cbore_depth: 6.4,
        csk_diameter: 13.4,
        csk_angle_deg: 90,
        depth_mode: 'through_all',
        depth: 18,
        drill_point: 'flat',
        target_body_id: firstBodyId,
      };
    } else if (featureType === 'pattern_linear') {
      defaults = {
        target_kind: 'body',
        target_id: firstBodyId,
        dir1_ref: { kind: 'origin', entity_id: 'AXIS_X' },
        count_1: 2,
        spacing_1: 120,
        dir2_ref: { kind: 'origin', entity_id: 'AXIS_Y' },
        count_2: 1,
        spacing_2: 80,
        join_result: false,
      };
    } else if (featureType === 'pattern_circular') {
      defaults = {
        target_kind: 'body',
        target_id: firstBodyId,
        axis_ref: { kind: 'origin', entity_id: 'AXIS_Z' },
        count: 3,
        angle_deg: 360,
        equal_spacing: true,
        join_result: false,
      };
    } else if (featureType === 'mirror_3d') {
      defaults = {
        target_kind: 'body',
        target_id: firstBodyId,
        plane_ref: selPlane ? buildTopologyRef(part, selPlane) : { kind: 'origin', entity_id: 'PLANE_YZ' },
        join_result: true,
      };
    } else if (featureType === 'combine') {
      const bodyIds = (part?.bodies ?? []).map((b) => b.body_id);
      defaults = {
        operation: 'join',
        base_body_id: bodyIds[0] ?? 'B0',
        tool_body_ids: bodyIds.slice(1, 2),
        keep_tools: false,
      };
    } else if (featureType === 'work_plane') {
      defaults = {
        mode: 'offset',
        base_ref: selPlane ? buildTopologyRef(part, selPlane) : { kind: 'origin', entity_id: 'PLANE_XY' },
        offset: 25,
        axis_ref: { kind: 'origin', entity_id: 'AXIS_X' },
        angle_deg: 45,
        second_face_ref: selFaces[1] ?? null,
        point_refs: [],
      };
    } else if (featureType === 'work_axis') {
      defaults = {
        mode: 'cylinder_face',
        face_ref: selFaces[0] ?? null,
        plane1_ref: { kind: 'origin', entity_id: 'PLANE_XY' },
        plane2_ref: { kind: 'origin', entity_id: 'PLANE_XZ' },
        point1_ref: null,
        point2_ref: null,
      };
    } else if (featureType === 'work_point') {
      defaults = {
        mode: sel.length > 0 ? 'center' : 'coordinates',
        ref: sel[0] ? buildTopologyRef(part, sel[0]) : null,
        coords: [0, 0, 40],
      };
    }

    const mergedParams = editing ? { ...defaults, ...editing.params } : { ...defaults, ...initialParams };
    const titleLabel = featureType.replace('_3d', '').replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase());

    set({
      activeFeatureDialog: {
        mode: editing ? 'edit' : 'create',
        featureId: editing?.id,
        featureType,
        name: editing?.name ?? '',
        params: mergedParams,
      },
      featurePreview: null,
      miniToolbarPos: null,
      activeTool: titleLabel,
      toolHint: `${titleLabel}: Adjust parameters or click 3D faces/edges to add references · Drag 3D arrow handle`,
    });

    void get().requestFeaturePreview();
  },

  updateFeatureDialogParams: (partial) => {
    set((s) => {
      if (!s.activeFeatureDialog) return s;
      return {
        activeFeatureDialog: {
          ...s.activeFeatureDialog,
          params: { ...s.activeFeatureDialog.params, ...partial },
        },
      };
    });
    if (previewDebounceTimer) clearTimeout(previewDebounceTimer);
    previewDebounceTimer = setTimeout(() => {
      void get().requestFeaturePreview();
    }, 95);
  },

  setFeatureDialogName: (name) =>
    set((s) =>
      s.activeFeatureDialog
        ? { activeFeatureDialog: { ...s.activeFeatureDialog, name } }
        : s
    ),

  closeFeatureDialog: () => {
    if (previewDebounceTimer) clearTimeout(previewDebounceTimer);
    set({
      activeFeatureDialog: null,
      featurePreview: null,
      previewLoading: false,
      activeTool: 'Select',
      toolHint: 'Click faces or edges to inspect · Right-click features in Model Browser to edit or rollback',
    });
  },

  requestFeaturePreview: async () => {
    const dlg = get().activeFeatureDialog;
    if (!dlg) return;
    const seq = ++previewRequestSeq;
    set({ previewLoading: true });
    try {
      const res = await cadApi.previewFeature(dlg.featureType, dlg.params, dlg.featureId);
      if (seq !== previewRequestSeq) return;
      set({ featurePreview: res, previewLoading: false });
    } catch {
      if (seq !== previewRequestSeq) return;
      set({ previewLoading: false });
    }
  },

  commitFeatureDialog: async () => {
    const dlg = get().activeFeatureDialog;
    if (!dlg) return;
    set({ rebuilding: true });
    try {
      const updated =
        dlg.mode === 'edit' && dlg.featureId
          ? await cadApi.updateFeature(dlg.featureId, {
              name: dlg.name || undefined,
              params: dlg.params,
            })
          : await cadApi.createFeature(dlg.featureType, dlg.params, dlg.name || undefined);
      set({
        part: updated,
        rebuilding: false,
        activeFeatureDialog: null,
        featurePreview: null,
        selectedEntities: [],
        miniToolbarPos: null,
        activeTool: 'Select',
        toolHint: 'Feature regenerated in OpenCASCADE',
      });
      const lastErr = updated.features.find((f) => f.status === 'error');
      if (lastErr) {
        get().showToast(`Warning on ${lastErr.name}: ${lastErr.error_message}`);
      } else {
        get().showToast(dlg.mode === 'edit' ? 'Feature updated & regenerated.' : 'Feature created in OpenCASCADE.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Feature operation failed';
      set({ rebuilding: false });
      get().showToast(`Error: ${msg}`);
    }
  },

  deleteFeatureById: async (featureId) => {
    set({ rebuilding: true });
    try {
      const updated = await cadApi.deleteFeature(featureId);
      set({ part: updated, rebuilding: false, selectedEntities: [], miniToolbarPos: null });
      get().showToast('Feature deleted and Part regenerated.');
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  },

  toggleSuppressFeatureById: async (featureId) => {
    set({ rebuilding: true });
    try {
      const updated = await cadApi.toggleSuppressFeature(featureId);
      set({ part: updated, rebuilding: false });
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Suppress failed');
    }
  },

  renameFeatureById: async (featureId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const updated = await cadApi.updateFeature(featureId, { name: trimmed });
      set({ part: updated });
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Rename failed');
    }
  },

  rollbackTo: async (rollbackIndex) => {
    set({ rebuilding: true });
    try {
      const updated = await cadApi.rollbackPart(rollbackIndex);
      set({ part: updated, rebuilding: false, selectedEntities: [], miniToolbarPos: null });
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Rollback failed');
    }
  },

  undoPart: async () => {
    if (!get().part?.can_undo) {
      get().showToast('Nothing to undo.');
      return;
    }
    set({ rebuilding: true });
    try {
      const updated = await cadApi.undoPart();
      set({ part: updated, rebuilding: false, selectedEntities: [], miniToolbarPos: null });
      get().showToast('Undo applied.');
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Undo failed');
    }
  },

  redoPart: async () => {
    if (!get().part?.can_redo) {
      get().showToast('Nothing to redo.');
      return;
    }
    set({ rebuilding: true });
    try {
      const updated = await cadApi.redoPart();
      set({ part: updated, rebuilding: false, selectedEntities: [], miniToolbarPos: null });
      get().showToast('Redo applied.');
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Redo failed');
    }
  },

  expandTangentLoopInDialog: async () => {
    const dlg = get().activeFeatureDialog;
    const part = get().part;
    if (!dlg || !part) return;
    const refs = (dlg.params.edge_refs as TopologyRef[] | undefined) ?? [];
    if (refs.length === 0) {
      get().showToast('Select at least one seed edge first.');
      return;
    }
    const seed = refs[refs.length - 1];
    try {
      const res = await cadApi.selectTangentLoop(seed.body_id ?? 'B0', seed.entity_id);
      const existing = new Set(refs.map((r) => r.entity_id));
      const added: TopologyRef[] = [...refs];
      for (const eid of res.edge_ids) {
        if (!existing.has(eid)) {
          added.push(buildTopologyRef(part, { kind: 'edge', bodyId: seed.body_id ?? 'B0', id: eid }));
          existing.add(eid);
        }
      }
      get().updateFeatureDialogParams({ edge_refs: added });
      get().showToast(`Tangent Loop selected ${added.length} edge${added.length === 1 ? '' : 's'}.`);
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Tangent loop failed');
    }
  },

  appendSelectedEntityToFeatureDialog: (entity) => {
    const dlg = get().activeFeatureDialog;
    const part = get().part;
    if (!dlg || !part) return;
    const ref = buildTopologyRef(part, entity);
    const ft = dlg.featureType;

    if ((ft === 'fillet' || ft === 'chamfer') && entity.kind === 'edge') {
      const curr = (dlg.params.edge_refs as TopologyRef[] | undefined) ?? [];
      const exists = curr.some((r) => r.entity_id === ref.entity_id);
      const next = exists ? curr.filter((r) => r.entity_id !== ref.entity_id) : [...curr, ref];
      get().updateFeatureDialogParams({ edge_refs: next, target_body_id: entity.bodyId });
    } else if ((ft === 'shell' || ft === 'draft') && entity.kind === 'face') {
      const curr = (dlg.params.face_refs as TopologyRef[] | undefined) ?? [];
      const exists = curr.some((r) => r.entity_id === ref.entity_id);
      const next = exists ? curr.filter((r) => r.entity_id !== ref.entity_id) : [...curr, ref];
      get().updateFeatureDialogParams({ face_refs: next, target_body_id: entity.bodyId });
    } else if (ft === 'hole') {
      if (entity.kind === 'edge') {
        const curr = (dlg.params.edge_refs as TopologyRef[] | undefined) ?? [];
        const exists = curr.some((r) => r.entity_id === ref.entity_id);
        const next = exists ? curr.filter((r) => r.entity_id !== ref.entity_id) : [...curr, ref];
        get().updateFeatureDialogParams({ placement_mode: 'concentric_edge', edge_refs: next, target_body_id: entity.bodyId });
      } else if (entity.kind === 'face') {
        get().updateFeatureDialogParams({ placement_mode: 'face_point', face_ref: ref, target_body_id: entity.bodyId });
      }
    } else if (ft === 'work_plane') {
      const mode = String(dlg.params.mode ?? 'offset');
      if (mode === 'midplane' && (entity.kind === 'face' || entity.kind === 'origin' || entity.kind === 'work_plane')) {
        if (!dlg.params.base_ref) get().updateFeatureDialogParams({ base_ref: ref });
        else get().updateFeatureDialogParams({ second_face_ref: ref });
      } else if (mode === 'three_points' && (entity.kind === 'vertex' || entity.kind === 'work_point' || entity.kind === 'edge')) {
        const pts = [...((dlg.params.point_refs as TopologyRef[] | undefined) ?? []), ref].slice(-3);
        get().updateFeatureDialogParams({ point_refs: pts });
      } else if (entity.kind === 'face' || entity.kind === 'origin' || entity.kind === 'work_plane') {
        get().updateFeatureDialogParams({ base_ref: ref });
      } else if (entity.kind === 'edge' || entity.kind === 'work_axis') {
        get().updateFeatureDialogParams({ axis_ref: ref });
      }
    } else if (ft === 'work_axis') {
      if (entity.kind === 'face') get().updateFeatureDialogParams({ mode: 'cylinder_face', face_ref: ref });
      else if (entity.kind === 'vertex' || entity.kind === 'work_point') {
        if (!dlg.params.point1_ref) get().updateFeatureDialogParams({ mode: 'two_points', point1_ref: ref });
        else get().updateFeatureDialogParams({ mode: 'two_points', point2_ref: ref });
      }
    } else if (ft === 'work_point') {
      get().updateFeatureDialogParams({ mode: 'center', ref });
    } else if (ft === 'mirror_3d' && (entity.kind === 'face' || entity.kind === 'origin' || entity.kind === 'work_plane')) {
      get().updateFeatureDialogParams({ plane_ref: ref });
    } else if ((ft === 'revolve' || ft === 'pattern_circular') && (entity.kind === 'edge' || entity.kind === 'face' || entity.kind === 'work_axis' || entity.kind === 'origin')) {
      get().updateFeatureDialogParams({ axis_ref: ref });
    } else if (ft === 'extrude' && dlg.params.extent_type === 'to_face' && (entity.kind === 'face' || entity.kind === 'work_plane')) {
      get().updateFeatureDialogParams({ to_face_ref: ref });
    }
  },

  // -------------------------------------------------------------------------
  // Stage 4: Materials, Appearances & Physical Properties Actions
  // -------------------------------------------------------------------------

  openMaterialsModal: (tab = 'materials') =>
    set({ materialsModalOpen: true, materialsModalTab: tab, miniToolbarPos: null }),
  setMaterialsModalOpen: (materialsModalOpen) => set({ materialsModalOpen }),
  setPhysicalPropsModalOpen: (physicalPropsModalOpen) => set({ physicalPropsModalOpen }),
  toggleShowCenterOfMass: () => set((s) => ({ showCenterOfMass: !s.showCenterOfMass })),
  toggleShowPrincipalAxes: () => set((s) => ({ showPrincipalAxes: !s.showPrincipalAxes })),

  assignMaterial: async (materialId, bodyId = null) => {
    set({ rebuilding: true });
    try {
      const updated = await cadApi.assignMaterial(materialId, bodyId);
      set({ part: updated, rebuilding: false });
      const mat = get().materials.find((m) => m.id === materialId);
      get().showToast(
        `Assigned ${mat?.name ?? materialId} (${mat?.density_g_cm3 ?? ''} g/cm³) to ${bodyId ?? 'Part'}.`
      );
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Material assignment failed');
    }
  },

  assignAppearance: async (bodyId, faceIds, appearance) => {
    set({ rebuilding: true });
    try {
      const updated = await cadApi.assignAppearance(bodyId, faceIds, appearance);
      set({ part: updated, rebuilding: false });
      get().showToast(
        appearance
          ? faceIds.length > 0
            ? `Applied appearance override to ${faceIds.length} face${faceIds.length === 1 ? '' : 's'}.`
            : `Applied appearance override to body ${bodyId}.`
          : 'Cleared appearance override.'
      );
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(err instanceof Error ? err.message : 'Appearance update failed');
    }
  },

  saveCustomMaterial: async (payload) => {
    try {
      const saved = await cadApi.upsertCustomMaterial(payload);
      const [matLib, freshPart] = await Promise.all([
        cadApi.getMaterialLibrary(),
        cadApi.getDemoPart(),
      ]);
      set({
        materials: matLib.materials,
        appearancePresets: matLib.appearance_presets,
        part: freshPart,
      });
      get().showToast(`Saved custom material "${saved.name}" (${saved.density_g_cm3} g/cm³).`);
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Failed to save custom material');
    }
  },

  deleteCustomMaterial: async (materialId) => {
    try {
      await cadApi.deleteCustomMaterial(materialId);
      const matLib = await cadApi.getMaterialLibrary();
      set({ materials: matLib.materials, appearancePresets: matLib.appearance_presets });
      get().showToast('Deleted custom material.');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Failed to delete custom material');
    }
  },

  // -------------------------------------------------------------------------
  // Stage 5: Assembly Studio Actions
  // -------------------------------------------------------------------------

  loadAssembly: async () => {
    set({ assemblyLoading: true });
    try {
      const asm = await cadApi.getActiveAssembly();
      set({ assembly: asm, assemblyLoading: false });
    } catch (err) {
      set({ assemblyLoading: false });
      get().showToast(err instanceof Error ? err.message : 'Failed to load assembly');
    }
  },

  resetAssembly: async () => {
    set({ assemblyLoading: true });
    try {
      const asm = await cadApi.resetAssembly();
      set({
        assembly: asm,
        assemblyLoading: false,
        isolatedInstanceId: null,
        selectedInstanceId: null,
        drivingRelationId: null,
        activeRelationDialog: null,
      });
      get().showToast('Reset demo mechanical assembly.');
    } catch (err) {
      set({ assemblyLoading: false });
      get().showToast(err instanceof Error ? err.message : 'Reset failed');
    }
  },

  setAssemblyToolMode: (assemblyToolMode) => {
    const hints: Record<AssemblyToolMode, string> = {
      select: 'Assembly Select · Click components to inspect · Press G for Free Move · R for Free Rotate',
      drag_motion: 'Drag-to-Test Motion · Left-drag any non-grounded part (e.g. Crank Arm) to solve kinematics live along its DOFs',
      free_move: 'Free Move (G) · Drag X/Y/Z gizmo arrows on the selected component to position it',
      free_rotate: 'Free Rotate (R) · Drag on the selected component to rotate it freely before mating',
      picking_mate: 'Pick Mate Connector: Click circular edges, cylindrical faces, or planar faces on two components',
    };
    set({
      assemblyToolMode,
      activeTool: assemblyToolMode.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      toolHint: hints[assemblyToolMode],
    });
  },

  setSelectedInstanceId: (selectedInstanceId) => set({ selectedInstanceId }),

  toggleIsolateInstance: (id) =>
    set((s) => ({
      isolatedInstanceId: s.isolatedInstanceId === id ? null : id,
    })),

  setPlaceComponentModalOpen: (placeComponentModalOpen) => set({ placeComponentModalOpen }),
  setBomModalOpen: (bomModalOpen) => set({ bomModalOpen }),
  setInterferencePanelOpen: (interferencePanelOpen) => set({ interferencePanelOpen }),
  setExplodePanelOpen: (explodePanelOpen) => set({ explodePanelOpen }),
  setDrivingRelationId: (drivingRelationId) => set({ drivingRelationId }),

  openRelationDialog: (category, relationType) => {
    const rels = get().assembly?.relations ?? [];
    const firstTwo = [rels[0]?.id ?? '', rels[1]?.id ?? ''] as [string, string];
    set({
      activeRelationDialog: {
        category,
        relationType,
        connectorA: null,
        connectorB: null,
        activeSlot: 'A',
        flip: false,
        offset: 0,
        angleDeg: 0,
        limitMin: '',
        limitMax: '',
        ratio: 2.0,
        coupledIds: firstTwo,
      },
      assemblyToolMode: 'picking_mate',
      activeTool: category === 'joint' ? 'Smart Joint' : 'Constrain',
      toolHint: 'Click a circular edge, cylindrical face, or planar face on Component A, then Component B',
    });
  },

  updateRelationDialog: (partial) =>
    set((s) =>
      s.activeRelationDialog
        ? { activeRelationDialog: { ...s.activeRelationDialog, ...partial } }
        : s
    ),

  assignMateConnectorPick: (conn) =>
    set((s) => {
      const dlg = s.activeRelationDialog;
      if (!dlg) return s;
      if (dlg.activeSlot === 'A') {
        return {
          activeRelationDialog: { ...dlg, connectorA: conn, activeSlot: 'B' },
        };
      }
      return {
        activeRelationDialog: { ...dlg, connectorB: conn },
      };
    }),

  closeRelationDialog: () =>
    set({
      activeRelationDialog: null,
      assemblyToolMode: 'select',
      activeTool: 'Select',
    }),

  commitRelationDialog: async () => {
    const dlg = get().activeRelationDialog;
    if (!dlg) return;
    if (dlg.relationType !== 'gear_ratio' && (!dlg.connectorA || !dlg.connectorB)) {
      get().showToast('Pick Mate Connector A and Mate Connector B on two components first.');
      return;
    }
    try {
      const dummyConn: MateConnectorRef = {
        instance_id: get().assembly?.components[0]?.instance_id ?? 'inst_bracket',
        ref_kind: 'origin',
        ref_id: 'ORIGIN',
        origin: [0, 0, 0],
        x_axis: [1, 0, 0],
        y_axis: [0, 1, 0],
        z_axis: [0, 0, 1],
      };
      const asm = await cadApi.createRelation({
        category: dlg.category,
        relation_type: dlg.relationType,
        connector_a: dlg.connectorA ?? dummyConn,
        connector_b: dlg.connectorB ?? dummyConn,
        flip: dlg.flip,
        offset: dlg.offset,
        angle_deg: dlg.angleDeg,
        limit_min: dlg.limitMin.trim() !== '' ? Number(dlg.limitMin) : null,
        limit_max: dlg.limitMax.trim() !== '' ? Number(dlg.limitMax) : null,
        ratio: dlg.ratio,
        coupled_relation_ids: dlg.relationType === 'gear_ratio' ? dlg.coupledIds : [],
      });
      set({
        assembly: asm,
        activeRelationDialog: null,
        assemblyToolMode: 'select',
      });
      if (asm.solver_status === 'conflicting') {
        get().showToast(`Conflict detected: ${asm.solver_message}`);
      } else {
        get().showToast(`Created ${dlg.relationType} (${asm.solver_message}).`);
      }
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Failed to create mate');
    }
  },

  placeAssemblyComponent: async (partId) => {
    try {
      const asm = await cadApi.placeComponent({ part_id: partId });
      set({ assembly: asm, placeComponentModalOpen: false });
      get().showToast('Placed component into Assembly.');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Place component failed');
    }
  },

  importStepToAssembly: async (filename, content, materialId = 'al_6061_t6') => {
    set({ assemblyLoading: true });
    try {
      const asm = await cadApi.importStepComponent(filename, content, materialId);
      set({ assembly: asm, assemblyLoading: false, placeComponentModalOpen: false });
      get().showToast(`Imported STEP component "${filename}" via OpenCASCADE.`);
    } catch (err) {
      set({ assemblyLoading: false });
      get().showToast(err instanceof Error ? err.message : 'STEP import failed');
    }
  },

  updateAssemblyComponent: async (instanceId, payload) => {
    try {
      const asm = await cadApi.updateComponent(instanceId, payload);
      set({ assembly: asm });
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Update component failed');
    }
  },

  duplicateAssemblyComponent: async (instanceId) => {
    try {
      const asm = await cadApi.duplicateComponent(instanceId);
      set({ assembly: asm });
      get().showToast('Duplicated component instance (shared geometry).');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Duplicate failed');
    }
  },

  deleteAssemblyComponent: async (instanceId) => {
    try {
      const asm = await cadApi.deleteComponent(instanceId);
      set((s) => ({
        assembly: asm,
        selectedInstanceId: s.selectedInstanceId === instanceId ? null : s.selectedInstanceId,
        isolatedInstanceId: s.isolatedInstanceId === instanceId ? null : s.isolatedInstanceId,
      }));
      get().showToast('Removed component from Assembly.');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  },

  patternAssemblyComponent: async (sourceId, mode, count, spacingOrAngle) => {
    try {
      const asm = await cadApi.patternComponent({
        source_instance_id: sourceId,
        mode,
        count,
        spacing: mode === 'linear' ? spacingOrAngle : 0,
        axis: mode === 'linear' ? [1, 0, 0] : [0, 0, 1],
        angle_deg: mode === 'circular' ? spacingOrAngle : 360,
        center: [0, 0, 0],
      });
      set({ assembly: asm });
      get().showToast(`Created ${mode} component pattern (${count}×).`);
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Component pattern failed');
    }
  },

  updateAssemblyRelation: async (relationId, payload) => {
    try {
      const asm = await cadApi.updateRelation(relationId, payload);
      set({ assembly: asm });
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Update relation failed');
    }
  },

  deleteAssemblyRelation: async (relationId) => {
    try {
      const asm = await cadApi.deleteRelation(relationId);
      set((s) => ({
        assembly: asm,
        drivingRelationId: s.drivingRelationId === relationId ? null : s.drivingRelationId,
      }));
      get().showToast('Deleted mate / joint.');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : 'Delete relation failed');
    }
  },

  dragAssemblyComponent: async (instanceId, pos, quat) => {
    try {
      const res = await cadApi.dragAssemblyComponentPoses(instanceId, pos, quat);
      const poseMap = new Map(res.poses.map((p) => [p.instance_id, p]));
      set((s) => ({
        assembly: s.assembly
          ? {
              ...s.assembly,
              solver_status: res.solver_status,
              solver_message: res.solver_message,
              components: s.assembly.components.map((c) => {
                const np = poseMap.get(c.instance_id);
                return np ? { ...c, position: np.position, quaternion: np.quaternion } : c;
              }),
            }
          : null,
      }));
    } catch {
      // Ignore transient drag frame errors
    }
  },

  driveAssemblyRelation: async (relationId, value) => {
    try {
      const res = await cadApi.driveAssemblyRelationPoses(relationId, value);
      const poseMap = new Map(res.poses.map((p) => [p.instance_id, p]));
      set((s) => ({
        assembly: s.assembly
          ? {
              ...s.assembly,
              solver_status: res.solver_status,
              solver_message: res.solver_message,
              components: s.assembly.components.map((c) => {
                const np = poseMap.get(c.instance_id);
                return np ? { ...c, position: np.position, quaternion: np.quaternion } : c;
              }),
            }
          : null,
      }));
    } catch {
      // Graceful fallback if connected to an older backend without /drive-poses
      try {
        const asm = await cadApi.driveAssemblyRelation(relationId, value);
        set((s) => ({
          assembly: s.assembly
            ? {
                ...s.assembly,
                components: asm.components,
                solver_status: asm.solver_status,
                solver_message: asm.solver_message,
              }
            : asm,
        }));
      } catch {
        // ignore transient frame error
      }
    }
  },

  runAssemblyInterferenceCheck: async () => {
    set({ assemblyLoading: true, interferencePanelOpen: true });
    try {
      const asm = await cadApi.checkAssemblyInterferences();
      set({ assembly: asm, assemblyLoading: false });
      get().showToast(
        asm.interferences.length === 0
          ? 'OpenCASCADE Interference Check: 0 collisions detected!'
          : `Interference Check: ${asm.interferences.length} colliding pair${asm.interferences.length === 1 ? '' : 's'} highlighted in crimson.`
      );
    } catch (err) {
      set({ assemblyLoading: false });
      get().showToast(err instanceof Error ? err.message : 'Interference check failed');
    }
  },

  setAssemblyExplode: async (factor) => {
    // Immediate optimistic UI update so slider is silky 60fps!
    set((s) => (s.assembly ? { assembly: { ...s.assembly, explode_factor: factor } } : s));
    try {
      await cadApi.setAssemblyExplode(factor);
    } catch {
      // Keep optimistic value
    }
  },
  setHoveredEntity: (hoveredEntity) => set({ hoveredEntity }),
  setHoveredFeatureFaceIds: (hoveredFeatureFaceIds) => set({ hoveredFeatureFaceIds }),
  setCursorCoords: (cursorCoords) => set({ cursorCoords }),

  issueCameraPreset: (direction, up) =>
    set({
      cameraCommand: {
        id: ++cameraCommandCounter,
        type: 'preset',
        direction,
        up,
      },
    }),

  issueCameraFit: () =>
    set({
      cameraCommand: {
        id: ++cameraCommandCounter,
        type: 'fit',
      },
    }),

  issueCameraHome: () =>
    set({
      cameraCommand: {
        id: ++cameraCommandCounter,
        type: 'home',
      },
    }),

  loadInitialData: async () => {
    set({ backendStatus: 'connecting', loadingPart: true, partError: null });
    try {
      const [health, part, matLib] = await Promise.all([
        cadApi.getHealth(),
        cadApi.getDemoPart(),
        cadApi.getMaterialLibrary(),
      ]);
      const vis: Record<string, boolean> = {};
      for (const b of part.bodies) vis[b.body_id] = true;
      const skVis: Record<string, boolean> = {};
      for (const sk of part.sketches ?? []) skVis[sk.id] = sk.visible !== false;
      set({
        backendStatus: 'connected',
        backendInfo: health,
        part,
        materials: matLib.materials,
        appearancePresets: matLib.appearance_presets,
        bodyVisibility: vis,
        sketchVisibility: skVis,
        loadingPart: false,
        partError: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach OpenCASCADE backend';
      set({
        backendStatus: 'error',
        loadingPart: false,
        partError: message,
      });
    }
  },

  rebuildPart: async (params) => {
    set({ rebuilding: true, partError: null });
    try {
      const part = await cadApi.rebuildDemoPart(params);
      set({
        part,
        rebuilding: false,
        selectedEntities: [],
        hoveredEntity: null,
      });
      get().showToast('OpenCASCADE B-Rep solid rebuilt cleanly.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Parametric rebuild failed';
      set({ rebuilding: false, partError: message });
      get().showToast(`Rebuild error: ${message}`);
    }
  },

  resetPart: async () => {
    set({ rebuilding: true, partError: null });
    try {
      const part = await cadApi.resetDemoPart();
      set({
        part,
        rebuilding: false,
        selectedEntities: [],
        hoveredEntity: null,
      });
      get().showToast('Restored default bracket parameters.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Reset failed';
      set({ rebuilding: false, partError: message });
    }
  },

  saveUserParameters: async (params) => {
    try {
      await cadApi.updateUserParameters(params);
      const freshPart = await cadApi.getDemoPart();
      set({ part: freshPart });
      if (get().sketchMode === 'editing') {
        await get().solveActiveSketchNow();
      }
      get().showToast('Global parameters updated and sketches re-solved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update parameters';
      get().showToast(`Parameter error: ${msg}`);
    }
  },

  // -------------------------------------------------------------------------
  // Stage 2: 2D Sketch Workflow & Constraint Solver Actions
  // -------------------------------------------------------------------------

  startSketchPlanePick: () => {
    set({
      workspaceMode: 'part',
      sketchMode: 'picking_plane',
      showOriginPlanes: true,
      activeTool: 'Start 2D Sketch',
      toolHint: 'Select an Origin Plane (XY, XZ, YZ) or any planar B-Rep face on the 3D part',
      selectedEntities: [],
    });
  },

  cancelSketchPlanePick: () => {
    set({
      sketchMode: 'none',
      activeTool: 'Select',
      toolHint: 'Click faces or edges to inspect analytical B-Rep properties',
    });
  },

  enterSketchOnPlane: (plane, existing) => {
    const state = get();
    const existingCount = state.part?.sketches?.length ?? 0;
    const sketchDoc: SketchDocument = existing
      ? structuredClone(existing)
      : {
          id: nextSketchId('SK_'),
          name: `Sketch${existingCount + 1}`,
          plane,
          entities: [],
          constraints: [],
          visible: true,
          dof: 0,
          status: 'under_constrained',
          entity_status: {},
          conflicting_constraint_ids: [],
          profiles: [],
        };

    set({
      workspaceMode: 'part',
      sketchMode: 'editing',
      activeSketch: sketchDoc,
      activeSketchBeforeEdit: existing ? structuredClone(existing) : null,
      sketchTool: existing ? 'select' : 'line',
      sketchPeek3D: false,
      sketchSelectedEntityIds: [],
      sketchSelectedPointRefs: [],
      sketchHoveredEntityId: null,
      sketchEditingConstraintId: null,
      previousProjectionBeforeSketch: state.projectionMode,
      projectionMode: 'orthographic',
      selectedEntities: [],
      hoveredEntity: null,
      activeTool: existing ? 'Select' : 'Line',
      toolHint: existing ? SKETCH_TOOL_HINTS.select : SKETCH_TOOL_HINTS.line,
      sketchSolveMessage: sketchDoc.dof === 0 && sketchDoc.entities.length > 0 ? 'Fully Constrained' : '',
    });

    // Smoothly animate camera Normal To the sketch plane
    get().issueCameraPreset(plane.normal, plane.v_axis);
  },

  editExistingSketch: (sketchId) => {
    const sk = get().part?.sketches?.find((s) => s.id === sketchId);
    if (!sk) return;
    get().enterSketchOnPlane(sk.plane, sk);
  },

  finishSketch: async () => {
    const sk = get().activeSketch;
    if (!sk) return;
    try {
      const saved = await cadApi.saveSketch(sk);
      const freshPart = await cadApi.getDemoPart();
      set((s) => ({
        part: freshPart,
        sketchVisibility: { ...s.sketchVisibility, [saved.id]: true },
        sketchMode: 'none',
        activeSketch: null,
        activeSketchBeforeEdit: null,
        sketchSelectedEntityIds: [],
        sketchSelectedPointRefs: [],
        sketchHoveredEntityId: null,
        sketchEditingConstraintId: null,
        sketchPeek3D: false,
        projectionMode: s.previousProjectionBeforeSketch,
        activeTool: 'Select',
        toolHint: 'Sketch saved · Double-click any sketch in Model Browser to edit',
      }));
      get().showToast(
        `${saved.name} saved (${saved.entities.length} entities, ${saved.profiles.length} closed profile${saved.profiles.length === 1 ? '' : 's'}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save sketch';
      get().showToast(`Save failed: ${msg}`);
    }
  },

  cancelSketch: () => {
    set((s) => ({
      sketchMode: 'none',
      activeSketch: null,
      activeSketchBeforeEdit: null,
      sketchSelectedEntityIds: [],
      sketchSelectedPointRefs: [],
      sketchHoveredEntityId: null,
      sketchEditingConstraintId: null,
      sketchPeek3D: false,
      projectionMode: s.previousProjectionBeforeSketch,
      activeTool: 'Select',
      toolHint: 'Sketch editing cancelled',
    }));
  },

  deleteSavedSketch: async (sketchId) => {
    try {
      await cadApi.deleteSketch(sketchId);
      const freshPart = await cadApi.getDemoPart();
      set({ part: freshPart });
      get().showToast('Sketch deleted from Part feature tree.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      get().showToast(`Delete failed: ${msg}`);
    }
  },

  setSketchTool: (sketchTool) =>
    set({
      sketchTool,
      activeTool: sketchTool.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      toolHint: SKETCH_TOOL_HINTS[sketchTool],
      sketchEditingConstraintId: null,
    }),

  updateSketchToolOptions: (partial) =>
    set((s) => ({ sketchToolOptions: { ...s.sketchToolOptions, ...partial } })),

  toggleSketchGridSnap: () => set((s) => ({ sketchGridSnap: !s.sketchGridSnap })),
  toggleSketchShowGrid: () => set((s) => ({ sketchShowGrid: !s.sketchShowGrid })),

  toggleSketchPeek3D: () => {
    const next = !get().sketchPeek3D;
    set({ sketchPeek3D: next });
    if (!next) {
      get().lookAtSketchPlane();
    } else {
      get().showToast('3D Peek enabled — drag Right/Middle mouse to orbit around your sketch.');
    }
  },

  lookAtSketchPlane: () => {
    const sk = get().activeSketch;
    if (!sk) return;
    set({ sketchPeek3D: false });
    get().issueCameraPreset(sk.plane.normal, sk.plane.v_axis);
  },

  setSketchSelection: (entityIds, pointRefs = []) =>
    set({ sketchSelectedEntityIds: entityIds, sketchSelectedPointRefs: pointRefs }),

  toggleSketchEntitySelection: (entityId, additive) =>
    set((s) => {
      if (!additive) return { sketchSelectedEntityIds: [entityId], sketchSelectedPointRefs: [] };
      const exists = s.sketchSelectedEntityIds.includes(entityId);
      return {
        sketchSelectedEntityIds: exists
          ? s.sketchSelectedEntityIds.filter((id) => id !== entityId)
          : [...s.sketchSelectedEntityIds, entityId],
      };
    }),

  setSketchHoveredEntityId: (sketchHoveredEntityId) => set({ sketchHoveredEntityId }),
  setSketchEditingConstraintId: (sketchEditingConstraintId) => set({ sketchEditingConstraintId }),

  mutateActiveSketch: async (updater) => {
    const sk = get().activeSketch;
    if (!sk) return;
    const { entities, constraints } = updater(sk);
    const optimistic: SketchDocument = { ...sk, entities, constraints };
    set({ activeSketch: optimistic });
    await get().solveActiveSketchNow();
  },

  solveActiveSketchNow: async () => {
    const sk = get().activeSketch;
    if (!sk) return;
    const seq = ++solveRequestSeq;
    set({ sketchSolving: true });
    try {
      const paramMap = getCombinedParamMap(get().part);
      const solved = await cadApi.solveSketch(sk.entities, sk.constraints, paramMap);
      if (seq !== solveRequestSeq) return; // Discard stale out-of-order response
      const latest = get().activeSketch;
      if (!latest || latest.id !== sk.id) return;
      set({
        activeSketch: {
          ...latest,
          entities: solved.entities,
          constraints: solved.constraints,
          dof: solved.dof,
          status: solved.status,
          entity_status: solved.entity_status,
          conflicting_constraint_ids: solved.conflicting_constraint_ids,
          profiles: solved.profiles,
        },
        sketchSolving: false,
        sketchSolveMessage: solved.message,
      });
    } catch (err) {
      if (seq !== solveRequestSeq) return;
      set({
        sketchSolving: false,
        sketchSolveMessage: err instanceof Error ? err.message : 'Solver error',
      });
    }
  },

  toggleConstructionOnSelection: async () => {
    const sel = get().sketchSelectedEntityIds;
    if (sel.length === 0) {
      get().showToast('Select sketch entity(ies) first, then press X to toggle Construction.');
      return;
    }
    await get().mutateActiveSketch((doc) => ({
      entities: doc.entities.map((e) =>
        sel.includes(e.id) && !e.projected ? { ...e, construction: !e.construction } : e
      ),
      constraints: doc.constraints,
    }));
  },

  deleteSelectedSketchEntities: async () => {
    const sel = new Set(get().sketchSelectedEntityIds);
    if (sel.size === 0) return;
    await get().mutateActiveSketch((doc) => ({
      entities: doc.entities.filter((e) => !sel.has(e.id)),
      constraints: doc.constraints.filter(
        (c) =>
          !c.entity_ids.some((id) => sel.has(id)) &&
          !c.point_refs.some((p) => sel.has(p.entity_id))
      ),
    }));
    set({ sketchSelectedEntityIds: [], sketchSelectedPointRefs: [] });
  },

  applyConstraintToSelection: async (type) => {
    const sk = get().activeSketch;
    if (!sk) return;
    const selIds = get().sketchSelectedEntityIds;
    const selPts = get().sketchSelectedPointRefs;
    const selEnts = selIds
      .map((id) => sk.entities.find((e) => e.id === id))
      .filter((e): e is SketchEntity => Boolean(e));

    let newConstraint: SketchConstraint | null = null;

    if (type === 'horizontal' || type === 'vertical') {
      if (selPts.length >= 2) {
        newConstraint = {
          id: nextSketchId('C'),
          type,
          entity_ids: [],
          point_refs: selPts.slice(0, 2),
          driving: true,
        };
      } else if (selEnts.length >= 1 && selEnts[0].type === 'line') {
        newConstraint = {
          id: nextSketchId('C'),
          type,
          entity_ids: [selEnts[0].id],
          point_refs: [],
          driving: true,
        };
      } else {
        get().showToast(`Select a line (or 2 points) to apply ${type}.`);
        return;
      }
    } else if (type === 'parallel' || type === 'perpendicular') {
      const lines = selEnts.filter((e) => e.type === 'line');
      if (lines.length < 2) {
        get().showToast(`Select 2 lines (Shift+Click) to apply ${type}.`);
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type,
        entity_ids: [lines[0].id, lines[1].id],
        point_refs: [],
        driving: true,
      };
    } else if (type === 'equal') {
      if (selEnts.length < 2) {
        get().showToast('Select 2 lines or 2 circles/arcs (Shift+Click) to apply Equal.');
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type: 'equal',
        entity_ids: [selEnts[0].id, selEnts[1].id],
        point_refs: [],
        driving: true,
      };
    } else if (type === 'concentric') {
      const circs = selEnts.filter((e) => e.type === 'circle' || e.type === 'arc');
      if (circs.length < 2) {
        get().showToast('Select 2 circles or arcs to apply Concentric.');
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type: 'concentric',
        entity_ids: [circs[0].id, circs[1].id],
        point_refs: [],
        driving: true,
      };
    } else if (type === 'tangent') {
      if (selEnts.length < 2) {
        get().showToast('Select a line + circle/arc (or 2 circles/arcs) to apply Tangent.');
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type: 'tangent',
        entity_ids: [selEnts[0].id, selEnts[1].id],
        point_refs: [],
        driving: true,
      };
    } else if (type === 'fix') {
      if (selPts.length >= 1) {
        newConstraint = {
          id: nextSketchId('C'),
          type: 'fix',
          entity_ids: [],
          point_refs: [selPts[0]],
          driving: true,
        };
      } else if (selEnts.length >= 1) {
        newConstraint = {
          id: nextSketchId('C'),
          type: 'fix',
          entity_ids: [selEnts[0].id],
          point_refs: [],
          driving: true,
        };
      } else {
        get().showToast('Select an entity or point to Fix in place.');
        return;
      }
    } else if (type === 'coincident') {
      if (selPts.length >= 2) {
        newConstraint = {
          id: nextSketchId('C'),
          type: 'coincident',
          entity_ids: [],
          point_refs: selPts.slice(0, 2),
          driving: true,
        };
      } else if (selEnts.length >= 2) {
        const ptEnt = selEnts.find((e) => e.type === 'point');
        const other = selEnts.find((e) => e.id !== ptEnt?.id);
        if (ptEnt && other) {
          newConstraint = {
            id: nextSketchId('C'),
            type: 'coincident',
            entity_ids: [other.id],
            point_refs: [{ entity_id: ptEnt.id, point_type: 'point' }],
            driving: true,
          };
        } else {
          newConstraint = {
            id: nextSketchId('C'),
            type: 'coincident',
            entity_ids: [],
            point_refs: [
              { entity_id: selEnts[0].id, point_type: selEnts[0].type === 'circle' ? 'center' : 'end' },
              { entity_id: selEnts[1].id, point_type: selEnts[1].type === 'circle' ? 'center' : 'start' },
            ],
            driving: true,
          };
        }
      } else {
        get().showToast('Select 2 endpoints/points or a point + curve for Coincident.');
        return;
      }
    } else if (type === 'midpoint') {
      const line = selEnts.find((e) => e.type === 'line');
      const pt = selPts[0] ?? (selEnts.find((e) => e.type === 'point') ? { entity_id: selEnts.find((e) => e.type === 'point')!.id, point_type: 'point' as const } : undefined);
      if (!line || !pt) {
        get().showToast('Select a point (or endpoint) and a line for Midpoint.');
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type: 'midpoint',
        entity_ids: [line.id],
        point_refs: [pt],
        driving: true,
      };
    } else if (type === 'symmetric') {
      const axis = selEnts.find((e) => e.type === 'line' && e.construction) ?? selEnts.find((e) => e.type === 'line');
      const pts = selPts.length >= 2
        ? selPts.slice(0, 2)
        : selEnts
            .filter((e) => e.id !== axis?.id && (e.type === 'point' || e.type === 'circle'))
            .slice(0, 2)
            .map((e) => ({ entity_id: e.id, point_type: (e.type === 'circle' ? 'center' : 'point') as PointRef['point_type'] }));
      if (!axis || pts.length < 2) {
        get().showToast('Select 2 points/circles and 1 mirror line (Shift+Click) for Symmetric.');
        return;
      }
      newConstraint = {
        id: nextSketchId('C'),
        type: 'symmetric',
        entity_ids: [axis.id],
        point_refs: pts,
        driving: true,
      };
    }

    if (!newConstraint) return;

    const added = newConstraint;
    await get().mutateActiveSketch((doc) => ({
      entities: doc.entities,
      constraints: [...doc.constraints, added],
    }));
  },

  updateDimensionConstraint: async (cid, expressionOrValue) => {
    const trimmed = expressionOrValue.trim();
    if (!trimmed) return;
    const asNumber = Number(trimmed);
    const isPlainNumber = !Number.isNaN(asNumber) && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(trimmed);

    await get().mutateActiveSketch((doc) => ({
      entities: doc.entities,
      constraints: doc.constraints.map((c) =>
        c.id === cid
          ? {
              ...c,
              value: isPlainNumber ? asNumber : c.value,
              expression: isPlainNumber ? null : trimmed,
            }
          : c
      ),
    }));
    set({ sketchEditingConstraintId: null });
  },

  deleteConstraintById: async (cid) => {
    await get().mutateActiveSketch((doc) => ({
      entities: doc.entities,
      constraints: doc.constraints.filter((c) => c.id !== cid),
    }));
    set({ sketchEditingConstraintId: null });
  },

  project3DTargetToSketch: async (kind, targetId) => {
    const sk = get().activeSketch;
    if (!sk) return;
    try {
      const res = await cadApi.projectGeometry(
        sk.plane,
        kind,
        targetId,
        sk.entities.map((e) => e.id)
      );
      if (res.entities.length === 0) {
        get().showToast(`No projectable geometry found on ${targetId}.`);
        return;
      }
      await get().mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...res.entities],
        constraints: doc.constraints,
      }));
      get().showToast(`Projected ${res.source_label} onto ${sk.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Project Geometry failed';
      get().showToast(`Project error: ${msg}`);
    }
  },

  applyLinearPatternToSelection: async () => {
    const sk = get().activeSketch;
    const sel = get().sketchSelectedEntityIds;
    const opts = get().sketchToolOptions;
    if (!sk || sel.length === 0) {
      get().showToast('Select sketch entities to pattern first.');
      return;
    }
    const baseEnts = sk.entities.filter((e) => sel.includes(e.id));
    const clones: SketchEntity[] = [];
    for (let ix = 0; ix < Math.max(1, opts.patternCountX); ix++) {
      for (let iy = 0; iy < Math.max(1, opts.patternCountY); iy++) {
        if (ix === 0 && iy === 0) continue;
        const dx = ix * opts.patternSpacingX;
        const dy = iy * opts.patternSpacingY;
        for (const ent of baseEnts) {
          clones.push(cloneEntityTranslated(ent, dx, dy));
        }
      }
    }
    if (clones.length === 0) return;
    await get().mutateActiveSketch((doc) => ({
      entities: [...doc.entities, ...clones],
      constraints: doc.constraints,
    }));
    get().showToast(`Created ${clones.length} linear pattern entities.`);
  },

  applyCircularPatternToSelection: async () => {
    const sk = get().activeSketch;
    const sel = get().sketchSelectedEntityIds;
    const opts = get().sketchToolOptions;
    if (!sk || sel.length === 0) {
      get().showToast('Select sketch entities to pattern around sketch origin (0,0).');
      return;
    }
    const baseEnts = sk.entities.filter((e) => sel.includes(e.id));
    const count = Math.max(2, opts.circularCount);
    const totalRad = (opts.circularAngleDeg * Math.PI) / 180;
    const stepRad = Math.abs(opts.circularAngleDeg - 360) < 1e-3 ? totalRad / count : totalRad / (count - 1);
    const clones: SketchEntity[] = [];
    for (let i = 1; i < count; i++) {
      const ang = stepRad * i;
      for (const ent of baseEnts) {
        clones.push(cloneEntityRotated(ent, 0, 0, ang));
      }
    }
    await get().mutateActiveSketch((doc) => ({
      entities: [...doc.entities, ...clones],
      constraints: doc.constraints,
    }));
    get().showToast(`Created ${clones.length} circular pattern entities.`);
  },

  // --- Stage 6: 2D Technical Drawings Studio Actions ---
  loadDrawing: async () => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.getActiveDrawing();
      const curId = get().activeSheetId;
      const validId = doc.sheets.some((s) => s.id === curId) ? curId : doc.active_sheet_id;
      set({ drawing: doc, activeSheetId: validId, drawingLoading: false });
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Drawing load error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  resetDrawing: async () => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.resetDrawing();
      set({
        drawing: doc,
        activeSheetId: doc.active_sheet_id,
        selectedDrawingViewId: null,
        selectedDimensionId: null,
        selectedNoteId: null,
        drawingTool: 'select',
        drawingLoading: false,
      });
      get().showToast('Reset 2D Drawing Studio to default Part & Assembly sheets.');
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Reset error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateAllDrawingViews: async () => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.updateDrawingViews();
      set({ drawing: doc, drawingLoading: false });
      get().showToast('Updated all HLR drawing views from live 3D Part & Assembly.');
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Update views error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  setActiveSheetId: (activeSheetId) =>
    set({
      activeSheetId,
      selectedDrawingViewId: null,
      selectedDimensionId: null,
      selectedNoteId: null,
    }),

  setDrawingTool: (drawingTool) => {
    const hints: Record<DrawingTool, string> = {
      select: 'Select: Drag views to move (aligned children stay locked) · Double-click Title Block to edit',
      projected_view: 'Projected View: Click any view and drag right / left / up / down / diagonal to place an aligned projection',
      section_view: 'Section View: Click two points across a view to define cutting plane A-A, then click where to place the hatched section',
      detail_view: 'Detail View: Click center & drag radius on a view, then click where to place the magnified Detail crop',
      dimension: 'Smart Dimension (D): Click a circle/arc for Ø/R, click a line for length, or click 2 snap points for linear/angle dimension',
      centermark: 'Centermark: Click any projected circle or arc center to place ISO crosshairs',
      centerline: 'Centerline: Click two points or parallel edge midpoints to place a bisector centerline',
      note: 'Leader Note: Click anchor point, then click elbow point to place a multi-line callout',
      surface_finish: 'Surface Finish: Click edge anchor, then click elbow to place Ra roughness symbol',
      weld: 'Weld Symbol: Click joint anchor, then click elbow to place ISO/AWS weld callout',
      balloon: 'Balloon Tool: Click any component edge in an assembly view, then click where to place its BOM Item # balloon',
    };
    set({ drawingTool, activeTool: drawingTool.replace('_', ' '), toolHint: hints[drawingTool] });
  },

  setSelectedDrawingViewId: (selectedDrawingViewId) =>
    set({ selectedDrawingViewId, selectedDimensionId: null, selectedNoteId: null }),
  setSelectedDimensionId: (selectedDimensionId) =>
    set({ selectedDimensionId, selectedDrawingViewId: null, selectedNoteId: null }),
  setSelectedNoteId: (selectedNoteId) =>
    set({ selectedNoteId, selectedDrawingViewId: null, selectedDimensionId: null }),
  setBaseViewModalOpen: (baseViewModalOpen) => set({ baseViewModalOpen }),
  setSheetSetupModalOpen: (sheetSetupModalOpen) => set({ sheetSetupModalOpen }),
  setTitleBlockModalOpen: (titleBlockModalOpen) => set({ titleBlockModalOpen }),

  addDrawingSheet: async (payload = {}) => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.createDrawingSheet(payload);
      set({ drawing: doc, activeSheetId: doc.active_sheet_id, drawingLoading: false });
      get().showToast(`Created ${doc.sheets[doc.sheets.length - 1]?.name ?? 'new sheet'}.`);
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Sheet error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateActiveDrawingSheet: async (payload) => {
    const sid = get().activeSheetId;
    try {
      const doc = await cadApi.updateDrawingSheet(sid, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Sheet update failed: ${err instanceof Error ? err.message : 'error'}`);
    }
  },

  deleteDrawingSheet: async (sheetId) => {
    try {
      const doc = await cadApi.deleteDrawingSheet(sheetId);
      set({ drawing: doc, activeSheetId: doc.active_sheet_id });
      get().showToast('Deleted drawing sheet.');
    } catch (err) {
      get().showToast(`Delete sheet error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addBaseDrawingView: async (payload) => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.addBaseView(get().activeSheetId, payload);
      set({ drawing: doc, baseViewModalOpen: false, drawingLoading: false, drawingTool: 'select' });
      get().showToast(`Placed ${payload.orientation.toUpperCase()} Base View via OpenCASCADE HLR.`);
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Base view error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addProjectedDrawingView: async (parentViewId, direction, distanceMm) => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.addProjectedView(get().activeSheetId, {
        parent_view_id: parentViewId,
        direction,
        distance_mm: distanceMm,
      });
      set({ drawing: doc, drawingLoading: false, drawingTool: 'select' });
      get().showToast(`Placed aligned ${direction.toUpperCase()} Projected View.`);
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Projected view error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addSectionDrawingView: async (payload) => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.addSectionView(get().activeSheetId, payload);
      set({ drawing: doc, drawingLoading: false, drawingTool: 'select' });
      get().showToast(`Created OpenCASCADE Section ${payload.label}-${payload.label} with hatching.`);
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Section view error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addDetailDrawingView: async (payload) => {
    set({ drawingLoading: true });
    try {
      const doc = await cadApi.addDetailView(get().activeSheetId, payload);
      set({ drawing: doc, drawingLoading: false, drawingTool: 'select' });
      get().showToast(`Created Detail ${payload.label} (${payload.scale}:1).`);
    } catch (err) {
      set({ drawingLoading: false });
      get().showToast(`Detail view error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateDrawingView: async (viewId, payload) => {
    try {
      const doc = await cadApi.updateDrawingView(get().activeSheetId, viewId, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`View update failed: ${err instanceof Error ? err.message : 'error'}`);
    }
  },

  deleteDrawingView: async (viewId) => {
    try {
      const doc = await cadApi.deleteDrawingView(get().activeSheetId, viewId);
      set({ drawing: doc, selectedDrawingViewId: null });
      get().showToast('Deleted drawing view.');
    } catch (err) {
      get().showToast(`Delete view error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addDrawingDimension: async (payload) => {
    try {
      const doc = await cadApi.addDrawingDimension(get().activeSheetId, payload);
      const activeSh = doc.sheets.find((s) => s.id === get().activeSheetId);
      const newest = activeSh?.dimensions[activeSh.dimensions.length - 1];
      set({ drawing: doc, selectedDimensionId: newest?.id ?? null });
    } catch (err) {
      get().showToast(`Dimension error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateDrawingDimension: async (dimId, payload) => {
    try {
      const doc = await cadApi.updateDrawingDimension(get().activeSheetId, dimId, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Dimension update error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  deleteDrawingDimension: async (dimId) => {
    try {
      const doc = await cadApi.deleteDrawingDimension(get().activeSheetId, dimId);
      set({ drawing: doc, selectedDimensionId: null });
    } catch (err) {
      get().showToast(`Delete dimension error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addDrawingCenter: async (payload) => {
    try {
      const doc = await cadApi.addDrawingCenter(get().activeSheetId, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Center annotation error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  deleteDrawingCenter: async (centerId) => {
    try {
      const doc = await cadApi.deleteDrawingCenter(get().activeSheetId, centerId);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Delete center error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addDrawingNote: async (payload) => {
    try {
      const doc = await cadApi.addDrawingNote(get().activeSheetId, payload);
      const activeSh = doc.sheets.find((s) => s.id === get().activeSheetId);
      const newest = activeSh?.notes[activeSh.notes.length - 1];
      set({ drawing: doc, selectedNoteId: newest?.id ?? null, drawingTool: 'select' });
    } catch (err) {
      get().showToast(`Note error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateDrawingNote: async (noteId, payload) => {
    try {
      const doc = await cadApi.updateDrawingNote(get().activeSheetId, noteId, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Note update error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  deleteDrawingNote: async (noteId) => {
    try {
      const doc = await cadApi.deleteDrawingNote(get().activeSheetId, noteId);
      set({ drawing: doc, selectedNoteId: null });
    } catch (err) {
      get().showToast(`Delete note error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  addDrawingBalloon: async (payload) => {
    try {
      const doc = await cadApi.addDrawingBalloon(get().activeSheetId, payload);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Balloon error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  deleteDrawingBalloon: async (balloonId) => {
    try {
      const doc = await cadApi.deleteDrawingBalloon(get().activeSheetId, balloonId);
      set({ drawing: doc });
    } catch (err) {
      get().showToast(`Delete balloon error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  // --- Stage 7: Import / Export / .datum Project Persistence ---
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
  setProjectModalOpen: (projectModalOpen) => {
    set({ projectModalOpen });
    if (projectModalOpen) {
      void get().refreshProjectSummary();
    }
  },

  refreshProjectSummary: async () => {
    try {
      const summary = await cadApi.getProjectStatus();
      set({ projectSummary: summary });
    } catch {
      // silent
    }
  },

  importCadToWorkspace: async (payload) => {
    set({ rebuilding: true });
    try {
      const res = await cadApi.importCadFile(payload);
      if (res.target === 'assembly' && res.assembly) {
        set({
          assembly: res.assembly,
          workspaceMode: 'assembly',
          importModalOpen: false,
          rebuilding: false,
        });
        get().showToast(`Imported ${payload.filename} into Assembly Studio.`);
      } else if (res.part) {
        set({
          part: res.part,
          workspaceMode: 'part',
          importModalOpen: false,
          rebuilding: false,
        });
        get().issueCameraFit();
        get().showToast(`Imported ${payload.filename} as OpenCASCADE B-Rep BaseFeature.`);
      }
      void get().refreshProjectSummary();
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`Import error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  importReferenceMeshFile: async (filename, contentBase64, scale = 1.0) => {
    try {
      const mesh = await cadApi.importMeshReference({
        filename,
        content_base64: contentBase64,
        scale,
      });
      set((s) => ({
        referenceMeshes: [...s.referenceMeshes, mesh],
        importModalOpen: false,
      }));
      get().showToast(
        `Loaded visual reference mesh "${mesh.name}" (${mesh.triangle_count.toLocaleString()} triangles).`
      );
    } catch (err) {
      get().showToast(`Reference mesh error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  updateReferenceMesh: (id, partial) =>
    set((s) => ({
      referenceMeshes: s.referenceMeshes.map((m) => (m.id === id ? { ...m, ...partial } : m)),
    })),

  deleteReferenceMesh: (id) =>
    set((s) => ({
      referenceMeshes: s.referenceMeshes.filter((m) => m.id !== id),
    })),

  openDatumProjectFile: async (filename, contentBase64) => {
    set({ rebuilding: true });
    try {
      await cadApi.openDatumProject(filename, contentBase64);
      const [part, matLib] = await Promise.all([
        cadApi.getDemoPart(),
        cadApi.getMaterialLibrary(),
      ]);
      set({
        part,
        materials: matLib.materials,
        appearancePresets: matLib.appearance_presets,
        assembly: null,
        drawing: null,
        projectModalOpen: false,
        rebuilding: false,
        selectedEntities: [],
      });
      if (get().workspaceMode === 'assembly') void get().loadAssembly();
      if (get().workspaceMode === 'drawing') void get().loadDrawing();
      void get().refreshProjectSummary();
      get().issueCameraFit();
      get().showToast(`Opened Datum CAD project "${filename}".`);
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`Open .datum error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  triggerAutoSave: async (silent = false) => {
    try {
      const res = await cadApi.autosaveProject();
      set({ lastAutoSaveAt: res.saved_at });
      if (!silent) {
        get().showToast(`Saved local recovery backup (${(res.size_bytes / 1024).toFixed(1)} KB).`);
      }
      void get().refreshProjectSummary();
    } catch {
      if (!silent) get().showToast('Auto-save failed.');
    }
  },

  recoverAutoSave: async () => {
    set({ rebuilding: true });
    try {
      await cadApi.recoverProject();
      const [part, matLib] = await Promise.all([
        cadApi.getDemoPart(),
        cadApi.getMaterialLibrary(),
      ]);
      set({
        part,
        materials: matLib.materials,
        assembly: null,
        drawing: null,
        projectModalOpen: false,
        rebuilding: false,
      });
      if (get().workspaceMode === 'assembly') void get().loadAssembly();
      if (get().workspaceMode === 'drawing') void get().loadDrawing();
      void get().refreshProjectSummary();
      get().issueCameraFit();
      get().showToast('Recovered workspace from local .datum auto-save backup.');
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`Recovery failed: ${err instanceof Error ? err.message : 'no backup'}`);
    }
  },

  createNewBlankProject: async (name) => {
    set({ rebuilding: true });
    try {
      await cadApi.newBlankProject(name);
      const part = await cadApi.getDemoPart();
      set({
        part,
        assembly: null,
        drawing: null,
        referenceMeshes: [],
        workspaceMode: 'part',
        projectModalOpen: false,
        rebuilding: false,
        selectedEntities: [],
      });
      void get().refreshProjectSummary();
      get().showToast(`Created blank project "${name}". Click 2D Sketch or Import STEP to begin.`);
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`New project error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  resetDemoProject: async () => {
    set({ rebuilding: true });
    try {
      await cadApi.resetDemoProject();
      const part = await cadApi.getDemoPart();
      set({
        part,
        assembly: null,
        drawing: null,
        referenceMeshes: [],
        projectModalOpen: false,
        rebuilding: false,
        selectedEntities: [],
      });
      if (get().workspaceMode === 'assembly') void get().loadAssembly();
      if (get().workspaceMode === 'drawing') void get().loadDrawing();
      void get().refreshProjectSummary();
      get().issueCameraFit();
      get().showToast('Reset project to default Machined Bracket, Pivot Assembly & Drawings.');
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`Reset error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  // --- Stage 8: Standard Parts, Command Palette, Measure & Showcase Demo ---
  setStandardPartsModalOpen: (standardPartsModalOpen) => set({ standardPartsModalOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  updateSectionAnalysis: (partial) =>
    set((s) => ({ sectionAnalysis: { ...s.sectionAnalysis, ...partial } })),

  clearMeasureResult: () => set({ measureResult: null }),

  runBrepMeasure: async () => {
    const sel = get().selectedEntities;
    if (sel.length === 0) {
      set({ measureResult: null });
      return;
    }
    try {
      const a = sel[sel.length - 1] as unknown as Record<string, unknown>;
      const b = sel.length >= 2 ? (sel[sel.length - 2] as unknown as Record<string, unknown>) : null;
      const res = await cadApi.measureBrep(b ?? a, b ? a : null);
      set({ measureResult: res });
    } catch {
      // ignore invalid pairs
    }
  },

  insertStandardPart: async (payload) => {
    set({ rebuilding: true });
    try {
      const res = await cadApi.insertStandardPart(payload);
      if (res.target === 'assembly' && res.assembly) {
        set({
          assembly: res.assembly,
          workspaceMode: 'assembly',
          standardPartsModalOpen: false,
          rebuilding: false,
        });
        get().showToast(`Inserted ${res.name} into Assembly Studio.`);
      } else if (res.part) {
        set({
          part: res.part,
          workspaceMode: 'part',
          standardPartsModalOpen: false,
          rebuilding: false,
        });
        get().issueCameraFit();
        get().showToast(`Generated OpenCASCADE B-Rep: ${res.name}.`);
      }
      void get().refreshProjectSummary();
    } catch (err) {
      set({ rebuilding: false });
      get().showToast(`Standard Part error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },

  loadSliderCrankDemo: async () => {
    set({ rebuilding: true, assemblyLoading: true });
    try {
      const res = await cadApi.loadSliderCrankDemo();
      set({
        part: res.part,
        assembly: res.assembly,
        drawing: res.drawing ?? null,
        activeSheetId: res.drawing?.active_sheet_id ?? 'sheet_sc_1',
        workspaceMode: 'assembly',
        drivingRelationId: res.drive_relation_id,
        projectModalOpen: false,
        commandPaletteOpen: false,
        rebuilding: false,
        assemblyLoading: false,
        selectedEntities: [],
      });
      get().issueCameraFit();
      void get().refreshProjectSummary();
      get().showToast('Loaded Slider-Crank Mechanism Showcase! Press Play in Drive Bar to animate piston.');
    } catch (err) {
      set({ rebuilding: false, assemblyLoading: false });
      get().showToast(`Showcase Demo error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  },
}));
