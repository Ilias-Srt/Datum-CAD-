"""Stage 5 Assembly workspace API routes: components, STEP import, Smart Joints,
Classic Constraints, Drag/Drive motion, OpenCASCADE Interference, Exploded View & BOM.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import PlainTextResponse

from kernel.assembly_engine import assembly_engine
from models.assembly import (
    AssemblyResponse,
    ComponentPatternRequest,
    CreateRelationRequest,
    DragComponentRequest,
    DriveRelationRequest,
    ExplodeRequest,
    ImportStepTextRequest,
    PlaceComponentRequest,
    UpdateComponentRequest,
    UpdateRelationRequest,
)

router = APIRouter(prefix="/api/assemblies", tags=["Assemblies"])


@router.get("/status")
def assembly_status() -> dict:
    return {
        "module": "assemblies",
        "ready": True,
        "stage": 5,
        "capabilities": [
            "smart_joints_mate_connectors",
            "classic_inventor_constraints",
            "scipy_3d_rigid_body_solver",
            "svd_per_component_dof",
            "interactive_drag_and_drive",
            "occ_interference_check",
            "step_component_import",
            "exploded_view_and_bom_csv",
        ],
    }


@router.get("/active", response_model=AssemblyResponse)
def get_active_assembly() -> AssemblyResponse:
    return assembly_engine.solve_and_build_response()


@router.post("/reset", response_model=AssemblyResponse)
def reset_assembly() -> AssemblyResponse:
    return assembly_engine.reset_demo_assembly()


@router.post("/components", response_model=AssemblyResponse)
def place_component(req: PlaceComponentRequest) -> AssemblyResponse:
    try:
        return assembly_engine.place_component(req)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/components/import-step", response_model=AssemblyResponse)
def import_step_component(req: ImportStepTextRequest) -> AssemblyResponse:
    try:
        return assembly_engine.import_step_component(req.filename, req.content, req.material_id)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"STEP import failed: {exc}") from exc


@router.put("/components/{instance_id}", response_model=AssemblyResponse)
def update_component(instance_id: str, req: UpdateComponentRequest) -> AssemblyResponse:
    try:
        return assembly_engine.update_component(instance_id, req)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/components/{instance_id}/duplicate", response_model=AssemblyResponse)
def duplicate_component(instance_id: str) -> AssemblyResponse:
    try:
        return assembly_engine.duplicate_component(instance_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/components/{instance_id}", response_model=AssemblyResponse)
def delete_component(instance_id: str) -> AssemblyResponse:
    return assembly_engine.delete_component(instance_id)


@router.post("/components/pattern", response_model=AssemblyResponse)
def pattern_component(req: ComponentPatternRequest) -> AssemblyResponse:
    try:
        return assembly_engine.pattern_component(req)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/relations", response_model=AssemblyResponse)
def create_relation(req: CreateRelationRequest) -> AssemblyResponse:
    return assembly_engine.add_relation(req)


@router.put("/relations/{relation_id}", response_model=AssemblyResponse)
def update_relation(relation_id: str, req: UpdateRelationRequest) -> AssemblyResponse:
    try:
        return assembly_engine.update_relation(relation_id, req)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/relations/{relation_id}", response_model=AssemblyResponse)
def delete_relation(relation_id: str) -> AssemblyResponse:
    return assembly_engine.delete_relation(relation_id)


@router.post("/drag", response_model=AssemblyResponse)
def drag_component(req: DragComponentRequest) -> AssemblyResponse:
    return assembly_engine.drag_component(req.instance_id, req.target_position, req.target_quaternion)


@router.post("/drive", response_model=AssemblyResponse)
def drive_relation(req: DriveRelationRequest) -> AssemblyResponse:
    try:
        return assembly_engine.drive_relation(req.relation_id, req.value)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


class DriveTrajectoryRequest(DriveRelationRequest):
    start: float = 0.0
    end: float = 360.0
    steps: int = 72
    value: float = 0.0


@router.post("/drive-trajectory")
def drive_relation_trajectory(req: DriveTrajectoryRequest) -> dict:
    try:
        return assembly_engine.drive_relation_trajectory(
            req.relation_id, req.start, req.end, req.steps
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/drive-poses")
def drive_relation_poses(req: DriveRelationRequest) -> dict:
    try:
        return assembly_engine.drive_relation_poses(req.relation_id, req.value)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/drag-poses")
def drag_component_poses(req: DragComponentRequest) -> dict:
    return assembly_engine.drag_component_poses(
        req.instance_id, req.target_position, req.target_quaternion
    )


@router.post("/interference", response_model=AssemblyResponse)
def run_interference_check() -> AssemblyResponse:
    return assembly_engine.check_interferences()


@router.post("/explode", response_model=AssemblyResponse)
def set_explode_view(req: ExplodeRequest) -> AssemblyResponse:
    return assembly_engine.set_explode(req.explode_factor)


@router.get("/bom.csv", response_class=PlainTextResponse)
def export_bom_csv(mode: str = Query(default="parts_only", pattern="^(parts_only|structured)$")) -> PlainTextResponse:
    csv_text = assembly_engine.export_bom_csv(mode)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="datum_cad_bom_{mode}.csv"'},
    )
