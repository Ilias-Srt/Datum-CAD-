"""Stage 7: Industry-Standard 3D & 2D Importers (STEP, IGES, DXF Sketch, STL/OBJ Visual Reference)."""

from __future__ import annotations

import io
import math
import os
import struct
import tempfile
import uuid
from typing import Any

import cadquery as cq
import ezdxf
from OCP.BRepTools import BRepTools
from OCP.gp import gp_Pnt, gp_Trsf
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.IFSelect import IFSelect_RetDone
from OCP.IGESControl import IGESControl_Reader
from OCP.ShapeFix import ShapeFix_Shape
from OCP.TopoDS import TopoDS_Shape

from kernel.assembly_engine import assembly_engine
from kernel.part_engine import part_engine
from models.part_features import FeatureRecord
from models.sketch import SketchEntity


def _shape_to_brep_text(shape: TopoDS_Shape) -> str:
    with tempfile.TemporaryDirectory() as td:
        bp = os.path.join(td, "shape.brep")
        BRepTools.Write_s(shape, bp)
        with open(bp, "r", encoding="utf-8") as f:
            return f.read()


def read_cad_shape_from_bytes(filename: str, raw_bytes: bytes, scale: float = 1.0) -> tuple[TopoDS_Shape, str]:
    """Read a genuine OpenCASCADE B-Rep solid from .step/.stp or .igs/.iges bytes."""
    ext = os.path.splitext(filename.lower())[1]
    with tempfile.TemporaryDirectory() as td:
        in_path = os.path.join(td, f"import{ext or '.step'}")
        with open(in_path, "wb") as f:
            f.write(raw_bytes)

        if ext in (".igs", ".iges"):
            reader = IGESControl_Reader()
            status = reader.ReadFile(in_path)
            if status != IFSelect_RetDone:
                raise ValueError(f"OpenCASCADE IGESControl_Reader failed to parse '{filename}'.")
            reader.TransferRoots()
            shp = reader.OneShape()
            fmt_label = "IGES"
        elif ext in (".step", ".stp"):
            wp = cq.importers.importStep(in_path)
            shp = wp.val().wrapped
            fmt_label = "STEP"
        else:
            raise ValueError(f"Unsupported CAD B-Rep format '{ext}'. Expected .step, .stp, .igs, or .iges.")

    if shp.IsNull():
        raise ValueError(f"Imported file '{filename}' contained no valid OpenCASCADE geometry.")

    try:
        fixer = ShapeFix_Shape(shp)
        fixer.Perform()
        fixed = fixer.Shape()
        if not fixed.IsNull():
            shp = fixed
    except Exception:
        pass

    if abs(scale - 1.0) > 1e-6:
        trsf = gp_Trsf()
        trsf.SetScale(gp_Pnt(0.0, 0.0, 0.0), scale)
        shp = BRepBuilderAPI_Transform(shp, trsf, True).Shape()

    return shp, fmt_label


def import_cad_to_part(
    filename: str, raw_bytes: bytes, replace_part: bool = False, scale: float = 1.0
):
    """Import STEP/IGES directly into Part Studio as a real editable OpenCASCADE B-Rep BaseFeature."""
    shp, fmt_label = read_cad_shape_from_bytes(filename, raw_bytes, scale=scale)
    brep_text = _shape_to_brep_text(shp)
    stem = os.path.splitext(os.path.basename(filename))[0] or "Imported_Solid"

    part_engine._push_undo()
    if replace_part:
        part_engine.name = f"{stem}.dprt"
        part_engine.features = []
        part_engine.body_materials = {}
        part_engine.body_appearances = {}
        part_engine.face_appearances = {}

    fid = f"base_{uuid.uuid4().hex[:6]}"
    bid = f"body_{fid}"
    feat = FeatureRecord(
        id=fid,
        name=f"BaseFeature ({stem})",
        feature_type="base_feature",
        params={
            "brep_data": brep_text,
            "source_format": fmt_label,
            "source_filename": filename,
            "body_id": bid,
            "body_name": stem,
            "scale": 1.0,
        },
        summary=f"{fmt_label} B-Rep Solid",
    )
    part_engine.features.append(feat)
    part_engine.rollback_index = len(part_engine.features)
    return part_engine.regenerate()


