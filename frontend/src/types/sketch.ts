export type SketchEntityType = 'line' | 'circle' | 'arc' | 'spline' | 'point';

export type ConstraintType =
  | 'coincident'
  | 'horizontal'
  | 'vertical'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'concentric'
  | 'equal'
  | 'midpoint'
  | 'symmetric'
  | 'fix'
  | 'distance'
  | 'horizontal_distance'
  | 'vertical_distance'
  | 'radius'
  | 'diameter'
  | 'angle';

export type PointRefType = 'start' | 'end' | 'center' | 'mid' | 'point' | 'origin';

export type SolveStatus =
  | 'under_constrained'
  | 'fully_constrained'
  | 'over_constrained'
  | 'conflicting';

export type EntityConstraintStatus = 'under' | 'fully' | 'over' | 'fixed';

export interface SketchPlane {
  plane_id: string;
  name: string;
  source_kind: 'origin' | 'face' | 'workplane';
  source_id: string;
  origin: [number, number, number];
  normal: [number, number, number];
  u_axis: [number, number, number];
  v_axis: [number, number, number];
}

export interface SketchEntity {
  id: string;
  type: SketchEntityType;
  construction: boolean;
  projected: boolean;
  fixed: boolean;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  r?: number;
  start_angle?: number;
  end_angle?: number;
  x?: number;
  y?: number;
  points?: [number, number][];
}

export interface PointRef {
  entity_id: string;
  point_type: PointRefType;
}

export interface SketchConstraint {
  id: string;
  type: ConstraintType;
  entity_ids: string[];
  point_refs: PointRef[];
  value?: number | null;
  expression?: string | null;
  driving: boolean;
  label_offset?: [number, number] | null;
}

export interface ClosedProfile {
  profile_id: string;
  outer: [number, number][];
  holes: [number, number][][];
  area_mm2: number;
  entity_ids: string[];
}

export interface SketchSolveResult {
  entities: SketchEntity[];
  constraints: SketchConstraint[];
  dof: number;
  status: SolveStatus;
  entity_status: Record<string, EntityConstraintStatus>;
  conflicting_constraint_ids: string[];
  redundant_constraint_ids: string[];
  profiles: ClosedProfile[];
  residual_norm: number;
  message: string;
}

export interface SketchDocument {
  id: string;
  name: string;
  plane: SketchPlane;
  entities: SketchEntity[];
  constraints: SketchConstraint[];
  visible: boolean;
  dof: number;
  status: SolveStatus;
  entity_status: Record<string, EntityConstraintStatus>;
  conflicting_constraint_ids: string[];
  profiles: ClosedProfile[];
}

export interface GlobalParameter {
  name: string;
  value: number;
  expression?: string | null;
  unit: string;
  comment: string;
  is_user: boolean;
  min_value?: number | null;
  max_value?: number | null;
}

export type SketchTool =
  | 'select'
  | 'line'
  | 'centerline'
  | 'rect_2pt'
  | 'rect_center'
  | 'rect_3pt'
  | 'circle_center'
  | 'circle_3pt'
  | 'arc_3pt'
  | 'arc_center'
  | 'arc_tangent'
  | 'slot'
  | 'polygon'
  | 'spline'
  | 'point'
  | 'dimension'
  | 'project'
  | 'trim'
  | 'extend'
  | 'offset'
  | 'fillet_2d'
  | 'mirror'
  | 'pattern_linear'
  | 'pattern_circular';

export type SketchSnapKind = 'origin' | 'endpoint' | 'midpoint' | 'center' | 'point' | 'grid' | 'none';

export interface SnapResult {
  u: number;
  v: number;
  kind: SketchSnapKind;
  pointRef?: PointRef;
  guideH?: number; // y value if horizontally aligned with an anchor
  guideV?: number; // x value if vertically aligned with an anchor
  inferredConstraint?: 'horizontal' | 'vertical' | null;
}
