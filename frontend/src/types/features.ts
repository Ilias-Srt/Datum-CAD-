import type { TessellatedBody } from './cad';

export type FeatureType =
  | 'sketch'
  | 'extrude'
  | 'revolve'
  | 'sweep'
  | 'loft'
  | 'rib'
  | 'fillet'
  | 'chamfer'
  | 'shell'
  | 'draft'
  | 'hole'
  | 'pattern_linear'
  | 'pattern_circular'
  | 'mirror_3d'
  | 'combine'
  | 'work_plane'
  | 'work_axis'
  | 'work_point';

export type FeatureStatus = 'ok' | 'warning' | 'error';

export interface TopologySignature {
  geom_type: string;
  centroid?: [number, number, number] | null;
  normal?: [number, number, number] | null;
  axis?: [number, number, number] | null;
  area_or_length?: number | null;
  radius?: number | null;
}

export interface TopologyRef {
  kind:
    | 'face'
    | 'edge'
    | 'vertex'
    | 'origin'
    | 'work_plane'
    | 'work_axis'
    | 'work_point'
    | 'sketch_entity';
  entity_id: string;
  body_id?: string | null;
  signature?: TopologySignature | null;
}

export interface WorkPlaneData {
  id: string;
  name: string;
  feature_id: string;
  origin: [number, number, number];
  normal: [number, number, number];
  u_axis: [number, number, number];
  v_axis: [number, number, number];
  size: number;
}

export interface WorkAxisData {
  id: string;
  name: string;
  feature_id: string;
  origin: [number, number, number];
  direction: [number, number, number];
  length: number;
}

export interface WorkPointData {
  id: string;
  name: string;
  feature_id: string;
  position: [number, number, number];
}

export interface FeaturePreviewResponse {
  bodies: TessellatedBody[];
  work_planes: WorkPlaneData[];
  work_axes: WorkAxisData[];
  work_points: WorkPointData[];
  operation: string;
  valid: boolean;
  error_message: string;
}

export interface ActiveFeatureDialogState {
  mode: 'create' | 'edit';
  featureId?: string;
  featureType: FeatureType;
  name: string;
  params: Record<string, unknown>;
}

export interface DragHandleSpec {
  origin: [number, number, number];
  direction: [number, number, number];
  value: number;
  paramKey: string;
  min: number;
  max: number;
  label: string;
}

export interface IsoHolePreset {
  clearance: number;
  tap: number;
  cbore_dia: number;
  cbore_depth: number;
  csk_dia: number;
  csk_angle: number;
}

export const ISO_METRIC_HOLES: Record<string, IsoHolePreset> = {
  M3: { clearance: 3.4, tap: 2.5, cbore_dia: 6.5, cbore_depth: 3.4, csk_dia: 6.7, csk_angle: 90 },
  M4: { clearance: 4.5, tap: 3.3, cbore_dia: 8.0, cbore_depth: 4.4, csk_dia: 8.9, csk_angle: 90 },
  M5: { clearance: 5.5, tap: 4.2, cbore_dia: 9.5, cbore_depth: 5.4, csk_dia: 11.2, csk_angle: 90 },
  M6: { clearance: 6.6, tap: 5.0, cbore_dia: 11.0, cbore_depth: 6.4, csk_dia: 13.4, csk_angle: 90 },
  M8: { clearance: 9.0, tap: 6.8, cbore_dia: 14.5, cbore_depth: 8.6, csk_dia: 17.8, csk_angle: 90 },
  M10: { clearance: 11.0, tap: 8.5, cbore_dia: 17.5, cbore_depth: 10.6, csk_dia: 22.3, csk_angle: 90 },
  M12: { clearance: 13.5, tap: 10.2, cbore_dia: 20.0, cbore_depth: 12.6, csk_dia: 26.8, csk_angle: 90 },
  M16: { clearance: 17.5, tap: 14.0, cbore_dia: 26.0, cbore_depth: 16.6, csk_dia: 33.4, csk_angle: 90 },
  M20: { clearance: 22.0, tap: 17.5, cbore_dia: 33.0, cbore_depth: 20.6, csk_dia: 40.3, csk_angle: 90 },
};
