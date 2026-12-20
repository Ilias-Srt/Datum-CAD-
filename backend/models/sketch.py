"""Pydantic schemas for parametric 2D sketches, geometric constraints, and closed profiles."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

SketchEntityType = Literal["line", "circle", "arc", "spline", "point"]

ConstraintType = Literal[
    # Geometric constraints
    "coincident",
    "horizontal",
    "vertical",
    "parallel",
    "perpendicular",
    "tangent",
    "concentric",
    "equal",
    "midpoint",
    "symmetric",
    "fix",
    # Driving dimensions
    "distance",
    "horizontal_distance",
    "vertical_distance",
    "radius",
    "diameter",
    "angle",
]

PointRefType = Literal["start", "end", "center", "mid", "point", "origin"]

SolveStatus = Literal[
    "under_constrained",
    "fully_constrained",
    "over_constrained",
    "conflicting",
]

EntityConstraintStatus = Literal["under", "fully", "over", "fixed"]


class SketchPlane(BaseModel):
    plane_id: str
    name: str
    source_kind: Literal["origin", "face", "workplane"] = "origin"
    source_id: str
    origin: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    normal: list[float] = Field(default_factory=lambda: [0.0, 0.0, 1.0])
    u_axis: list[float] = Field(default_factory=lambda: [1.0, 0.0, 0.0])
    v_axis: list[float] = Field(default_factory=lambda: [0.0, 1.0, 0.0])


class SketchEntity(BaseModel):
    id: str
    type: SketchEntityType
    construction: bool = False
    projected: bool = False
    fixed: bool = False
    # Line fields
    x1: Optional[float] = None
    y1: Optional[float] = None
    x2: Optional[float] = None
    y2: Optional[float] = None
    # Circle / Arc fields
    cx: Optional[float] = None
    cy: Optional[float] = None
    r: Optional[float] = None
    start_angle: Optional[float] = None  # radians
    end_angle: Optional[float] = None  # radians (CCW sweep from start_angle to end_angle)
    # Point fields
    x: Optional[float] = None
    y: Optional[float] = None
    # Spline control points [[x, y], ...]
    points: Optional[list[list[float]]] = None


class PointRef(BaseModel):
    entity_id: str
    point_type: PointRefType = "point"


class SketchConstraint(BaseModel):
    id: str
    type: ConstraintType
    entity_ids: list[str] = Field(default_factory=list)
    point_refs: list[PointRef] = Field(default_factory=list)
    value: Optional[float] = None
    expression: Optional[str] = None
    driving: bool = True
    # Optional UI label offset in sketch UV space
    label_offset: Optional[list[float]] = None


class ClosedProfile(BaseModel):
    profile_id: str
    outer: list[list[float]]  # [[u, v], ...]
    holes: list[list[list[float]]] = Field(default_factory=list)
    area_mm2: float
    entity_ids: list[str] = Field(default_factory=list)


class SketchSolveResult(BaseModel):
    entities: list[SketchEntity]
    constraints: list[SketchConstraint]
    dof: int
    status: SolveStatus
    entity_status: dict[str, EntityConstraintStatus] = Field(default_factory=dict)
    conflicting_constraint_ids: list[str] = Field(default_factory=list)
    redundant_constraint_ids: list[str] = Field(default_factory=list)
    profiles: list[ClosedProfile] = Field(default_factory=list)
    residual_norm: float = 0.0
    message: str = ""


class SketchDocument(BaseModel):
    id: str
    name: str
    plane: SketchPlane
    entities: list[SketchEntity] = Field(default_factory=list)
    constraints: list[SketchConstraint] = Field(default_factory=list)
    visible: bool = True
    # Last solved diagnostics & profiles
    dof: int = 0
    status: SolveStatus = "under_constrained"
    entity_status: dict[str, EntityConstraintStatus] = Field(default_factory=dict)
    conflicting_constraint_ids: list[str] = Field(default_factory=list)
    profiles: list[ClosedProfile] = Field(default_factory=list)


class SketchSolveRequest(BaseModel):
    entities: list[SketchEntity]
    constraints: list[SketchConstraint]
    parameters: dict[str, float] = Field(default_factory=dict)


class ProjectGeometryRequest(BaseModel):
    plane: SketchPlane
    target_kind: Literal["edge", "face"]
    target_id: str
    existing_entity_ids: list[str] = Field(default_factory=list)


class ProjectGeometryResponse(BaseModel):
    entities: list[SketchEntity]
    source_label: str


class GlobalParameter(BaseModel):
    name: str
    value: float
    expression: Optional[str] = None
    unit: str = "mm"
    comment: str = ""
    is_user: bool = True
    min_value: Optional[float] = None
    max_value: Optional[float] = None


class GlobalParametersUpdate(BaseModel):
    parameters: list[GlobalParameter]
