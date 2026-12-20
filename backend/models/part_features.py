"""Pydantic schemas for Stage 3 parametric 3D features, topological references, and work geometry."""

from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

FeatureType = Literal[
    "sketch",
    "extrude",
    "revolve",
    "sweep",
    "loft",
    "rib",
    "fillet",
    "chamfer",
    "shell",
    "draft",
    "hole",
    "pattern_linear",
    "pattern_circular",
    "mirror_3d",
    "combine",
    "work_plane",
    "work_axis",
    "work_point",
    "base_feature",
]

FeatureStatus = Literal["ok", "warning", "error"]
BooleanOperation = Literal["join", "cut", "intersect", "new_solid"]


class TopologySignature(BaseModel):
    geom_type: str = ""
    centroid: Optional[list[float]] = None
    normal: Optional[list[float]] = None
    axis: Optional[list[float]] = None
    area_or_length: Optional[float] = None
    radius: Optional[float] = None


class TopologyRef(BaseModel):
    kind: Literal["face", "edge", "vertex", "origin", "work_plane", "work_axis", "work_point", "sketch_entity"]
    entity_id: str
    body_id: Optional[str] = None
    signature: Optional[TopologySignature] = None


class WorkPlaneData(BaseModel):
    id: str
    name: str
    feature_id: str
    origin: list[float]
    normal: list[float]
    u_axis: list[float]
    v_axis: list[float]
    size: float = 84.0


class WorkAxisData(BaseModel):
    id: str
    name: str
    feature_id: str
    origin: list[float]
    direction: list[float]
    length: float = 90.0


class WorkPointData(BaseModel):
    id: str
    name: str
    feature_id: str
    position: list[float]


class FeatureRecord(BaseModel):
    id: str
    name: str
    feature_type: FeatureType
    suppressed: bool = False
    status: FeatureStatus = "ok"
    error_message: str = ""
    summary: str = ""
    face_ids: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)


class FeatureCreateRequest(BaseModel):
    name: Optional[str] = None
    feature_type: FeatureType
    params: dict[str, Any] = Field(default_factory=dict)


class FeatureUpdateRequest(BaseModel):
    name: Optional[str] = None
    params: Optional[dict[str, Any]] = None
    suppressed: Optional[bool] = None


class FeaturePreviewRequest(BaseModel):
    feature_id: Optional[str] = None  # If editing an existing feature
    feature_type: FeatureType
    params: dict[str, Any] = Field(default_factory=dict)


class RollbackRequest(BaseModel):
    rollback_index: int


class TangentLoopRequest(BaseModel):
    body_id: str = "B0"
    edge_id: str
    angle_tolerance_deg: float = 12.0


class TangentLoopResponse(BaseModel):
    edge_ids: list[str]


# Built-in ISO Metric Fastener Presets (mm)
# ISO 273 (medium clearance), ISO 68-1 (coarse tap drill), ISO 4762 (SHCS cbore), ISO 10642 (90° csk)
ISO_METRIC_HOLES: dict[str, dict[str, float]] = {
    "M3": {"clearance": 3.4, "tap": 2.5, "cbore_dia": 6.5, "cbore_depth": 3.4, "csk_dia": 6.7, "csk_angle": 90.0},
    "M4": {"clearance": 4.5, "tap": 3.3, "cbore_dia": 8.0, "cbore_depth": 4.4, "csk_dia": 8.9, "csk_angle": 90.0},
    "M5": {"clearance": 5.5, "tap": 4.2, "cbore_dia": 9.5, "cbore_depth": 5.4, "csk_dia": 11.2, "csk_angle": 90.0},
    "M6": {"clearance": 6.6, "tap": 5.0, "cbore_dia": 11.0, "cbore_depth": 6.4, "csk_dia": 13.4, "csk_angle": 90.0},
    "M8": {"clearance": 9.0, "tap": 6.8, "cbore_dia": 14.5, "cbore_depth": 8.6, "csk_dia": 17.8, "csk_angle": 90.0},
    "M10": {"clearance": 11.0, "tap": 8.5, "cbore_dia": 17.5, "cbore_depth": 10.6, "csk_dia": 22.3, "csk_angle": 90.0},
    "M12": {"clearance": 13.5, "tap": 10.2, "cbore_dia": 20.0, "cbore_depth": 12.6, "csk_dia": 26.8, "csk_angle": 90.0},
    "M16": {"clearance": 17.5, "tap": 14.0, "cbore_dia": 26.0, "cbore_depth": 16.6, "csk_dia": 33.4, "csk_angle": 90.0},
    "M20": {"clearance": 22.0, "tap": 17.5, "cbore_dia": 33.0, "cbore_depth": 20.6, "csk_dia": 40.3, "csk_angle": 90.0},
}
