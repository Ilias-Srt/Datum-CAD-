import type {
  AssemblyResponse,
  MateConnectorRef,
  RelationType,
} from '../types/assembly';
import type {
  BomTablePlacement,
  DimType,
  DrawingDocumentResponse,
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
import type { BackendHealth, PartResponse, UnitSystem } from '../types/cad';
import type { FeaturePreviewResponse, FeatureType } from '../types/features';
import type {
  InertiaUnit,
  MaterialLibraryResponse,
  MaterialSpec,
  PbrAppearance,
} from '../types/materials';
import type {
  GlobalParameter,
  SketchConstraint,
  SketchDocument,
  SketchEntity,
  SketchPlane,
  SketchSolveResult,
} from '../types/sketch';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `HTTP ${response.status} on ${path}`);
  }
  return (await response.json()) as T;
}

export const cadApi = {
  getHealth: () => requestJson<BackendHealth>('/api/health'),
  getDemoPart: () => requestJson<PartResponse>('/api/parts/demo'),
  rebuildDemoPart: (params: Record<string, number>) =>
    requestJson<PartResponse>('/api/parts/demo/rebuild', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
  resetDemoPart: () =>
    requestJson<PartResponse>('/api/parts/demo/reset', {
      method: 'POST',
    }),
  solveSketch: (
    entities: SketchEntity[],
    constraints: SketchConstraint[],
    parameters: Record<string, number>
  ) =>
    requestJson<SketchSolveResult>('/api/sketches/solve', {
      method: 'POST',
      body: JSON.stringify({ entities, constraints, parameters }),
    }),
  saveSketch: (doc: SketchDocument) =>
    requestJson<SketchDocument>('/api/sketches', {
      method: 'POST',
      body: JSON.stringify(doc),
    }),
  deleteSketch: (sketchId: string) =>
    requestJson<{ deleted: string }>(`/api/sketches/${encodeURIComponent(sketchId)}`, {
      method: 'DELETE',
    }),
  projectGeometry: (
    plane: SketchPlane,
    target_kind: 'edge' | 'face',
    target_id: string,
    existing_entity_ids: string[]
  ) =>
    requestJson<{ entities: SketchEntity[]; source_label: string }>('/api/sketches/project', {
      method: 'POST',
      body: JSON.stringify({ plane, target_kind, target_id, existing_entity_ids }),
    }),
  updateUserParameters: (parameters: GlobalParameter[]) =>
    requestJson<GlobalParameter[]>('/api/sketches/parameters', {
      method: 'PUT',
      body: JSON.stringify({ parameters }),
    }),
  createFeature: (feature_type: FeatureType, params: Record<string, unknown>, name?: string) =>
    requestJson<PartResponse>('/api/parts/features', {
      method: 'POST',
      body: JSON.stringify({ feature_type, params, name }),
    }),
  updateFeature: (
    featureId: string,
    payload: { name?: string; params?: Record<string, unknown>; suppressed?: boolean }
  ) =>
    requestJson<PartResponse>(`/api/parts/features/${encodeURIComponent(featureId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteFeature: (featureId: string) =>
    requestJson<PartResponse>(`/api/parts/features/${encodeURIComponent(featureId)}`, {
      method: 'DELETE',
    }),
  toggleSuppressFeature: (featureId: string) =>
    requestJson<PartResponse>(`/api/parts/features/${encodeURIComponent(featureId)}/suppress`, {
      method: 'POST',
    }),
  rollbackPart: (rollback_index: number) =>
    requestJson<PartResponse>('/api/parts/rollback', {
      method: 'POST',
      body: JSON.stringify({ rollback_index }),
    }),
  undoPart: () =>
    requestJson<PartResponse>('/api/parts/undo', {
      method: 'POST',
    }),
  redoPart: () =>
    requestJson<PartResponse>('/api/parts/redo', {
      method: 'POST',
    }),
  previewFeature: (
    feature_type: FeatureType,
    params: Record<string, unknown>,
    feature_id?: string
  ) =>
    requestJson<FeaturePreviewResponse>('/api/parts/preview-feature', {
      method: 'POST',
      body: JSON.stringify({ feature_type, params, feature_id }),
    }),
  selectTangentLoop: (body_id: string, edge_id: string) =>
    requestJson<{ edge_ids: string[] }>('/api/parts/tangent-loop', {
      method: 'POST',
      body: JSON.stringify({ body_id, edge_id }),
    }),
  getMaterialLibrary: () => requestJson<MaterialLibraryResponse>('/api/materials'),
  upsertCustomMaterial: (payload: {
    id?: string;
    name: string;
    density_g_cm3: number;
    appearance: PbrAppearance;
    youngs_modulus_gpa?: number | null;
    yield_strength_mpa?: number | null;
    notes?: string;
  }) =>
    requestJson<MaterialSpec>('/api/materials/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCustomMaterial: (materialId: string) =>
    requestJson<{ deleted: string }>(`/api/materials/custom/${encodeURIComponent(materialId)}`, {
      method: 'DELETE',
    }),
  assignMaterial: (material_id: string, body_id?: string | null) =>
    requestJson<PartResponse>('/api/materials/assign', {
      method: 'POST',
      body: JSON.stringify({ material_id, body_id: body_id ?? null }),
    }),
  assignAppearance: (body_id: string, face_ids: string[], appearance: PbrAppearance | null) =>
    requestJson<PartResponse>('/api/materials/appearance', {
      method: 'POST',
      body: JSON.stringify({ body_id, face_ids, appearance }),
    }),
  // Stage 5: Assembly Studio API
  getActiveAssembly: () => requestJson<AssemblyResponse>('/api/assemblies/active'),
  resetAssembly: () => requestJson<AssemblyResponse>('/api/assemblies/reset', { method: 'POST' }),
  placeComponent: (payload: {
    part_id: string;
    name?: string;
    parent_group?: string;
    position?: [number, number, number];
    grounded?: boolean;
  }) =>
    requestJson<AssemblyResponse>('/api/assemblies/components', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importStepComponent: (filename: string, content: string, material_id = 'al_6061_t6') =>
    requestJson<AssemblyResponse>('/api/assemblies/components/import-step', {
      method: 'POST',
      body: JSON.stringify({ filename, content, material_id }),
    }),
  updateComponent: (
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
  ) =>
    requestJson<AssemblyResponse>(`/api/assemblies/components/${encodeURIComponent(instanceId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  duplicateComponent: (instanceId: string) =>
    requestJson<AssemblyResponse>(
      `/api/assemblies/components/${encodeURIComponent(instanceId)}/duplicate`,
      { method: 'POST' }
    ),
  deleteComponent: (instanceId: string) =>
    requestJson<AssemblyResponse>(`/api/assemblies/components/${encodeURIComponent(instanceId)}`, {
      method: 'DELETE',
    }),
  patternComponent: (payload: {
    source_instance_id: string;
    mode: 'linear' | 'circular';
    count: number;
    spacing: number;
    axis: [number, number, number];
    angle_deg: number;
    center: [number, number, number];
  }) =>
    requestJson<AssemblyResponse>('/api/assemblies/components/pattern', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createRelation: (payload: {
    name?: string;
    category: 'joint' | 'constraint';
    relation_type: RelationType;
    connector_a: MateConnectorRef;
    connector_b: MateConnectorRef;
    flip: boolean;
    offset: number;
    angle_deg: number;
    limit_min?: number | null;
    limit_max?: number | null;
    ratio?: number;
    coupled_relation_ids?: string[];
  }) =>
    requestJson<AssemblyResponse>('/api/assemblies/relations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRelation: (
    relationId: string,
    payload: {
      flip?: boolean;
      offset?: number;
      angle_deg?: number;
      suppressed?: boolean;
      ratio?: number;
    }
  ) =>
    requestJson<AssemblyResponse>(`/api/assemblies/relations/${encodeURIComponent(relationId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteRelation: (relationId: string) =>
    requestJson<AssemblyResponse>(`/api/assemblies/relations/${encodeURIComponent(relationId)}`, {
      method: 'DELETE',
    }),
  dragAssemblyComponent: (
    instance_id: string,
    target_position: [number, number, number],
    target_quaternion?: [number, number, number, number]
  ) =>
    requestJson<AssemblyResponse>('/api/assemblies/drag', {
      method: 'POST',
      body: JSON.stringify({ instance_id, target_position, target_quaternion }),
    }),
  dragAssemblyComponentPoses: (
    instance_id: string,
    target_position: [number, number, number],
    target_quaternion?: [number, number, number, number]
  ) =>
    requestJson<{
      poses: Array<{
        instance_id: string;
        position: [number, number, number];
        quaternion: [number, number, number, number];
      }>;
      solver_status: 'ok' | 'conflicting' | 'over_constrained';
      solver_message: string;
    }>('/api/assemblies/drag-poses', {
      method: 'POST',
      body: JSON.stringify({ instance_id, target_position, target_quaternion }),
    }),
  driveAssemblyTrajectory: (relation_id: string, start: number, end: number, steps = 72) =>
    requestJson<{
      relation_id: string;
      frames: Array<{
        value: number;
        poses: Array<{
          instance_id: string;
          position: [number, number, number];
          quaternion: [number, number, number, number];
        }>;
      }>;
    }>('/api/assemblies/drive-trajectory', {
      method: 'POST',
      body: JSON.stringify({ relation_id, start, end, steps }),
    }),
  driveAssemblyRelationPoses: (relation_id: string, value: number) =>
    requestJson<{
      poses: Array<{
        instance_id: string;
        position: [number, number, number];
        quaternion: [number, number, number, number];
      }>;
      solver_status: 'ok' | 'conflicting' | 'over_constrained';
      solver_message: string;
    }>('/api/assemblies/drive-poses', {
      method: 'POST',
      body: JSON.stringify({ relation_id, value }),
    }),
  driveAssemblyRelation: (relation_id: string, value: number) =>
    requestJson<AssemblyResponse>('/api/assemblies/drive', {
      method: 'POST',
      body: JSON.stringify({ relation_id, value }),
    }),
  checkAssemblyInterferences: () =>
    requestJson<AssemblyResponse>('/api/assemblies/interference', { method: 'POST' }),
  setAssemblyExplode: (explode_factor: number) =>
    requestJson<AssemblyResponse>('/api/assemblies/explode', {
      method: 'POST',
      body: JSON.stringify({ explode_factor }),
    }),
  getBomCsvUrl: (mode: 'parts_only' | 'structured') =>
    `${API_BASE}/api/assemblies/bom.csv?mode=${mode}`,

  // Stage 6: 2D Technical Drawings Studio
  getActiveDrawing: () => requestJson<DrawingDocumentResponse>('/api/drawings/active'),
  resetDrawing: () => requestJson<DrawingDocumentResponse>('/api/drawings/reset', { method: 'POST' }),
  updateDrawingViews: () =>
    requestJson<DrawingDocumentResponse>('/api/drawings/update-views', { method: 'POST' }),
  createDrawingSheet: (payload: {
    name?: string;
    paper_size?: PaperSize;
    orientation?: PaperOrientation;
    projection_standard?: ProjectionStandard;
  }) =>
    requestJson<DrawingDocumentResponse>('/api/drawings/sheets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDrawingSheet: (
    sheetId: string,
    payload: {
      name?: string;
      paper_size?: PaperSize;
      orientation?: PaperOrientation;
      projection_standard?: ProjectionStandard;
      title_block?: TitleBlockData;
      bom_table?: BomTablePlacement;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(`/api/drawings/sheets/${encodeURIComponent(sheetId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDrawingSheet: (sheetId: string) =>
    requestJson<DrawingDocumentResponse>(`/api/drawings/sheets/${encodeURIComponent(sheetId)}`, {
      method: 'DELETE',
    }),
  addBaseView: (
    sheetId: string,
    payload: {
      source: ViewSource;
      orientation: ViewOrientation;
      scale: number;
      style: ViewStyle;
      show_tangent_edges?: boolean;
      x: number;
      y: number;
      label?: string;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/base`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  addProjectedView: (
    sheetId: string,
    payload: {
      parent_view_id: string;
      direction: 'right' | 'left' | 'top' | 'bottom' | 'iso';
      distance_mm?: number;
      style?: ViewStyle;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/projected`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  addSectionView: (
    sheetId: string,
    payload: {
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
      style?: ViewStyle;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/section`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  addDetailView: (
    sheetId: string,
    payload: {
      parent_view_id: string;
      label: string;
      cx: number;
      cy: number;
      radius: number;
      scale: number;
      x: number;
      y: number;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/detail`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateDrawingView: (
    sheetId: string,
    viewId: string,
    payload: {
      x?: number;
      y?: number;
      scale?: number;
      style?: ViewStyle;
      show_tangent_edges?: boolean;
      label?: string;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/${encodeURIComponent(viewId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteDrawingView: (sheetId: string, viewId: string) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/views/${encodeURIComponent(viewId)}`,
      { method: 'DELETE' }
    ),
  addDrawingDimension: (
    sheetId: string,
    payload: {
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
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/dimensions`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateDrawingDimension: (
    sheetId: string,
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
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/dimensions/${encodeURIComponent(dimId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteDrawingDimension: (sheetId: string, dimId: string) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/dimensions/${encodeURIComponent(dimId)}`,
      { method: 'DELETE' }
    ),
  addDrawingCenter: (
    sheetId: string,
    payload: {
      view_id: string;
      kind: 'centermark' | 'centerline';
      p1: [number, number];
      p2?: [number, number] | null;
      radius?: number;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/centers`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteDrawingCenter: (sheetId: string, centerId: string) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/centers/${encodeURIComponent(centerId)}`,
      { method: 'DELETE' }
    ),
  addDrawingNote: (
    sheetId: string,
    payload: {
      view_id?: string | null;
      kind: NoteKind;
      anchor_sheet: [number, number];
      elbow_sheet: [number, number];
      text: string;
      symbol_code?: string;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/notes`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateDrawingNote: (
    sheetId: string,
    noteId: string,
    payload: {
      anchor_sheet?: [number, number];
      elbow_sheet?: [number, number];
      text?: string;
      symbol_code?: string;
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/notes/${encodeURIComponent(noteId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteDrawingNote: (sheetId: string, noteId: string) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' }
    ),
  addDrawingBalloon: (
    sheetId: string,
    payload: {
      view_id: string;
      component_id: string;
      item_no?: string;
      part_name?: string;
      anchor_model: [number, number];
      bubble_sheet: [number, number];
    }
  ) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/balloons`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteDrawingBalloon: (sheetId: string, balloonId: string) =>
    requestJson<DrawingDocumentResponse>(
      `/api/drawings/sheets/${encodeURIComponent(sheetId)}/balloons/${encodeURIComponent(balloonId)}`,
      { method: 'DELETE' }
    ),

  // Stage 7: Industry-Standard Import/Export & Native .datum Project Persistence
  get3dExportUrl: (opts: {
    format: 'step' | 'iges' | 'stl' | '3mf' | 'obj' | 'glb';
    scope: 'part' | 'assembly';
    preset?: 'draft' | 'standard' | 'fine' | 'ultra_fine';
    binary?: boolean;
    linearDeflection?: number;
    angularDeflection?: number;
  }) => {
    const q = new URLSearchParams({
      format: opts.format,
      scope: opts.scope,
      preset: opts.preset ?? 'standard',
      binary: String(opts.binary ?? true),
    });
    if (opts.linearDeflection) q.set('linear_deflection', String(opts.linearDeflection));
    if (opts.angularDeflection) q.set('angular_deflection', String(opts.angularDeflection));
    return `${API_BASE}/api/io/export/3d?${q.toString()}`;
  },
  getDrawingExportUrl: (format: 'pdf' | 'dxf' | 'svg', sheetId?: string | null) => {
    const q = new URLSearchParams({ format });
    if (sheetId) q.set('sheet_id', sheetId);
    return `${API_BASE}/api/io/export/drawing?${q.toString()}`;
  },
  getSketchExportUrl: (sketchId: string, format: 'dxf' | 'svg') =>
    `${API_BASE}/api/io/export/sketch/${encodeURIComponent(sketchId)}?format=${format}`,
  getFaceExportUrl: (bodyId: string, faceId: string, format: 'dxf' | 'svg') =>
    `${API_BASE}/api/io/export/face/${encodeURIComponent(bodyId)}/${encodeURIComponent(faceId)}?format=${format}`,
  getProjectSaveUrl: (name?: string) =>
    `${API_BASE}/api/io/project/save${name ? `?name=${encodeURIComponent(name)}` : ''}`,

  importCadFile: (payload: {
    filename: string;
    content_base64: string;
    scale?: number;
    replace_part?: boolean;
    target?: 'part' | 'assembly';
    material_id?: string;
  }) =>
    requestJson<{ target: 'part' | 'assembly'; part?: PartResponse; assembly?: AssemblyResponse }>(
      '/api/io/import/cad',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  importDxfSketch: (payload: { filename: string; content_base64: string; scale?: number }) =>
    requestJson<{
      entity_count: number;
      entities: SketchEntity[];
      bbox: [number, number, number, number];
      width_mm: number;
      height_mm: number;
    }>('/api/io/import/dxf-sketch', { method: 'POST', body: JSON.stringify(payload) }),
  importMeshReference: (payload: { filename: string; content_base64: string; scale?: number }) =>
    requestJson<{
      id: string;
      name: string;
      positions: number[];
      normals: number[];
      triangle_count: number;
      bbox_min: [number, number, number];
      bbox_max: [number, number, number];
      scale: number;
      visible: boolean;
    }>('/api/io/import/mesh-reference', { method: 'POST', body: JSON.stringify(payload) }),

  getProjectStatus: () =>
    requestJson<{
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
    }>('/api/io/project/status'),
  openDatumProject: (filename: string, content_base64: string) =>
    requestJson<{ status: string; summary: Record<string, unknown> }>('/api/io/project/open', {
      method: 'POST',
      body: JSON.stringify({ filename, content_base64 }),
    }),
  autosaveProject: () =>
    requestJson<{ status: string; size_bytes: number; saved_at: string }>('/api/io/project/autosave', {
      method: 'POST',
    }),
  recoverProject: () =>
    requestJson<{ status: string; summary: Record<string, unknown> }>('/api/io/project/recover', {
      method: 'POST',
    }),
  newBlankProject: (name: string) =>
    requestJson<{ status: string; summary: Record<string, unknown> }>('/api/io/project/new', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  resetDemoProject: () =>
    requestJson<{ status: string; summary: Record<string, unknown> }>('/api/io/project/reset', {
      method: 'POST',
    }),

  // Stage 8: Standard Parts Content Center, BRepExtrema Measure & Slider-Crank Showcase Demo
  insertStandardPart: (payload: {
    category: 'fastener' | 'bearing' | 'gear' | 'extrusion';
    target: 'part' | 'assembly';
    replace_part?: boolean;
    fastener_kind?: 'hex_bolt' | 'shcs' | 'hex_nut' | 'flat_washer';
    fastener_size?: string;
    fastener_length?: number;
    bearing_series?: string;
    bearing_id?: number;
    bearing_od?: number;
    bearing_width?: number;
    gear_module?: number;
    gear_teeth?: number;
    gear_pressure_angle?: number;
    gear_face_width?: number;
    gear_bore?: number;
    extrusion_profile?: '2020' | '2040' | '3030' | '4040';
    extrusion_length?: number;
  }) =>
    requestJson<{ target: 'part' | 'assembly'; name: string; part?: PartResponse; assembly?: AssemblyResponse }>(
      '/api/standard-parts/insert',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  measureBrep: (entity_a: Record<string, unknown>, entity_b?: Record<string, unknown> | null) =>
    requestJson<{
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
    }>('/api/parts/measure', {
      method: 'POST',
      body: JSON.stringify({ entity_a, entity_b: entity_b ?? null }),
    }),

  loadSliderCrankDemo: () =>
    requestJson<{
      status: string;
      part: PartResponse;
      assembly: AssemblyResponse;
      drawing: DrawingDocumentResponse | null;
      drive_relation_id: string;
    }>('/api/io/project/load-slider-crank', { method: 'POST' }),
};

const MM_PER_INCH = 25.4;

export function formatLength(valueMm: number, units: UnitSystem, decimals?: number): string {
  if (units === 'in') {
    const d = decimals ?? 3;
    return `${(valueMm / MM_PER_INCH).toFixed(d)} in`;
  }
  const d = decimals ?? 2;
  return `${valueMm.toFixed(d)} mm`;
}

export function formatLengthValue(valueMm: number, units: UnitSystem, decimals?: number): string {
  if (units === 'in') {
    return (valueMm / MM_PER_INCH).toFixed(decimals ?? 3);
  }
  return valueMm.toFixed(decimals ?? 2);
}

export function formatArea(areaMm2: number, units: UnitSystem): string {
  if (units === 'in') {
    return `${(areaMm2 / (MM_PER_INCH * MM_PER_INCH)).toFixed(3)} in²`;
  }
  return `${areaMm2.toFixed(2)} mm²`;
}

export function formatVolume(volMm3: number, units: UnitSystem): string {
  if (units === 'in') {
    return `${(volMm3 / (MM_PER_INCH ** 3)).toFixed(3)} in³`;
  }
  if (volMm3 >= 1000) {
    return `${(volMm3 / 1000).toFixed(2)} cm³`;
  }
  return `${volMm3.toFixed(1)} mm³`;
}

export function formatMass(massG: number, units: UnitSystem): string {
  if (units === 'in') {
    const lbs = massG * 0.0022046226;
    return `${lbs.toFixed(3)} lb`;
  }
  if (massG >= 1000) {
    return `${(massG / 1000).toFixed(3)} kg`;
  }
  return `${massG.toFixed(1)} g`;
}

export function formatInertia(kgMm2: number, unit: InertiaUnit): string {
  const clean = Math.abs(kgMm2) < 1e-9 ? 0 : kgMm2;
  if (unit === 'g_cm2') {
    return (clean * 10).toFixed(2);
  }
  if (unit === 'kg_m2') {
    return (clean * 1e-6).toExponential(4);
  }
  return clean.toFixed(3);
}

export function inertiaUnitLabel(unit: InertiaUnit): string {
  if (unit === 'g_cm2') return 'g·cm²';
  if (unit === 'kg_m2') return 'kg·m²';
  return 'kg·mm²';
}

export function formatVec(vec: [number, number, number] | null | undefined, digits = 3): string {
  if (!vec) return '—';
  const clean = vec.map((v) => (Math.abs(v) < 1e-5 ? 0 : v).toFixed(digits));
  return `(${clean[0]}, ${clean[1]}, ${clean[2]})`;
}

export function formatCoords(
  vec: [number, number, number] | null | undefined,
  units: UnitSystem
): string {
  if (!vec) return '—';
  const scale = units === 'in' ? 1 / MM_PER_INCH : 1;
  const d = units === 'in' ? 3 : 2;
  const clean = vec.map((v) => {
    const scaled = v * scale;
    return (Math.abs(scaled) < 1e-5 ? 0 : scaled).toFixed(d);
  });
  return `(${clean[0]}, ${clean[1]}, ${clean[2]}) ${units}`;
}
