"""Stage 7: Industry-Standard Import/Export & Native `.datum` Project Persistence API."""

from __future__ import annotations

import base64
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

from kernel.exporters import (
    export_3mf_bytes,
    export_drawing_dxf_bytes,
    export_drawing_pdf_bytes,
    export_drawing_svg_bytes,
    export_glb_bytes,
    export_iges_bytes,
    export_obj_bytes,
    export_planar_face_bytes,
    export_sketch_profile_bytes,
    export_step_bytes,
    export_stl_bytes,
)
from kernel.importers import (
    import_cad_to_assembly,
    import_cad_to_part,
    import_dxf_to_sketch_entities,
    parse_reference_mesh,
)
from kernel.project_store import (
    create_new_blank_project,
    get_project_summary,
    load_project_datum,
    recover_local_autosave,
    reset_to_demo_project,
    save_local_autosave,
    serialize_project_datum,
)

router = APIRouter(prefix="/api/io", tags=["CAD I/O"])


class FileUploadBase64Request(BaseModel):
    filename: str
    content_base64: str
    scale: float = 1.0
    replace_part: bool = False
    target: Literal["part", "assembly"] = "part"
    material_id: str = "al_6061_t6"


class NewProjectRequest(BaseModel):
    name: str = "New_Project"


@router.get("/formats")
def supported_formats() -> dict:
    return {
        "module": "io",
        "stage": 7,
        "import_formats": [
            "STEP (.step, .stp)",
            "IGES (.igs, .iges)",
            "DXF 2D Sketch (.dxf)",
            "STL / OBJ Reference Mesh (.stl, .obj)",
            "Datum Native Project (.datum)",
        ],
        "export_formats": [
            "STEP (.step)",
            "IGES (.iges)",
            "STL Binary/ASCII (.stl)",
            "3MF (.3mf)",
            "OBJ (.obj)",
            "glTF Binary (.glb)",
            "Drawing Vector PDF (.pdf)",
            "Drawing Layered DXF (.dxf)",
            "Drawing SVG (.svg)",
            "Laser/CNC Sketch or Face DXF/SVG",
            "Datum Native Project (.datum)",
        ],
    }


# =====================================================================
# 1. 3D CAD & MESH EXPORTS
# =====================================================================