def import_cad_to_assembly(
    filename: str, raw_bytes: bytes, material_id: str = "al_6061_t6", scale: float = 1.0
):
    """Import STEP or IGES directly into Assembly Studio as a new component instance."""
    shp, fmt_label = read_cad_shape_from_bytes(filename, raw_bytes, scale=scale)
    stem = os.path.splitext(os.path.basename(filename))[0] or "Imported_Part"
    pid = f"imp_{uuid.uuid4().hex[:6]}"
    from kernel.materials import material_library
    from models.assembly import ComponentInstance, PartLibraryItem

    mat = material_library.get(material_id)
    item = PartLibraryItem(
        part_id=pid,
        name=stem,
        category="Imported",
        material_id=mat.id,
        material_name=mat.name,
        description=f"Imported {fmt_label} B-Rep ({filename})",
    )
    assembly_engine._library_parts[pid] = (item, shp, None)
    assembly_engine._tess_cache.pop(pid, None)
    idx = len(assembly_engine.components) + 1
    inst = ComponentInstance(
        instance_id=f"inst_{uuid.uuid4().hex[:6]}",
        name=f"{stem}:{idx}",
        part_id=pid,
        parent_group="Imported Components",
        grounded=(len(assembly_engine.components) == 0),
        position=[40.0 * (idx % 3), 0.0, 20.0],
        quaternion=[0.0, 0.0, 0.0, 1.0],
        explode_offset=[0.0, -35.0, 25.0],
        dof=0 if len(assembly_engine.components) == 0 else 6,
        dof_label="Grounded" if len(assembly_engine.components) == 0 else "6 DOF (Free)",
        material_id=mat.id,
        material_name=mat.name,
    )
    assembly_engine.components.append(inst)
    return assembly_engine.solve_and_build_response()


def import_dxf_to_sketch_entities(raw_bytes: bytes, scale: float = 1.0) -> dict[str, Any]:
    """Parse a 2D DXF file via ezdxf into editable SketchEntity objects with scale confirmation."""
    text = raw_bytes.decode("utf-8", errors="replace")
    dxf = ezdxf.read(io.StringIO(text))
    msp = dxf.modelspace()

    entities: list[SketchEntity] = []
    xs: list[float] = []
    ys: list[float] = []

    def _add_pt(x: float, y: float) -> None:
        xs.append(x)
        ys.append(y)

    for ent in msp:
        etype = ent.dxftype()
        eid = f"dxf_{uuid.uuid4().hex[:6]}"
        try:
            if etype == "LINE":
                x1, y1 = float(ent.dxf.start.x) * scale, float(ent.dxf.start.y) * scale
                x2, y2 = float(ent.dxf.end.x) * scale, float(ent.dxf.end.y) * scale
                if math.hypot(x2 - x1, y2 - y1) < 1e-4:
                    continue
                _add_pt(x1, y1)
                _add_pt(x2, y2)
                entities.append(
                    SketchEntity(
                        id=eid, type="line",
                        x1=round(x1, 4), y1=round(y1, 4),
                        x2=round(x2, 4), y2=round(y2, 4),
                    )
                )
            elif etype == "CIRCLE":
                cx, cy = float(ent.dxf.center.x) * scale, float(ent.dxf.center.y) * scale
                r = abs(float(ent.dxf.radius)) * scale
                if r < 1e-4:
                    continue
                _add_pt(cx - r, cy - r)
                _add_pt(cx + r, cy + r)
                entities.append(
                    SketchEntity(
                        id=eid, type="circle",
                        cx=round(cx, 4), cy=round(cy, 4), radius=round(r, 4),
                    )
                )
            elif etype == "ARC":
                cx, cy = float(ent.dxf.center.x) * scale, float(ent.dxf.center.y) * scale
                r = abs(float(ent.dxf.radius)) * scale
                a0 = math.radians(float(ent.dxf.start_angle))
                a1 = math.radians(float(ent.dxf.end_angle))
                x1, y1 = cx + r * math.cos(a0), cy + r * math.sin(a0)
                x2, y2 = cx + r * math.cos(a1), cy + r * math.sin(a1)
                _add_pt(x1, y1)
                _add_pt(x2, y2)
                entities.append(
                    SketchEntity(
                        id=eid, type="arc",
                        cx=round(cx, 4), cy=round(cy, 4), radius=round(r, 4),
                        x1=round(x1, 4), y1=round(y1, 4),
                        x2=round(x2, 4), y2=round(y2, 4),
                        ccw=True,
                    )
                )
            elif etype == "LWPOLYLINE":
                pts = [(float(p[0]) * scale, float(p[1]) * scale) for p in ent.get_points("xy")]
                if len(pts) >= 2:
                    segs = list(zip(pts[:-1], pts[1:]))
                    if ent.closed:
                        segs.append((pts[-1], pts[0]))
                    for (ax, ay), (bx, by) in segs:
                        if math.hypot(bx - ax, by - ay) < 1e-4:
                            continue
                        _add_pt(ax, ay)
                        _add_pt(bx, by)
                        entities.append(
                            SketchEntity(
                                id=f"dxf_{uuid.uuid4().hex[:6]}", type="line",
                                x1=round(ax, 4), y1=round(ay, 4),
                                x2=round(bx, 4), y2=round(by, 4),
                            )
                        )
            elif etype == "SPLINE":
                ctrl = [[round(float(p[0]) * scale, 4), round(float(p[1]) * scale, 4)] for p in ent.control_points]
                if len(ctrl) >= 2:
                    for p in ctrl:
                        _add_pt(p[0], p[1])
                    entities.append(SketchEntity(id=eid, type="spline", points=ctrl))
        except Exception:
            continue

    bbox = [round(min(xs), 3), round(min(ys), 3), round(max(xs), 3), round(max(ys), 3)] if xs else [0, 0, 0, 0]
    return {
        "entity_count": len(entities),
        "entities": [e.model_dump() for e in entities],
        "bbox": bbox,
        "width_mm": round(bbox[2] - bbox[0], 3),
        "height_mm": round(bbox[3] - bbox[1], 3),
    }


