"""Part modeling, feature history, rollback, preview, and Undo/Redo API endpoints."""

from __future__ import annotations

from typing import Any, Optional
from fastapi import APIRouter, HTTPException
from OCP.TopoDS import TopoDS_Shape
from pydantic import BaseModel

from kernel.demo_part import DemoBracketParams
from kernel.measure_engine import measure_entities
from kernel.part_engine import part_engine
from models.geometry import FeaturePreviewResponse, PartResponse
from models.materials import PhysicalPropertiesReport
from models.part_features import (
    FeatureCreateRequest,
    FeaturePreviewRequest,
    FeatureUpdateRequest,
    ISO_METRIC_HOLES,
    RollbackRequest,
    TangentLoopRequest,
    TangentLoopResponse,
)
from models.sketch import GlobalParameter, SketchDocument

router = APIRouter(prefix="/api/parts", tags=["Parts"])


def get_active_occ_shape(body_id: str | None = None) -> TopoDS_Shape:
    return part_engine.get_active_occ_shape(body_id)


def get_part_parameter_values() -> dict[str, float]:
    return part_engine.get_part_parameter_values()


def get_all_parameter_values() -> dict[str, float]:
    return part_engine.get_all_parameter_values()


def get_user_parameters() -> list[GlobalParameter]:
    return list(part_engine.user_parameters)


def set_user_parameters(params: list[GlobalParameter]) -> list[GlobalParameter]:
    return part_engine.update_user_parameters(params)


def list_saved_sketches() -> list[SketchDocument]:
    return list(part_engine.get_response().sketches)


def upsert_sketch(doc: SketchDocument) -> SketchDocument:
    return part_engine.upsert_sketch(doc)


def delete_sketch(sketch_id: str) -> bool:
    return part_engine.delete_sketch(sketch_id)


def get_or_build_demo_part() -> PartResponse:
    return part_engine.get_response()


@router.get("/demo", response_model=PartResponse)
def get_demo_part() -> PartResponse:
    """Return the active OpenCASCADE parametric Part (bodies, features, sketches, work geometry, EOP)."""
    try:
        return part_engine.get_response()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"OpenCASCADE kernel error: {exc}") from exc


@router.post("/demo/rebuild", response_model=PartResponse)
def rebuild_demo_part(params: DemoBracketParams) -> PartResponse:
    """Update model parameters and regenerate the entire parametric feature tree top-down."""
    try:
        return part_engine.update_model_parameters(params.model_dump())
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Parametric rebuild failed: {exc}") from exc


@router.post("/demo/reset", response_model=PartResponse)
def reset_demo_part() -> PartResponse:
    """Reset the active Part back to the default parametric machined bracket."""
    return part_engine.reset_to_default_bracket()


@router.post("/features", response_model=PartResponse)
def create_feature(req: FeatureCreateRequest) -> PartResponse:
    """Insert a new parametric 3D feature or work geometry at the current End-of-Part rollback index."""
    try:
        return part_engine.add_feature(req)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.put("/features/{feature_id}", response_model=PartResponse)
def update_feature(feature_id: str, req: FeatureUpdateRequest) -> PartResponse:
    """Edit parameters, rename, or suppress a feature and regenerate downstream geometry."""
    try:
        return part_engine.update_feature(feature_id, req)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/features/{feature_id}", response_model=PartResponse)
def delete_feature(feature_id: str) -> PartResponse:
    """Delete a feature from the Part history and regenerate."""
    try:
        return part_engine.delete_feature(feature_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/features/{feature_id}/suppress", response_model=PartResponse)
def toggle_suppress_feature(feature_id: str) -> PartResponse:
    """Toggle feature suppression and regenerate."""
    try:
        return part_engine.toggle_suppress(feature_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/rollback", response_model=PartResponse)
def rollback_part(req: RollbackRequest) -> PartResponse:
    """Move the End-of-Part (EOP) rollback bar and regenerate up to that feature index."""
    return part_engine.set_rollback(req.rollback_index)


@router.post("/undo", response_model=PartResponse)
def undo_part() -> PartResponse:
    """Undo the last parametric feature or parameter edit."""
    return part_engine.undo()


@router.post("/redo", response_model=PartResponse)
def redo_part() -> PartResponse:
    """Redo the last undone parametric edit."""
    return part_engine.redo()


@router.post("/preview-feature", response_model=FeaturePreviewResponse)
def preview_feature(req: FeaturePreviewRequest) -> FeaturePreviewResponse:
    """Compute a real-time OpenCASCADE preview solid/work geometry without mutating saved history."""
    return part_engine.preview_feature(req)


@router.post("/tangent-loop", response_model=TangentLoopResponse)
def select_tangent_loop(req: TangentLoopRequest) -> TangentLoopResponse:
    """Expand a seed edge into its G1-tangent connected edge loop."""
    edge_ids = part_engine.find_tangent_loop(req.body_id, req.edge_id, req.angle_tolerance_deg)
    return TangentLoopResponse(edge_ids=edge_ids)


@router.get("/iso-hole-presets")
def get_iso_hole_presets() -> dict:
    return ISO_METRIC_HOLES


@router.get("/physical-properties", response_model=PhysicalPropertiesReport)
def get_physical_properties() -> PhysicalPropertiesReport:
    """Return exact OpenCASCADE Volume, Surface Area, Mass, CoM, Inertia Tensors, Principal Axes & Gyration."""
    return part_engine.get_physical_properties()


class MeasureRequest(BaseModel):
    entity_a: dict[str, Any]
    entity_b: Optional[dict[str, Any]] = None


@router.post("/measure")
def measure_brep(req: MeasureRequest) -> dict:
    """Compute exact OpenCASCADE BRepExtrema_DistShapeShape measurements between 1 or 2 B-Rep entities."""
    try:
        return measure_entities(req.entity_a, req.entity_b)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"B-Rep measure failed: {exc}") from exc
