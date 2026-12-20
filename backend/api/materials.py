"""Engineering Material Library & Appearance Override API routes."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from kernel.materials import material_library
from kernel.part_engine import part_engine
from models.geometry import PartResponse
from models.materials import (
    AssignAppearanceRequest,
    AssignMaterialRequest,
    CustomMaterialRequest,
    MaterialLibraryResponse,
    MaterialSpec,
)

router = APIRouter(prefix="/api/materials", tags=["Materials & Appearances"])


@router.get("", response_model=MaterialLibraryResponse)
def get_material_library() -> MaterialLibraryResponse:
    """List all built-in + custom engineering materials and industrial appearance presets."""
    return MaterialLibraryResponse(
        materials=material_library.list_materials(),
        appearance_presets=material_library.list_appearance_presets(),
    )


@router.post("/custom", response_model=MaterialSpec)
def upsert_custom_material(req: CustomMaterialRequest) -> MaterialSpec:
    """Create or update a custom engineering material with density & PBR appearance."""
    spec = material_library.upsert_custom(req)
    # If this material is currently assigned, regenerate so density/visuals refresh immediately
    if part_engine.part_material_id == spec.id or spec.id in part_engine.body_materials.values():
        part_engine.regenerate()
    return spec


@router.delete("/custom/{material_id}")
def delete_custom_material(material_id: str) -> dict:
    removed = material_library.delete_custom(material_id)
    if not removed:
        raise HTTPException(status_code=404, detail=f"Custom material '{material_id}' not found")
    return {"deleted": material_id}


@router.post("/assign", response_model=PartResponse)
def assign_material(req: AssignMaterialRequest) -> PartResponse:
    """Assign an engineering material to the whole Part or to a specific Solid Body."""
    return part_engine.assign_material(req.material_id, req.body_id)


@router.post("/appearance", response_model=PartResponse)
def assign_appearance(req: AssignAppearanceRequest) -> PartResponse:
    """Apply or clear a PBR Appearance Override on a Solid Body or individual B-Rep Face(s)."""
    return part_engine.assign_appearance(req.body_id, req.face_ids, req.appearance)
