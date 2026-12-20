import type { BomRow } from './assembly';

export type PaperSize = 'A4' | 'A3' | 'A2' | 'A1' | 'ANSI_A' | 'ANSI_B' | 'ANSI_C' | 'ANSI_D';
export type PaperOrientation = 'landscape' | 'portrait';
export type ProjectionStandard = 'first_angle' | 'third_angle';
export type ViewOrientation = 'front' | 'top' | 'right' | 'back' | 'left' | 'bottom' | 'iso' | 'iso_back';
export type ViewStyle = 'hidden_lines' | 'no_hidden_lines' | 'shaded';
export type ViewSource = 'part' | 'assembly' | 'assembly_exploded';
export type ViewType = 'base' | 'projected' | 'section' | 'detail';
export type CurveLayer = 'visible_sharp' | 'visible_smooth' | 'hidden_sharp' | 'silhouette' | 'hatch';
export type DimType = 'linear_h' | 'linear_v' | 'linear_aligned' | 'radius' | 'diameter' | 'angle';
export type ToleranceType = 'none' | 'symmetric' | 'asymmetric' | 'limits';
export type NoteKind = 'note' | 'surface_finish' | 'weld';

export type DrawingTool =
  | 'select'
  | 'projected_view'
  | 'section_view'
  | 'detail_view'
  | 'dimension'
  | 'centermark'
  | 'centerline'
  | 'note'
  | 'surface_finish'
  | 'weld'
  | 'balloon';

export interface DrawingCurve2D {
  id: string;
  layer: CurveLayer;
  kind: 'line' | 'circle' | 'arc' | 'polyline';
  points: [number, number][];
  center?: [number, number] | null;
  radius?: number | null;
  start_angle?: number | null;
  end_angle?: number | null;
  length: number;
  component_id?: string | null;
  bom_item_no?: string | null;
}

export interface SnapPoint2D {
  id: string;
  kind: 'vertex' | 'center' | 'midpoint' | 'quadrant';
  x: number;
  y: number;
  radius?: number | null;
  component_id?: string | null;
  bom_item_no?: string | null;
}

export interface HatchSegment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  part_index: number;
  component_id?: string | null;
}

export interface ShadedFace2D {
  points: [number, number][];
  fill: string;
  depth: number;
  component_id?: string | null;
}

export interface SectionLineDef {
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  flip: boolean;
}

export interface DetailCircleDef {
  label: string;
  cx: number;
  cy: number;
  radius: number;
}

export interface DrawingView {
  id: string;
  name: string;
  label: string;
  view_type: ViewType;
  source: ViewSource;
  orientation: ViewOrientation;
  scale: number;
  scale_label: string;
  style: ViewStyle;
  show_tangent_edges: boolean;
  x: number;
  y: number;
  parent_view_id?: string | null;
  projection_direction?: 'right' | 'left' | 'top' | 'bottom' | 'iso' | null;
  section_line?: SectionLineDef | null;
  detail_circle?: DetailCircleDef | null;
  bbox_model: [number, number, number, number];
  curves: DrawingCurve2D[];
  snap_points: SnapPoint2D[];
  hatches: HatchSegment2D[];
  shaded_faces: ShadedFace2D[];
  source_revision: string;
  stale: boolean;
}

export interface DrawingDimension {
  id: string;
  view_id: string;
  dim_type: DimType;
  p1: [number, number];
  p2: [number, number];
  p3?: [number, number] | null;
  text_offset: [number, number];
  value: number;
  precision: number;
  prefix: string;
  suffix: string;
  tolerance_type: ToleranceType;
  tol_plus: number;
  tol_minus: number;
  override_text: string;
  inspection: boolean;
}

export interface CenterAnnotation {
  id: string;
  view_id: string;
  kind: 'centermark' | 'centerline';
  p1: [number, number];
  p2?: [number, number] | null;
  radius: number;
}

export interface LeaderNote {
  id: string;
  view_id?: string | null;
  kind: NoteKind;
  anchor_sheet: [number, number];
  elbow_sheet: [number, number];
  text: string;
  symbol_code: string;
}

export interface BalloonCallout {
  id: string;
  view_id: string;
  component_id: string;
  item_no: string;
  part_name: string;
  anchor_model: [number, number];
  bubble_sheet: [number, number];
}

export interface BomTablePlacement {
  visible: boolean;
  x: number;
  y: number;
  mode: 'parts_only' | 'structured';
  rows: BomRow[];
}

export interface TitleBlockData {
  title: string;
  drawing_no: string;
  material: string;
  mass: string;
  scale: string;
  author: string;
  date: string;
  revision: string;
  company: string;
  notes: string;
}

export interface DrawingSheet {
  id: string;
  name: string;
  paper_size: PaperSize;
  orientation: PaperOrientation;
  width_mm: number;
  height_mm: number;
  projection_standard: ProjectionStandard;
  title_block: TitleBlockData;
  views: DrawingView[];
  dimensions: DrawingDimension[];
  center_annotations: CenterAnnotation[];
  notes: LeaderNote[];
  balloons: BalloonCallout[];
  bom_table: BomTablePlacement;
}

export interface DrawingDocumentResponse {
  drawing_id: string;
  name: string;
  active_sheet_id: string;
  sheets: DrawingSheet[];
  is_stale: boolean;
  part_revision: string;
  assembly_revision: string;
}
