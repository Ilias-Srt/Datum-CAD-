"""Pydantic schemas for Engineering Materials, PBR Appearances, and Physical Properties."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

MaterialCategory = Literal[
    "Metals",
    "Polymers / 3D Printing",
    "Natural / Other",
    "Custom",
]


class PbrAppearance(BaseModel):
    color: str = "#cbd2dc"
    metalness: float = Field(default=0.35, ge=0.0, le=1.0)
    roughness: float = Field(default=0.42, ge=0.0, le=1.0)
    opacity: float = Field(default=1.0, ge=0.05, le=1.0)


class MaterialSpec(BaseModel):
    id: str
    name: str
    category: MaterialCategory = "Metals"
    density_g_cm3: float = Field(gt=0.0)
    density_kg_m3: float = Field(gt=0.0)
    appearance: PbrAppearance
    youngs_modulus_gpa: Optional[float] = None
    yield_strength_mpa: Optional[float] = None
    thermal_conductivity_w_mk: Optional[float] = None
    notes: str = ""
    is_custom: bool = False


class AppearancePreset(BaseModel):
    id: str
    name: str
    category: str
    appearance: PbrAppearance


class CustomMaterialRequest(BaseModel):
    id: Optional[str] = None
    name: str
    density_g_cm3: float = Field(gt=0.001, le=30.0)
    appearance: PbrAppearance
    youngs_modulus_gpa: Optional[float] = None
    yield_strength_mpa: Optional[float] = None
    thermal_conductivity_w_mk: Optional[float] = None
    notes: str = ""


class AssignMaterialRequest(BaseModel):
    material_id: str
    body_id: Optional[str] = None  # None = assign to entire Part


class AssignAppearanceRequest(BaseModel):
    body_id: str = "B0"
    face_ids: list[str] = Field(default_factory=list)  # Empty = entire body override
    appearance: Optional[PbrAppearance] = None  # None = clear override


class InertiaTensor(BaseModel):
    """Symmetric inertia tensor in canonical kg·mm²."""
    ixx: float
    iyy: float
    izz: float
    ixy: float
    ixz: float
    iyz: float


class BodyPhysicalSummary(BaseModel):
    body_id: str
    name: str
    material_id: str
    material_name: str
    density_g_cm3: float
    volume_mm3: float
    volume_cm3: float
    surface_area_mm2: float
    surface_area_cm2: float
    mass_g: float
    mass_kg: float
    center_of_mass: list[float]


class PhysicalPropertiesReport(BaseModel):
    volume_mm3: float
    volume_cm3: float
    surface_area_mm2: float
    surface_area_cm2: float
    mass_g: float
    mass_kg: float
    center_of_mass: list[float]
    inertia_com_kg_mm2: InertiaTensor
    inertia_origin_kg_mm2: InertiaTensor
    principal_moments_kg_mm2: list[float]  # [I1, I2, I3]
    principal_axes: list[list[float]]  # 3 orthonormal unit vectors [[x,y,z], ...]
    radii_of_gyration_mm: list[float]  # [kx, ky, kz] at CoM
    principal_gyration_mm: list[float]  # [k1, k2, k3]
    bounding_box_min: list[float]
    bounding_box_max: list[float]
    bounding_box_size_mm: list[float]  # [L, W, H]
    bodies: list[BodyPhysicalSummary] = Field(default_factory=list)


class MaterialLibraryResponse(BaseModel):
    materials: list[MaterialSpec]
    appearance_presets: list[AppearancePreset]