def parse_reference_mesh(filename: str, raw_bytes: bytes, scale: float = 1.0) -> dict[str, Any]:
    """Parse STL (Binary or ASCII) or Wavefront OBJ into a visual reference mesh payload."""
    ext = os.path.splitext(filename.lower())[1]
    positions: list[float] = []
    normals: list[float] = []

    if ext == ".stl":
        is_binary = False
        if len(raw_bytes) >= 84:
            tri_count = struct.unpack("<I", raw_bytes[80:84])[0]
            if 84 + tri_count * 50 == len(raw_bytes):
                is_binary = True
        if is_binary:
            tri_count = struct.unpack("<I", raw_bytes[80:84])[0]
            offset = 84
            for _ in range(tri_count):
                vals = struct.unpack_from("<12fH", raw_bytes, offset)
                offset += 50
                nx, ny, nz = vals[0], vals[1], vals[2]
                for k in (3, 6, 9):
                    positions.extend([vals[k] * scale, vals[k + 1] * scale, vals[k + 2] * scale])
                    normals.extend([nx, ny, nz])
        else:
            text = raw_bytes.decode("utf-8", errors="replace")
            cur_n = [0.0, 0.0, 1.0]
            tri_v: list[list[float]] = []
            for line in text.splitlines():
                s = line.strip()
                if s.startswith("facet normal"):
                    parts = s.split()
                    if len(parts) >= 5:
                        cur_n = [float(parts[2]), float(parts[3]), float(parts[4])]
                    tri_v = []
                elif s.startswith("vertex"):
                    parts = s.split()
                    if len(parts) >= 4:
                        tri_v.append([float(parts[1]) * scale, float(parts[2]) * scale, float(parts[3]) * scale])
                elif s.startswith("endfacet") and len(tri_v) == 3:
                    for v in tri_v:
                        positions.extend(v)
                        normals.extend(cur_n)
    elif ext == ".obj":
        v_list: list[list[float]] = []
        text = raw_bytes.decode("utf-8", errors="replace")
        for line in text.splitlines():
            s = line.strip()
            if s.startswith("v "):
                parts = s.split()
                if len(parts) >= 4:
                    v_list.append([float(parts[1]) * scale, float(parts[2]) * scale, float(parts[3]) * scale])
            elif s.startswith("f "):
                parts = s.split()[1:]
                idxs = []
                for tok in parts:
                    vi = int(tok.split("/")[0])
                    idxs.append(vi - 1 if vi > 0 else len(v_list) + vi)
                for k in range(1, len(idxs) - 1):
                    v0, v1, v2 = v_list[idxs[0]], v_list[idxs[k]], v_list[idxs[k + 1]]
                    ux, uy, uz = v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]
                    vx, vy, vz = v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]
                    nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
                    nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
                    nx, ny, nz = nx / nl, ny / nl, nz / nl
                    for v in (v0, v1, v2):
                        positions.extend(v)
                        normals.extend([nx, ny, nz])
    else:
        raise ValueError(f"Unsupported reference mesh format '{ext}'. Expected .stl or .obj.")

    if not positions:
        raise ValueError(f"No triangles found in '{filename}'.")

    xs = positions[0::3]
    ys = positions[1::3]
    zs = positions[2::3]
    bbox_min = [round(min(xs), 3), round(min(ys), 3), round(min(zs), 3)]
    bbox_max = [round(max(xs), 3), round(max(ys), 3), round(max(zs), 3)]
    return {
        "id": f"ref_{uuid.uuid4().hex[:6]}",
        "name": os.path.basename(filename),
        "positions": [round(v, 4) for v in positions],
        "normals": [round(v, 4) for v in normals],
        "triangle_count": len(positions) // 9,
        "bbox_min": bbox_min,
        "bbox_max": bbox_max,
        "scale": scale,
        "visible": True,
    }
