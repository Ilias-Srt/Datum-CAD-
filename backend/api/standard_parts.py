"""Stage 8: Built-In Standard Parts Generator (Content Center) REST API."""

from __future__ import annotations

import uuid
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from kernel.assembly_engine import assembly_engine
from kernel.importers import _shape_to_brep_text
from kernel.materials import material_library
from kernel.part_engine import part_engine
from kernel.standard_parts import (
    generate_ball_bearing,
    generate_involute_spur_gear,
    generate_iso_fastener,
    generate_tslot_extrusion,
    list_standard_parts_catalog,
)
from models.assembly import ComponentInstance, PartLibraryItem
from models.part_features import FeatureRecord

router = APIRouter(prefix="/api/standard-parts", tags=["Standard Parts"])


class InsertStandardPartRequest(BaseModel):
    category: Literal["fastener", "bearing", "gear", "extrusion"]
    target: Literal["part", "assembly"] = "part"
    replace_part: bool = False
    # Fastener params
    fastener_kind: Literal["hex_bolt", "shcs", "hex_nut", "flat_washer"] = "shcs"
    fastener_size: str = "M8"
    fastener_length: float = 25.0
    # Bearing params
    bearing_series: str = "608"
    bearing_id: Optional[float] = None
    bearing_od: Optional[float] = None
    bearing_width: Optional[float] = None
    # Gear params
    gear_module: float = 2.0
    gear_teeth: int = 18
    gear_pressure_angle: float = 20.0
    gear_face_width: float = 12.0
    gear_bore: float = 10.0
    # Extrusion params
    extrusion_profile: Literal["2020", "2040", "3030", "4040"] = "2020"
    extrusion_length: float = 150.0


@router.get("/catalog")
def get_catalog() -> dict:
    return list_standard_parts_catalog()


@router.post("/insert")
def insert_standard_part(req: InsertStandardPartRequest) -> dict:
    try:
        if req.category == "fastener":
            shp, name, mat_id = generate_iso_fastener(
                req.fastener_kind, req.fastener_size, req.fastener_length
            )
        elif req.category == "bearing":
            shp, name, mat_id = generate_ball_bearing(
                req.bearing_series, req.bearing_id, req.bearing_od, req.bearing_width
            )
        elif req.category == "gear":
            shp, name, mat_id = generate_involute_spur_gear(
                req.gear_module,
                req.gear_teeth,
                req.gear_pressure_angle,
                req.gear_face_width,
                req.gear_bore,
            )
        else:
            shp, name, mat_id = generate_tslot_extrusion(req.extrusion_profile, req.extrusion_length)

        mat = material_library.get(mat_id)

        if req.target == "assembly":
            pid = f"std_{uuid.uuid4().hex[:6]}"
            item = PartLibraryItem(
                part_id=pid,
                name=name,
                category="Standard Parts",
                material_id=mat.id,
                material_name=mat.name,
                description=f"Parametric Content Center {req.category}: {name}",
            )
            assembly_engine._library_parts[pid] = (item, shp, None)
            assembly_engine._tess_cache.pop(pid, None)
            idx = len(assembly_engine.components) + 1
            inst = ComponentInstance(
                instance_id=f"inst_{uuid.uuid4().hex[:6]}",
                name=f"{name}:{idx}",
                part_id=pid,
                parent_group="Standard Parts",
                grounded=(len(assembly_engine.components) == 0),
                position=[35.0 * (idx % 4), -25.0, 20.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, -35.0, 30.0],
                dof=0 if len(assembly_engine.components) == 0 else 6,
                dof_label="Grounded" if len(assembly_engine.components) == 0 else "6 DOF (Free)",
                material_id=mat.id,
                material_name=mat.name,
            )
            assembly_engine.components.append(inst)
            asm = assembly_engine.solve_and_build_response()
            return {"target": "assembly", "name": name, "assembly": asm.model_dump()}

        # Insert into Part Studio as genuine OpenCASCADE B-Rep BaseFeature
        part_engine._push_undo()
        if req.replace_part:
            part_engine.name = f"{name.replace(' ', '_')}.dprt"
            part_engine.part_material_id = mat.id
            part_engine.features = []
            part_engine.body_materials = {}
            part_engine.body_appearances = {}
            part_engine.face_appearances = {}

        fid = f"std_{uuid.uuid4().hex[:6]}"
        bid = f"body_{fid}"
        part_engine.features.append(
            FeatureRecord(
                id=fid,
                name=name,
                feature_type="base_feature",
                params={
                    "brep_data": _shape_to_brep_text(shp),
                    "source_format": "Content Center",
                    "body_id": bid,
                    "body_name": name,
                    "scale": 1.0,
                },
                summary=f"Standard {req.category.capitalize()} ({mat.name})",
            )
        )
        part_engine.body_materials[bid] = mat.id
        part_engine.rollback_index = len(part_engine.features)
        part = part_engine.regenerate()
        return {"target": "part", "name": name, "part": part.model_dump()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Standard part generation failed: {exc}") from exc
