"""Parametric 2D sketch CRUD, live SciPy solving, OCCT Project Geometry, and Global Parameters API."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from api import parts as parts_api
from kernel.expression_eval import evaluate_expression
from kernel.sketch_projector import project_brep_target_to_sketch
from kernel.sketch_solver import solve_sketch
from models.sketch import (
    GlobalParameter,
    GlobalParametersUpdate,
    ProjectGeometryRequest,
    ProjectGeometryResponse,
    SketchDocument,
    SketchSolveRequest,
    SketchSolveResult,
)

router = APIRouter(prefix="/api/sketches", tags=["Sketches"])


def _merge_parameters(extra: dict[str, float] | None = None) -> dict[str, float]:
    merged = parts_api.get_all_parameter_values()
    if extra:
        merged.update(extra)
    return merged


@router.post("/solve", response_model=SketchSolveResult)
def solve_sketch_endpoint(req: SketchSolveRequest) -> SketchSolveResult:
    """Statelessly solve a 2D sketch using SciPy and return solved entities, DOF, status, and profiles."""
    try:
        param_map = _merge_parameters(req.parameters)
        return solve_sketch(req.entities, req.constraints, param_map)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Sketch solver error: {exc}") from exc


@router.post("/project", response_model=ProjectGeometryResponse)
def project_geometry_endpoint(req: ProjectGeometryRequest) -> ProjectGeometryResponse:
    """Project an active OpenCASCADE 3D B-Rep edge or face onto the active 2D sketch plane."""
    try:
        occ_shape = parts_api.get_active_occ_shape()
        entities, label = project_brep_target_to_sketch(
            occ_shape,
            req.plane,
            req.target_kind,
            req.target_id,
            start_index=len(req.existing_entity_ids) + 1,
        )
        return ProjectGeometryResponse(entities=entities, source_label=label)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Project Geometry error: {exc}") from exc


@router.get("", response_model=list[SketchDocument])
def list_sketches() -> list[SketchDocument]:
    return parts_api.list_saved_sketches()


@router.post("", response_model=SketchDocument)
def save_sketch(doc: SketchDocument) -> SketchDocument:
    """Solve and persist a 2D sketch into the active Part's parametric feature history."""
    solved = solve_sketch(doc.entities, doc.constraints, _merge_parameters())
    updated = doc.model_copy(
        update={
            "entities": solved.entities,
            "constraints": solved.constraints,
            "dof": solved.dof,
            "status": solved.status,
            "entity_status": solved.entity_status,
            "conflicting_constraint_ids": solved.conflicting_constraint_ids,
            "profiles": solved.profiles,
        }
    )
    return parts_api.upsert_sketch(updated)


@router.put("/{sketch_id}", response_model=SketchDocument)
def update_sketch(sketch_id: str, doc: SketchDocument) -> SketchDocument:
    doc_with_id = doc.model_copy(update={"id": sketch_id})
    return save_sketch(doc_with_id)


@router.delete("/{sketch_id}")
def delete_sketch(sketch_id: str) -> dict:
    removed = parts_api.delete_sketch(sketch_id)
    if not removed:
        raise HTTPException(status_code=404, detail=f"Sketch '{sketch_id}' not found")
    return {"deleted": sketch_id}


@router.get("/parameters", response_model=list[GlobalParameter])
def get_user_parameters() -> list[GlobalParameter]:
    return parts_api.get_user_parameters()


@router.put("/parameters", response_model=list[GlobalParameter])
def update_user_parameters(payload: GlobalParametersUpdate) -> list[GlobalParameter]:
    """Update user-defined global parameters (fx table) and regenerate the Part & dependent sketches."""
    try:
        return parts_api.set_user_parameters(payload.parameters)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