@router.get("/export/3d")
def export_3d_model(
    format: Literal["step", "iges", "stl", "3mf", "obj", "glb"] = Query("step"),
    scope: Literal["part", "assembly"] = Query("part"),
    preset: Literal["draft", "standard", "fine", "ultra_fine"] = Query("standard"),
    binary: bool = Query(True),
    linear_deflection: Optional[float] = Query(None),
    angular_deflection: Optional[float] = Query(None),
) -> Response:
    try:
        base_name = "Datum_Part" if scope == "part" else "Datum_Assembly"
        if format == "step":
            data = export_step_bytes(scope)
            media, ext = "application/step", "step"
        elif format == "iges":
            data = export_iges_bytes(scope)
            media, ext = "model/iges", "iges"
        elif format == "stl":
            data = export_stl_bytes(scope, binary=binary, preset=preset, linear_deflection=linear_deflection, angular_deflection=angular_deflection)
            media, ext = "model/stl", "stl"
        elif format == "3mf":
            data = export_3mf_bytes(scope, preset=preset, linear_deflection=linear_deflection, angular_deflection=angular_deflection)
            media, ext = "model/3mf", "3mf"
        elif format == "obj":
            data = export_obj_bytes(scope, preset=preset, linear_deflection=linear_deflection, angular_deflection=angular_deflection)
            media, ext = "text/plain", "obj"
        else:
            data = export_glb_bytes(scope, preset=preset, linear_deflection=linear_deflection, angular_deflection=angular_deflection)
            media, ext = "model/gltf-binary", "glb"

        return Response(
            content=data,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{base_name}.{ext}"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"3D export ({format}) failed: {exc}") from exc


# =====================================================================
# 2. 2D DRAWING & LASER / CNC FLAT-PROFILE EXPORTS
# =====================================================================

@router.get("/export/drawing")
def export_drawing(
    format: Literal["pdf", "dxf", "svg"] = Query("pdf"),
    sheet_id: Optional[str] = Query(None),
) -> Response:
    try:
        if format == "pdf":
            data = export_drawing_pdf_bytes(sheet_id)
            media, ext = "application/pdf", "pdf"
        elif format == "dxf":
            data = export_drawing_dxf_bytes(sheet_id)
            media, ext = "application/dxf", "dxf"
        else:
            data = export_drawing_svg_bytes(sheet_id)
            media, ext = "image/svg+xml", "svg"

        fname = f"Datum_Drawing_{sheet_id or 'AllSheets'}.{ext}"
        return Response(
            content=data,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{fname}"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Drawing export ({format}) failed: {exc}") from exc


@router.get("/export/sketch/{sketch_id}")
def export_sketch_flat(
    sketch_id: str,
    format: Literal["dxf", "svg"] = Query("dxf"),
) -> Response:
    try:
        data = export_sketch_profile_bytes(sketch_id, fmt=format)
        media = "application/dxf" if format == "dxf" else "image/svg+xml"
        return Response(
            content=data,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{sketch_id}_LaserCNC.{format}"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/export/face/{body_id}/{face_id}")
def export_face_flat(
    body_id: str,
    face_id: str,
    format: Literal["dxf", "svg"] = Query("dxf"),
) -> Response:
    try:
        data = export_planar_face_bytes(body_id, face_id, fmt=format)
        media = "application/dxf" if format == "dxf" else "image/svg+xml"
        return Response(
            content=data,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{body_id}_{face_id}_Flat.{format}"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# =====================================================================
# 3. 3D & 2D IMPORTS (STEP/IGES, DXF SKETCH, STL/OBJ REFERENCE MESH)
# =====================================================================

@router.post("/import/cad")
def import_cad_file(req: FileUploadBase64Request) -> dict:
    try:
        raw = base64.b64decode(req.content_base64)
        if req.target == "assembly":
            asm = import_cad_to_assembly(req.filename, raw, material_id=req.material_id, scale=req.scale)
            return {"target": "assembly", "assembly": asm.model_dump()}
        part = import_cad_to_part(req.filename, raw, replace_part=req.replace_part, scale=req.scale)
        return {"target": "part", "part": part.model_dump()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"CAD import failed: {exc}") from exc


@router.post("/import/dxf-sketch")
def import_dxf_sketch(req: FileUploadBase64Request) -> dict:
    try:
        raw = base64.b64decode(req.content_base64)
        return import_dxf_to_sketch_entities(raw, scale=req.scale)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"DXF sketch import failed: {exc}") from exc


@router.post("/import/mesh-reference")
def import_mesh_ref(req: FileUploadBase64Request) -> dict:
    try:
        raw = base64.b64decode(req.content_base64)
        return parse_reference_mesh(req.filename, raw, scale=req.scale)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Reference mesh import failed: {exc}") from exc


# =====================================================================
# 4. NATIVE `.datum` PROJECT ARCHIVE & AUTO-SAVE / RECOVERY
# =====================================================================

@router.get("/project/status")
def project_status() -> dict:
    return get_project_summary()


@router.get("/project/save")
def save_datum_project(name: Optional[str] = Query(None)) -> Response:
    try:
        data = serialize_project_datum(project_name=name)
        safe = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in (name or "Datum_Project"))
        return Response(
            content=data,
            media_type="application/octet-stream",
            headers={"Content-Disposition": f'attachment; filename="{safe}.datum"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Project save failed: {exc}") from exc


@router.post("/project/open")
def open_datum_project(req: FileUploadBase64Request) -> dict:
    try:
        raw = base64.b64decode(req.content_base64)
        return load_project_datum(raw)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Project open failed: {exc}") from exc


@router.post("/project/autosave")
def autosave_project() -> dict:
    try:
        return save_local_autosave()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/project/recover")
def recover_project() -> dict:
    try:
        return recover_local_autosave()
    except Exception as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/project/new")
def new_project(req: NewProjectRequest) -> dict:
    return create_new_blank_project(req.name)


@router.post("/project/reset")
def reset_project() -> dict:
    return reset_to_demo_project()


@router.post("/project/load-slider-crank")
def load_showcase_slider_crank() -> dict:
    """Load the 4-part parametric Slider-Crank Mechanism showcase (Parts, Smart-Joint Assembly & 2D Drawing)."""
    from kernel.demo_slider_crank import load_slider_crank_demo

    try:
        return load_slider_crank_demo()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Slider-Crank demo failed: {exc}") from exc
