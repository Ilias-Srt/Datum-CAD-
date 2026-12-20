export type MaterialCategory =
  | 'Metals'
  | 'Polymers / 3D Printing'
  | 'Natural / Other'
  | 'Custom';

export type InertiaUnit = 'kg_mm2' | 'g_cm2' | 'kg_m2';

export interface PbrAppearance {
  color: string;
  metalness: number;
  roughness: number;
  opacity: number;
}

export interface MaterialSpec {
  id: string;
  name: string;
  category: MaterialCategory;
  density_g_cm3: number;
  density_kg_m3: number;
  appearance: PbrAppearance;
  youngs_modulus_gpa?: number | null;
  yield_strength_mpa?: number | null;
  thermal_conductivity_w_mk?: number | null;
  notes: string;
  is_custom: boolean;
}

export interface AppearancePreset {
  id: string;
  name: string;
  category: string;
  appearance: PbrAppearance;
}

export interface InertiaTensor {
  ixx: number;
  iyy: number;
  izz: number;
  ixy: number;
  ixz: number;
  iyz: number;
}

export interface BodyPhysicalSummary {
  body_id: string;
  name: string;
  material_id: string;
  material_name: string;
  density_g_cm3: number;
  volume_mm3: number;
  volume_cm3: number;
  surface_area_mm2: number;
  surface_area_cm2: number;
  mass_g: number;
  mass_kg: number;
  center_of_mass: [number, number, number];
}

export interface PhysicalPropertiesReport {
  volume_mm3: number;
  volume_cm3: number;
  surface_area_mm2: number;
  surface_area_cm2: number;
  mass_g: number;
  mass_kg: number;
  center_of_mass: [number, number, number];
  inertia_com_kg_mm2: InertiaTensor;
  inertia_origin_kg_mm2: InertiaTensor;
  principal_moments_kg_mm2: [number, number, number];
  principal_axes: [[number, number, number], [number, number, number], [number, number, number]];
  radii_of_gyration_mm: [number, number, number];
  principal_gyration_mm: [number, number, number];
  bounding_box_min: [number, number, number];
  bounding_box_max: [number, number, number];
  bounding_box_size_mm: [number, number, number];
  bodies: BodyPhysicalSummary[];
}

export interface MaterialLibraryResponse {
  materials: MaterialSpec[];
  appearance_presets: AppearancePreset[];
}
