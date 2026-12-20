"""Native `.datum` Project Archive (Portable ZIP) & Local Workspace Auto-Save / Recovery."""

from __future__ import annotations

import io
import json
import os
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from OCP.BRep import BRep_Builder
from OCP.BRepTools import BRepTools
from OCP.TopoDS import TopoDS_Shape

from kernel.assembly_engine import assembly_engine
from kernel.drawing_engine import drawing_engine
from kernel.exporters import export_drawing_svg_bytes
from kernel.materials import material_library
from kernel.part_engine import part_engine
from models.assembly import AssemblyRelation, ComponentInstance, PartLibraryItem
from models.drawing import DrawingSheet
from models.geometry import PartParameter
from models.materials import MaterialSpec, PbrAppearance
from models.part_features import FeatureRecord
from models.sketch import GlobalParameter

AUTOSAVE_PATH = Path(__file__).resolve().parent.parent / ".datum_autosave.datum"


def _shape_to_brep(shape: TopoDS_Shape) -> str:
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "s.brep")
        BRepTools.Write_s(shape, p)
        with open(p, "r", encoding="utf-8") as f:
            return f.read()


def _brep_to_shape(brep_str: str) -> TopoDS_Shape:
    shp = TopoDS_Shape()
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "s.brep")
        with open(p, "w", encoding="utf-8") as f:
            f.write(brep_str)
        BRepTools.Read_s(shp, p, BRep_Builder())
    return shp


def get_project_summary() -> dict[str, Any]:
    part_resp = part_engine.get_response()
    asm_count = len(assembly_engine.components)
    sheet_count = len(drawing_engine.sheets) if drawing_engine._initialized else 2
    autosave_info = None
    if AUTOSAVE_PATH.is_file():
        st = AUTOSAVE_PATH.stat()
        autosave_info = {
            "exists": True,
            "size_bytes": st.st_size,
            "saved_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        }
    return {
        "project_name": part_resp.name.replace(".dprt", ""),
        "part_name": part_resp.name,
        "assembly_name": assembly_engine.name,
        "drawing_name": drawing_engine.name,
        "feature_count": len(part_engine.features),
        "body_count": len(part_resp.bodies),
        "component_count": asm_count,
        "sheet_count": sheet_count,
        "custom_material_count": len(material_library._custom),
        "autosave": autosave_info,
    }


def serialize_project_datum(project_name: str | None = None) -> bytes:
    """Bundle the entire Datum CAD workspace (Part, Assembly, Drawings, Materials, Thumbnail) into a .datum ZIP."""
    part_resp = part_engine.get_response()
    pname = project_name or part_resp.name.replace(".dprt", "")

    part_payload = {
        "part_id": part_engine.part_id,
        "name": part_engine.name,
        "part_material_id": part_engine.part_material_id,
        "rollback_index": part_engine.rollback_index,
        "parameters": [p.model_dump() for p in part_engine.parameters],
        "user_parameters": [p.model_dump() for p in part_engine.user_parameters],
        "features": [f.model_dump() for f in part_engine.features],
        "body_materials": dict(part_engine.body_materials),
        "body_appearances": {k: v.model_dump() for k, v in part_engine.body_appearances.items()},
        "face_appearances": {k: v.model_dump() for k, v in part_engine.face_appearances.items()},
    }

    imported_meta: list[dict[str, Any]] = []
    imported_breps: dict[str, str] = {}
    for pid, (item, shp, _app) in assembly_engine._library_parts.items():
        if item.category == "Imported":
            imported_meta.append(item.model_dump())
            imported_breps[pid] = _shape_to_brep(shp)

    assembly_payload = {
        "assembly_id": assembly_engine.assembly_id,
        "name": assembly_engine.name,
        "explode_factor": assembly_engine.explode_factor,
        "components": [c.model_dump() for c in assembly_engine.components],
        "relations": [r.model_dump() for r in assembly_engine.relations],
        "imported_parts": imported_meta,
    }

    drawings_payload = None
    if drawing_engine._initialized:
        drawings_payload = {
            "drawing_id": drawing_engine.drawing_id,
            "name": drawing_engine.name,
            "active_sheet_id": drawing_engine.active_sheet_id,
            "sheets": [s.model_dump() for s in drawing_engine.sheets],
        }

    custom_mats = [m.model_dump() for m in material_library._custom.values()]

    manifest = {
        "format": "datum-cad-project",
        "version": "1.0",
        "project_name": pname,
        "saved_at": datetime.now(timezone.utc).isoformat(),
        "stats": {
            "features": len(part_engine.features),
            "components": len(assembly_engine.components),
            "sheets": len(drawing_engine.sheets) if drawing_engine._initialized else 0,
            "custom_materials": len(custom_mats),
        },
    }

    # Lightweight SVG preview thumbnail
    try:
        thumb_svg = (
            export_drawing_svg_bytes(drawing_engine.active_sheet_id)
            if drawing_engine._initialized
            else b'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140"><rect width="200" height="140" fill="#f8fafc"/><text x="100" y="75" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#1e293b">Datum CAD Project</text></svg>'
        )
    except Exception:
        thumb_svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140"/>'

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        zf.writestr("part.json", json.dumps(part_payload))
        zf.writestr("assembly.json", json.dumps(assembly_payload))
        if drawings_payload is not None:
            zf.writestr("drawings.json", json.dumps(drawings_payload))
        zf.writestr("custom_materials.json", json.dumps(custom_mats, indent=2))
        for pid, brep in imported_breps.items():
            zf.writestr(f"imported_parts/{pid}.brep", brep)
        zf.writestr("thumbnail.svg", thumb_svg)
    return buf.getvalue()


def load_project_datum(raw_bytes: bytes) -> dict[str, Any]:
    """Restore an entire Datum CAD workspace cleanly from a `.datum` ZIP archive."""
    buf = io.BytesIO(raw_bytes)
    with zipfile.ZipFile(buf, "r") as zf:
        names = set(zf.namelist())
        if "manifest.json" not in names or "part.json" not in names:
            raise ValueError("Invalid .datum project archive (missing manifest.json or part.json).")

        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))

        # 1. Custom Materials
        material_library._custom.clear()
        if "custom_materials.json" in names:
            for mdata in json.loads(zf.read("custom_materials.json").decode("utf-8")):
                mspec = MaterialSpec(**mdata)
                material_library._custom[mspec.id] = mspec

        # 2. Part Studio
        pdata = json.loads(zf.read("part.json").decode("utf-8"))
        part_engine.part_id = pdata.get("part_id", "part_loaded")
        part_engine.name = pdata.get("name", "Loaded_Part.dprt")
        part_engine.part_material_id = pdata.get("part_material_id", "al_6061_t6")
        part_engine.parameters = [PartParameter(**p) for p in pdata.get("parameters", [])]
        part_engine.user_parameters = [GlobalParameter(**p) for p in pdata.get("user_parameters", [])]
        part_engine.features = [FeatureRecord(**f) for f in pdata.get("features", [])]
        part_engine.rollback_index = int(pdata.get("rollback_index", len(part_engine.features)))
        part_engine.body_materials = dict(pdata.get("body_materials", {}))
        part_engine.body_appearances = {
            k: PbrAppearance(**v) for k, v in pdata.get("body_appearances", {}).items()
        }
        part_engine.face_appearances = {
            k: PbrAppearance(**v) for k, v in pdata.get("face_appearances", {}).items()
        }
        part_engine._undo_stack.clear()
        part_engine._redo_stack.clear()
        part_engine.regenerate()

        # 3. Assembly Studio
        if "assembly.json" in names:
            adata = json.loads(zf.read("assembly.json").decode("utf-8"))
            assembly_engine.assembly_id = adata.get("assembly_id", "asm_loaded")
            assembly_engine.name = adata.get("name", "Loaded_Assembly.dasm")
            assembly_engine.explode_factor = float(adata.get("explode_factor", 0.0))
            # Remove previously imported custom parts before restoring
            for pid in [k for k, (it, _, _) in assembly_engine._library_parts.items() if it.category == "Imported"]:
                assembly_engine._library_parts.pop(pid, None)
            assembly_engine._tess_cache.clear()
            for item_d in adata.get("imported_parts", []):
                item = PartLibraryItem(**item_d)
                bpath = f"imported_parts/{item.part_id}.brep"
                if bpath in names:
                    shp = _brep_to_shape(zf.read(bpath).decode("utf-8"))
                    assembly_engine._library_parts[item.part_id] = (item, shp, None)
            assembly_engine.components = [ComponentInstance(**c) for c in adata.get("components", [])]
            assembly_engine.relations = [AssemblyRelation(**r) for r in adata.get("relations", [])]
            assembly_engine.interferences = []
            assembly_engine.solve_and_build_response()

        # 4. Drawings Studio
        if "drawings.json" in names:
            ddata = json.loads(zf.read("drawings.json").decode("utf-8"))
            drawing_engine.drawing_id = ddata.get("drawing_id", "dwg_loaded")
            drawing_engine.name = ddata.get("name", "Loaded_Drawings.ddwg")
            drawing_engine.active_sheet_id = ddata.get("active_sheet_id", "sheet_1")
            drawing_engine.sheets = [DrawingSheet(**s) for s in ddata.get("sheets", [])]
            drawing_engine._initialized = True
        else:
            drawing_engine._initialized = False

    return {
        "status": "loaded",
        "manifest": manifest,
        "summary": get_project_summary(),
    }


