from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

from models.materials import PbrAppearance, PhysicalPropertiesReport
from models.part_features import (
    FeatureRecord,
    WorkAxisData,
    WorkPlaneData,
    WorkPointData,
)
from models.sketch import GlobalParameter, SketchDocument

SurfaceType = Literal["plane", "cylinder", "cone", "sphere", "torus", "bspline"]
CurveType = Literal["line", "circle", "arc", "ellipse", "bspline"]


class FaceMetadata(BaseModel):
    face_id: str
    surface_type: SurfaceType
    origin: Optional[list[float]] = None
    normal: Optional[list[float]] = None
    axis: Optional[list[float]] = None
    radius: Optional[float] = None
    minor_radius: Optional[float] = None
    semi_angle_deg: Optional[float] = None
    area: float = 0.0
    center: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])


class TessellatedFace(BaseModel):
    face_id: str
    positions: list[float]
    normals: list[float]
    indices: list[int]
    metadata: FaceMetadata
    appearance: Optional[PbrAppearance] = None


class EdgeMetadata(BaseModel):
    edge_id: str
    curve_type: CurveType
    start: list[float]
    end: list[float]
    center: Optional[list[float]] = None
    axis: Optional[list[float]] = None
    radius: Optional[float] = None
    length: float = 0.0
    is_closed: bool = False


class TessellatedEdge(BaseModel):
    edge_id: str
    points: list[float]
    metadata: EdgeMetadata


class VertexData(BaseModel):
    vertex_id: str
    position: list[float]


class BoundingBox(BaseModel):
    min: list[float]
    max: list[float]


class MassProperties(BaseModel):
    volume_mm3: float
    surface_area_mm2: float
    center_of_mass: list[float]
    density_g_cm3: float
    mass_g: float
    material_name: str


class TessellatedBody(BaseModel):
    body_id: str
    name: str
    material: str
    material_id: str = "al_6061_t6"
    appearance: Optional[PbrAppearance] = None
    has_appearance_override: bool = False
    faces: list[TessellatedFace]
    edges: list[TessellatedEdge]
    vertices: list[VertexData]
    bounding_box: BoundingBox
    mass_properties: MassProperties


class PartFeatureNode(BaseModel):
    id: str
    name: str
    feature_type: str
    suppressed: bool = False
    status: Literal["ok", "warning", "error"] = "ok"
    error_message: str = ""
    summary: str = ""
    face_ids: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)


class PartParameter(BaseModel):
    name: str
    value: float
    unit: str = "mm"
    comment: str = ""
    min_value: Optional[float] = None
    max_value: Optional[float] = None


class PartResponse(BaseModel):
    part_id: str
    name: str
    units: Literal["mm", "in"] = "mm"
    material: str
    material_id: str = "al_6061_t6"
    bodies: list[TessellatedBody]
    features: list[PartFeatureNode]
    parameters: list[PartParameter]
    user_parameters: list[GlobalParameter] = Field(default_factory=list)
    sketches: list[SketchDocument] = Field(default_factory=list)
    work_planes: list[WorkPlaneData] = Field(default_factory=list)
    work_axes: list[WorkAxisData] = Field(default_factory=list)
    work_points: list[WorkPointData] = Field(default_factory=list)
    physical_properties: Optional[PhysicalPropertiesReport] = None
    rollback_index: int = 0
    can_undo: bool = False
    can_redo: bool = False


class FeaturePreviewResponse(BaseModel):
    bodies: list[TessellatedBody]
    work_planes: list[WorkPlaneData] = Field(default_factory=list)
    work_axes: list[WorkAxisData] = Field(default_factory=list)
    work_points: list[WorkPointData] = Field(default_factory=list)
    operation: str = "join"
    valid: bool = True
    error_message: str = ""
