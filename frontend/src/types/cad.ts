import type {
  FeatureStatus,
  WorkAxisData,
  WorkPlaneData,
  WorkPointData,
} from './features';
import type { PbrAppearance, PhysicalPropertiesReport } from './materials';
import type { GlobalParameter, SketchDocument } from './sketch';

export type SurfaceType = 'plane' | 'cylinder' | 'cone' | 'sphere' | 'torus' | 'bspline';
export type CurveType = 'line' | 'circle' | 'arc' | 'ellipse' | 'bspline';

export type WorkspaceMode = 'part' | 'assembly' | 'drawing';
export type ThemeMode = 'light' | 'dark';
export type UnitSystem = 'mm' | 'in';
export type DisplayStyle = 'shaded_edges' | 'shaded' | 'wireframe' | 'hidden_edges';
export type ProjectionMode = 'perspective' | 'orthographic';
export type SelectionFilter = 'smart' | 'faces' | 'edges' | 'vertices' | 'bodies';

export interface FaceMetadata {
  face_id: string;
  surface_type: SurfaceType;
  origin: [number, number, number] | null;
  normal: [number, number, number] | null;
  axis: [number, number, number] | null;
  radius: number | null;
  minor_radius: number | null;
  semi_angle_deg: number | null;
  area: number;
  center: [number, number, number];
}

export interface TessellatedFace {
  face_id: string;
  positions: number[];
  normals: number[];
  indices: number[];
  metadata: FaceMetadata;
  appearance?: PbrAppearance | null;
}

export interface EdgeMetadata {
  edge_id: string;
  curve_type: CurveType;
  start: [number, number, number];
  end: [number, number, number];
  center: [number, number, number] | null;
  axis: [number, number, number] | null;
  radius: number | null;
  length: number;
  is_closed: boolean;
}

export interface TessellatedEdge {
  edge_id: string;
  points: number[];
  metadata: EdgeMetadata;
}

export interface VertexData {
  vertex_id: string;
  position: [number, number, number];
}

export interface BoundingBox {
  min: [number, number, number];
  max: [number, number, number];
}

export interface MassProperties {
  volume_mm3: number;
  surface_area_mm2: number;
  center_of_mass: [number, number, number];
  density_g_cm3: number;
  mass_g: number;
  material_name: string;
}

export interface TessellatedBody {
  body_id: string;
  name: string;
  material: string;
  material_id: string;
  appearance?: PbrAppearance | null;
  has_appearance_override?: boolean;
  faces: TessellatedFace[];
  edges: TessellatedEdge[];
  vertices: VertexData[];
  bounding_box: BoundingBox;
  mass_properties: MassProperties;
}

export interface PartFeatureNode {
  id: string;
  name: string;
  feature_type: string;
  suppressed: boolean;
  status: FeatureStatus;
  error_message: string;
  summary: string;
  face_ids: string[];
  params: Record<string, unknown>;
}

export interface PartParameter {
  name: string;
  value: number;
  unit: string;
  comment: string;
  min_value: number | null;
  max_value: number | null;
}

export interface PartResponse {
  part_id: string;
  name: string;
  units: UnitSystem;
  material: string;
  material_id: string;
  bodies: TessellatedBody[];
  features: PartFeatureNode[];
  parameters: PartParameter[];
  user_parameters: GlobalParameter[];
  sketches: SketchDocument[];
  work_planes: WorkPlaneData[];
  work_axes: WorkAxisData[];
  work_points: WorkPointData[];
  physical_properties?: PhysicalPropertiesReport | null;
  rollback_index: number;
  can_undo: boolean;
  can_redo: boolean;
}

export type OriginEntityId =
  | 'PLANE_XY'
  | 'PLANE_XZ'
  | 'PLANE_YZ'
  | 'AXIS_X'
  | 'AXIS_Y'
  | 'AXIS_Z'
  | 'ORIGIN_PT';

export type SelectedEntity =
  | { kind: 'face'; bodyId: string; id: string }
  | { kind: 'edge'; bodyId: string; id: string }
  | { kind: 'vertex'; bodyId: string; id: string }
  | { kind: 'body'; bodyId: string; id: string }
  | { kind: 'origin'; id: OriginEntityId }
  | { kind: 'work_plane'; id: string }
  | { kind: 'work_axis'; id: string }
  | { kind: 'work_point'; id: string };

export interface CameraCommand {
  id: number;
  type: 'preset' | 'fit' | 'home';
  direction?: [number, number, number];
  up?: [number, number, number];
}

export interface BackendHealth {
  status: string;
  engine: string;
  cadquery_version: string;
  stage: number;
}