def save_local_autosave() -> dict[str, Any]:
    raw = serialize_project_datum()
    AUTOSAVE_PATH.write_bytes(raw)
    return {
        "status": "autosaved",
        "size_bytes": len(raw),
        "saved_at": datetime.now(timezone.utc).isoformat(),
    }


def recover_local_autosave() -> dict[str, Any]:
    if not AUTOSAVE_PATH.is_file():
        raise FileNotFoundError("No local auto-save backup found.")
    return load_project_datum(AUTOSAVE_PATH.read_bytes())


def create_new_blank_project(name: str = "New_Part") -> dict[str, Any]:
    """Reset workspace to a clean blank project ready to sketch or import STEP/IGES."""
    safe = name.strip() or "New_Part"
    part_engine._push_undo()
    part_engine.part_id = "part_new"
    part_engine.name = f"{safe}.dprt"
    part_engine.part_material_id = "al_6061_t6"
    part_engine.features = []
    part_engine.rollback_index = 0
    part_engine.body_materials = {}
    part_engine.body_appearances = {}
    part_engine.face_appearances = {}
    part_engine.regenerate()

    assembly_engine.name = f"{safe}_Assembly.dasm"
    assembly_engine.components = []
    assembly_engine.relations = []
    assembly_engine.interferences = []
    assembly_engine.explode_factor = 0.0

    drawing_engine._initialized = False
    return {"status": "created", "summary": get_project_summary()}


def reset_to_demo_project() -> dict[str, Any]:
    """Restore the full default Machined Bracket Part, Pivot Assembly & 2-Sheet Drawing."""
    part_engine.reset_to_default_bracket()
    assembly_engine.reset_demo_assembly()
    drawing_engine._initialized = False
    return {"status": "reset", "summary": get_project_summary()}
