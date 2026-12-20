"""Pydantic models for Stage 6: 2D Technical Drawings Studio (ISO / DIN / ANSI)."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from models.assembly import BomRow

PaperSize = Literal["A4", "A3", "A2", "A1", "ANSI_A", "ANSI_B", "ANSI_C", "ANSI_D"]
PaperOrientation = Literal["landscape", "portrait"]
ProjectionStandard = Literal["first_angle", "third_angle"]
ViewOrientation = Literal["front", "top", "right", "back", "left", "bottom", "iso", "iso_back"]
ViewStyle = Literal["hidden_lines", "no_hidden_lines", "shaded"]
ViewSource = Literal["part", "assembly", "assembly_exploded"]
ViewType = Literal["base", "projected", "section", "detail"]
CurveLayer = Literal["visible_sharp", "visible_smooth", "hidden_sharp", "silhouette", "hatch"]
DimType = Literal["linear_h", "linear_v", "linear_aligned", "radius", "diameter", "angle"]
ToleranceType = Literal["none", "symmetric", "asymmetric", "limits"]
NoteKind = Literal["note", "surface_finish", "weld"]


PAPER_DIMENSIONS_MM: dict[str, tuple[float, float]] = {
    # (landscape_width, landscape_height)
    "A4": (297.0, 210.0),
    "A3": (420.0, 297.0),
    "A2": (594.0, 420.0),
    "A1": (841.0, 594.0),
    "ANSI_A": (279.4, 215.9),
    "ANSI_B": (431.8, 279.4),
    "ANSI_C": (558.8, 431.8),
    "ANSI_D": (863.6, 558.8),
}


class DrawingCurve2D(BaseModel):
    id: str
    layer: CurveLayer
    kind: Literal["line", "circle", "arc", "polyline"]
    points: list[list[float]]  # [[u, v], ...] in true model mm
    center: Optional[list[float]] = None
    radius: Optional[float] = None
    start_angle: Optional[float] = None
    end_angle: Optional[float] = None
    length: float = 0.0
    component_id: Optional[str] = None
    bom_item_no: Optional[str] = None


class SnapPoint2D(BaseModel):
    id: str
    kind: Literal["vertex", "center", "midpoint", "quadrant"]
    x: float
    y: float
    radius: Optional[float] = None
    component_id: Optional[str] = None
    bom_item_no: Optional[str] = None


class HatchSegment2D(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float
    part_index: int = 0
    component_id: Optional[str] = None


class ShadedFace2D(BaseModel):
    points: list[list[float]]  # 2D polygon [[u, v], ...]
    fill: str
    depth: float = 0.0
    component_id: Optional[str] = None


class SectionLineDef(BaseModel):
    label: str = "A"
    x1: float
    y1: float
    x2: float
    y2: float
    flip: bool = False


class DetailCircleDef(BaseModel):
    label: str = "B"
    cx: float
    cy: float
    radius: float


class DrawingView(BaseModel):
    id: str
    name: str
    label: str
    view_type: ViewType
    source: ViewSource = "part"
    orientation: ViewOrientation = "front"
    scale: float = 1.0
    scale_label: str = "1:1"
    style: ViewStyle = "hidden_lines"
    show_tangent_edges: bool = True
    x: float  # Sheet position X (paper mm from left)
    y: float  # Sheet position Y (paper mm from top)
    parent_view_id: Optional[str] = None
    projection_direction: Optional[Literal["right", "left", "top", "bottom", "iso"]] = None
    section_line: Optional[SectionLineDef] = None
    detail_circle: Optional[DetailCircleDef] = None
    bbox_model: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0, 0.0])  # [min_u, min_v, max_u, max_v]
    curves: list[DrawingCurve2D] = Field(default_factory=list)
    snap_points: list[SnapPoint2D] = Field(default_factory=list)
    hatches: list[HatchSegment2D] = Field(default_factory=list)
    shaded_faces: list[ShadedFace2D] = Field(default_factory=list)
    source_revision: str = ""
    stale: bool = False


class DrawingDimension(BaseModel):
    id: str
    view_id: str
    dim_type: DimType
    p1: list[float]  # [u, v] model mm
    p2: list[float]  # [u, v] model mm (or center for radius/diameter)
    p3: Optional[list[float]] = None  # optional vertex/third point for angle
    text_offset: list[float] = Field(default_factory=lambda: [0.0, -14.0])  # sheet mm offset from midpoint
    value: float  # exact model mm (or degrees for angle)
    precision: int = 2
    prefix: str = ""
    suffix: str = ""
    tolerance_type: ToleranceType = "none"
    tol_plus: float = 0.05
    tol_minus: float = 0.05
    override_text: str = ""
    inspection: bool = False


class CenterAnnotation(BaseModel):
    id: str
    view_id: str
    kind: Literal["centermark", "centerline"]
    p1: list[float]  # [u, v] model mm
    p2: Optional[list[float]] = None
    radius: float = 6.0


class LeaderNote(BaseModel):
    id: str
    view_id: Optional[str] = None
    kind: NoteKind = "note"
    anchor_sheet: list[float]  # [x, y] paper mm
    elbow_sheet: list[float]  # [x, y] paper mm
    text: str = "NOTE"
    symbol_code: str = ""  # e.g. "Ra 1.6" or "FILLET 3"


class BalloonCallout(BaseModel):
    id: str
    view_id: str
    component_id: str
    item_no: str
    part_name: str
    anchor_model: list[float]  # [u, v] in view model mm
    bubble_sheet: list[float]  # [x, y] paper mm


class BomTablePlacement(BaseModel):
    visible: bool = False
    x: float = 232.0  # paper mm from left
    y: float = 14.0   # paper mm from top
    mode: Literal["parts_only", "structured"] = "parts_only"
    rows: list[BomRow] = Field(default_factory=list)


class TitleBlockData(BaseModel):
    title: str = "MACHINED BRACKET"
    drawing_no: str = "DWG-00101"
    material: str = "Aluminum 6061-T6"
    mass: str = "—"
    scale: str = "1:1"
    author: str = "Datum Engineer"
    date: str = "2026-12-20"
    revision: str = "A"
    company: str = "DATUM CAD ENGINEERING"
    notes: str = "UNLESS OTHERWISE SPECIFIED: DIMENSIONS IN MM · ISO 2768-mK"


class DrawingSheet(BaseModel):
    id: str
    name: str
    paper_size: PaperSize = "A3"
    orientation: PaperOrientation = "landscape"
    width_mm: float = 420.0
    height_mm: float = 297.0
    projection_standard: ProjectionStandard = "first_angle"
    title_block: TitleBlockData = Field(default_factory=TitleBlockData)
    views: list[DrawingView] = Field(default_factory=list)
    dimensions: list[DrawingDimension] = Field(default_factory=list)
    center_annotations: list[CenterAnnotation] = Field(default_factory=list)
    notes: list[LeaderNote] = Field(default_factory=list)
    balloons: list[BalloonCallout] = Field(default_factory=list)
    bom_table: BomTablePlacement = Field(default_factory=BomTablePlacement)


class DrawingDocumentResponse(BaseModel):
    drawing_id: str
    name: str
    active_sheet_id: str
    sheets: list[DrawingSheet]
    is_stale: bool = False
    part_revision: str = ""
    assembly_revision: str = ""


# --- Request Schemas ---

class CreateSheetRequest(BaseModel):
    name: Optional[str] = None
    paper_size: PaperSize = "A3"
    orientation: PaperOrientation = "landscape"
    projection_standard: ProjectionStandard = "first_angle"


class UpdateSheetRequest(BaseModel):
    name: Optional[str] = None
    paper_size: Optional[PaperSize] = None
    orientation: Optional[PaperOrientation] = None
    projection_standard: Optional[ProjectionStandard] = None
    title_block: Optional[TitleBlockData] = None
    bom_table: Optional[BomTablePlacement] = None


class CreateBaseViewRequest(BaseModel):
    source: ViewSource = "part"
    orientation: ViewOrientation = "front"
    scale: float = 1.0
    style: ViewStyle = "hidden_lines"
    show_tangent_edges: bool = True
    x: float = 140.0
    y: float = 150.0
    label: Optional[str] = None


class CreateProjectedViewRequest(BaseModel):
    parent_view_id: str
    direction: Literal["right", "left", "top", "bottom", "iso"]
    distance_mm: float = 115.0
    style: Optional[ViewStyle] = None


class CreateSectionViewRequest(BaseModel):
    parent_view_id: str
    label: str = "A"
    x1: float
    y1: float
    x2: float
    y2: float
    flip: bool = False
    x: float
    y: float
    scale: Optional[float] = None
    style: ViewStyle = "no_hidden_lines"


class CreateDetailViewRequest(BaseModel):
    parent_view_id: str
    label: str = "B"
    cx: float
    cy: float
    radius: float = 16.0
    scale: float = 2.0
    x: float
    y: float


class UpdateViewRequest(BaseModel):
    x: Optional[float] = None
    y: Optional[float] = None
    scale: Optional[float] = None
    style: Optional[ViewStyle] = None
    show_tangent_edges: Optional[bool] = None
    label: Optional[str] = None


class CreateDimensionRequest(BaseModel):
    view_id: str
    dim_type: DimType
    p1: list[float]
    p2: list[float]
    p3: Optional[list[float]] = None
    text_offset: list[float] = Field(default_factory=lambda: [0.0, -14.0])
    value: float
    precision: int = 2
    prefix: str = ""
    suffix: str = ""
    tolerance_type: ToleranceType = "none"
    tol_plus: float = 0.05
    tol_minus: float = 0.05
    override_text: str = ""
    inspection: bool = False


class UpdateDimensionRequest(BaseModel):
    text_offset: Optional[list[float]] = None
    precision: Optional[int] = None
    prefix: Optional[str] = None
    suffix: Optional[str] = None
    tolerance_type: Optional[ToleranceType] = None
    tol_plus: Optional[float] = None
    tol_minus: Optional[float] = None
    override_text: Optional[str] = None
    inspection: Optional[bool] = None


class CreateCenterRequest(BaseModel):
    view_id: str
    kind: Literal["centermark", "centerline"]
    p1: list[float]
    p2: Optional[list[float]] = None
    radius: float = 6.0


class CreateNoteRequest(BaseModel):
    view_id: Optional[str] = None
    kind: NoteKind = "note"
    anchor_sheet: list[float]
    elbow_sheet: list[float]
    text: str = "NOTE"
    symbol_code: str = ""


class UpdateNoteRequest(BaseModel):
    anchor_sheet: Optional[list[float]] = None
    elbow_sheet: Optional[list[float]] = None
    text: Optional[str] = None
    symbol_code: Optional[str] = None


class CreateBalloonRequest(BaseModel):
    view_id: str
    component_id: str
    item_no: Optional[str] = None
    part_name: Optional[str] = None
    anchor_model: list[float]
    bubble_sheet: list[float]
