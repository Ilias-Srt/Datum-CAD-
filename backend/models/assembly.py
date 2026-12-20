"""Pydantic schemas for Stage 5 Assemblies, Hybrid Smart Joints, Classic Constraints, Interference & BOM."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

from models.geometry import TessellatedBody
from models.materials import PhysicalPropertiesReport

SmartJointType = Literal["rigid", "revolute", "slider", "cylindrical", "planar", "ball"]
ClassicConstraintType = Literal[
    "insert",
    "mate",
    "flush",
    "concentric",
    "parallel",
    "perpendicular",
    "tangent",
    "angle",
    "distance",
    "gear_ratio",
]
RelationType = Literal[
    "rigid",
    "revolute",
    "slider",
    "cylindrical",
    "planar",
    "ball",
    "insert",
    "mate",
    "flush",
    "concentric",
    "parallel",
    "perpendicular",
    "tangent",
    "angle",
    "distance",
    "gear_ratio",
]


class MateConnectorRef(BaseModel):
    instance_id: str
    ref_kind: Literal["face", "edge", "vertex", "origin"] = "face"
    ref_id: str = "ORIGIN"
    # Local Mate Connector X/Y/Z orthonormal frame in the component's part coordinates
    origin: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    x_axis: list[float] = Field(default_factory=lambda: [1.0, 0.0, 0.0])
    y_axis: list[float] = Field(default_factory=lambda: [0.0, 1.0, 0.0])
    z_axis: list[float] = Field(default_factory=lambda: [0.0, 0.0, 1.0])


class AssemblyRelation(BaseModel):
    id: str
    name: str
    category: Literal["joint", "constraint"] = "joint"
    relation_type: RelationType
    connector_a: MateConnectorRef
    connector_b: MateConnectorRef
    flip: bool = False
    offset: float = 0.0
    angle_deg: float = 0.0
    limit_min: Optional[float] = None
    limit_max: Optional[float] = None
    drive_value: Optional[float] = None
    # Gear / Rack ratio coupling between two existing joints
    ratio: float = 1.0
    coupled_relation_ids: list[str] = Field(default_factory=list)
    suppressed: bool = False
    status: Literal["ok", "conflicting", "over_constrained"] = "ok"
    error_message: str = ""


class ComponentInstance(BaseModel):
    instance_id: str
    name: str
    part_id: str
    parent_group: str = "Main Assembly"
    grounded: bool = False
    visible: bool = True
    transparent: bool = False
    suppressed: bool = False
    position: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    quaternion: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0, 1.0])  # [x, y, z, w]
    explode_offset: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    dof: int = 6
    dof_label: str = "6 DOF (Free)"
    material_id: str = "al_6061_t6"
    material_name: str = "Aluminum 6061-T6"


class PartLibraryItem(BaseModel):
    part_id: str
    name: str
    category: str
    material_id: str
    material_name: str
    description: str = ""


class InterferencePair(BaseModel):
    instance_a: str
    instance_b: str
    name_a: str
    name_b: str
    volume_mm3: float
    mesh: TessellatedBody


class BomRow(BaseModel):
    item_no: str
    part_id: str
    part_name: str
    group: str = ""
    qty: int
    material: str
    unit_mass_g: float
    total_mass_g: float
    level: int = 0


class AssemblyResponse(BaseModel):
    assembly_id: str
    name: str
    components: list[ComponentInstance]
    part_geometries: dict[str, TessellatedBody]
    relations: list[AssemblyRelation]
    physical_properties: Optional[PhysicalPropertiesReport] = None
    explode_factor: float = 0.0
    interferences: list[InterferencePair] = Field(default_factory=list)
    bom_structured: list[BomRow] = Field(default_factory=list)
    bom_parts_only: list[BomRow] = Field(default_factory=list)
    part_library: list[PartLibraryItem] = Field(default_factory=list)
    solver_status: Literal["ok", "conflicting", "over_constrained"] = "ok"
    solver_message: str = ""


# Request Schemas
class PlaceComponentRequest(BaseModel):
    part_id: str
    name: Optional[str] = None
    parent_group: str = "Main Assembly"
    position: Optional[list[float]] = None
    grounded: Optional[bool] = None


class UpdateComponentRequest(BaseModel):
    name: Optional[str] = None
    grounded: Optional[bool] = None
    visible: Optional[bool] = None
    transparent: Optional[bool] = None
    suppressed: Optional[bool] = None
    position: Optional[list[float]] = None
    quaternion: Optional[list[float]] = None
    explode_offset: Optional[list[float]] = None


class ComponentPatternRequest(BaseModel):
    source_instance_id: str
    mode: Literal["linear", "circular"] = "linear"
    count: int = Field(default=3, ge=2, le=24)
    spacing: float = 40.0
    axis: list[float] = Field(default_factory=lambda: [1.0, 0.0, 0.0])
    angle_deg: float = 360.0
    center: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])


class CreateRelationRequest(BaseModel):
    name: Optional[str] = None
    category: Literal["joint", "constraint"] = "joint"
    relation_type: RelationType
    connector_a: MateConnectorRef
    connector_b: MateConnectorRef
    flip: bool = False
    offset: float = 0.0
    angle_deg: float = 0.0
    limit_min: Optional[float] = None
    limit_max: Optional[float] = None
    ratio: float = 1.0
    coupled_relation_ids: list[str] = Field(default_factory=list)


class UpdateRelationRequest(BaseModel):
    name: Optional[str] = None
    flip: Optional[bool] = None
    offset: Optional[float] = None
    angle_deg: Optional[float] = None
    limit_min: Optional[float] = None
    limit_max: Optional[float] = None
    drive_value: Optional[float] = None
    ratio: Optional[float] = None
    suppressed: Optional[bool] = None


class DragComponentRequest(BaseModel):
    instance_id: str
    target_position: list[float]
    target_quaternion: Optional[list[float]] = None


class DriveRelationRequest(BaseModel):
    relation_id: str
    value: float


class ExplodeRequest(BaseModel):
    explode_factor: float = Field(ge=0.0, le=1.5)


class ImportStepTextRequest(BaseModel):
    filename: str
    content: str
    material_id: str = "al_6061_t6"
