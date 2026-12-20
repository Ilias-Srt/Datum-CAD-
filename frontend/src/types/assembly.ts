import type { TessellatedBody } from './cad';
import type { PhysicalPropertiesReport } from './materials';

export type SmartJointType = 'rigid' | 'revolute' | 'slider' | 'cylindrical' | 'planar' | 'ball';

export type ClassicConstraintType =
  | 'insert'
  | 'mate'
  | 'flush'
  | 'concentric'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'angle'
  | 'distance'
  | 'gear_ratio';

export type RelationType = SmartJointType | ClassicConstraintType;

export interface MateConnectorRef {
  instance_id: string;
  ref_kind: 'face' | 'edge' | 'vertex' | 'origin';
  ref_id: string;
  origin: [number, number, number];
  x_axis: [number, number, number];
  y_axis: [number, number, number];
  z_axis: [number, number, number];
}

export interface AssemblyRelation {
  id: string;
  name: string;
  category: 'joint' | 'constraint';
  relation_type: RelationType;
  connector_a: MateConnectorRef;
  connector_b: MateConnectorRef;
  flip: boolean;
  offset: number;
  angle_deg: number;
  limit_min?: number | null;
  limit_max?: number | null;
  drive_value?: number | null;
  ratio: number;
  coupled_relation_ids: string[];
  suppressed: boolean;
  status: 'ok' | 'conflicting' | 'over_constrained';
  error_message: string;
}

export interface ComponentInstance {
  instance_id: string;
  name: string;
  part_id: string;
  parent_group: string;
  grounded: boolean;
  visible: boolean;
  transparent: boolean;
  suppressed: boolean;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  explode_offset: [number, number, number];
  dof: number;
  dof_label: string;
  material_id: string;
  material_name: string;
}

export interface PartLibraryItem {
  part_id: string;
  name: string;
  category: string;
  material_id: string;
  material_name: string;
  description: string;
}

export interface InterferencePair {
  instance_a: string;
  instance_b: string;
  name_a: string;
  name_b: string;
  volume_mm3: number;
  mesh: TessellatedBody;
}

export interface BomRow {
  item_no: string;
  part_id: string;
  part_name: string;
  group: string;
  qty: number;
  material: string;
  unit_mass_g: number;
  total_mass_g: number;
  level: number;
}

export interface AssemblyResponse {
  assembly_id: string;
  name: string;
  components: ComponentInstance[];
  part_geometries: Record<string, TessellatedBody>;
  relations: AssemblyRelation[];
  physical_properties?: PhysicalPropertiesReport | null;
  explode_factor: number;
  interferences: InterferencePair[];
  bom_structured: BomRow[];
  bom_parts_only: BomRow[];
  part_library: PartLibraryItem[];
  solver_status: 'ok' | 'conflicting' | 'over_constrained';
  solver_message: string;
}

export type AssemblyToolMode =
  | 'select'
  | 'drag_motion'
  | 'free_move'
  | 'free_rotate'
  | 'picking_mate';

export interface ActiveRelationDialogState {
  category: 'joint' | 'constraint';
  relationType: RelationType;
  connectorA: MateConnectorRef | null;
  connectorB: MateConnectorRef | null;
  activeSlot: 'A' | 'B';
  flip: boolean;
  offset: number;
  angleDeg: number;
  limitMin: string;
  limitMax: string;
  ratio: number;
  coupledIds: [string, string];
}
