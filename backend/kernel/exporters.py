"""Stage 7: Industry-Standard 3D CAD, Mesh, 2D Drawing (PDF/DXF/SVG), and Laser/CNC Exporters.

All 3D exports operate on genuine OpenCASCADE B-Rep solids from part_engine and assembly_engine.
All 2D drawing exports operate on genuine OpenCASCADE HLR vector geometry from drawing_engine.
"""

from __future__ import annotations

import io
import json
import math
import os
import struct
import tempfile
import zipfile
from typing import Literal, Optional
from xml.sax.saxutils import escape as xml_escape

import cadquery as cq
import ezdxf
import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.GCPnts import GCPnts_UniformDeflection
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Line, GeomAbs_Plane
from OCP.IGESControl import IGESControl_Controller, IGESControl_Writer
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape
from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm as RL_MM
from reportlab.pdfgen import canvas as rl_canvas

from kernel.assembly_engine import _transform_occ_shape, assembly_engine
from kernel.drawing_engine import drawing_engine
from kernel.materials import material_library
from kernel.part_engine import part_engine
from kernel.topo_matcher import get_indexed_faces
from models.drawing import DrawingDimension, DrawingSheet, DrawingView

STL_PRESETS: dict[str, tuple[float, float]] = {
    "draft": (0.45, 0.50),
    "standard": (0.12, 0.25),
    "fine": (0.04, 0.12),
    "ultra_fine": (0.015, 0.06),
}


def _hex_to_rgb01(hex_color: str) -> tuple[float, float, float]:
    hx = (hex_color or "#94a3b8").lstrip("#")
    if len(hx) != 6:
        return (0.65, 0.68, 0.72)
    return (int(hx[0:2], 16) / 255.0, int(hx[2:4], 16) / 255.0, int(hx[4:6], 16) / 255.0)


def _collect_export_items(
    scope: Literal["part", "assembly"]
) -> list[tuple[str, TopoDS_Shape, str, float, float, float]]:
    """Return list of (name, world_occ_shape, hex_color, metalness, roughness, opacity)."""
    items: list[tuple[str, TopoDS_Shape, str, float, float, float]] = []
    if scope == "part":
        resp = part_engine.get_response()
        part_mat = material_library.get(resp.material_id)
        for body in resp.bodies:
            shp = part_engine.get_active_occ_shape(body.body_id)
            app = body.appearance or part_mat.appearance
            items.append((body.name, shp, app.color, app.metalness, app.roughness, app.opacity))
        return items

    assembly_engine.solve_and_build_response()
    explode = assembly_engine.explode_factor
    for c in assembly_engine.components:
        if c.suppressed or not c.visible:
            continue
        shape, item, custom_app = assembly_engine._get_part_shape_and_meta(c.part_id)
        pos = [
            c.position[0] + explode * c.explode_offset[0],
            c.position[1] + explode * c.explode_offset[1],
            c.position[2] + explode * c.explode_offset[2],
        ]
        w_shape = _transform_occ_shape(shape, pos, c.quaternion)
        mat = material_library.get(c.material_id or item.material_id)
        app = custom_app or mat.appearance
        items.append((c.name, w_shape, app.color, app.metalness, app.roughness, app.opacity))
    return items


def _triangulate_shape(
    shape: TopoDS_Shape, linear_deflection: float, angular_deflection: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Tessellate an OCCT shape into (positions [N,3] float32, normals [N,3] float32, indices [M,3] uint32)."""
    BRepMesh_IncrementalMesh(shape, linear_deflection, False, angular_deflection, True)
    verts: list[list[float]] = []
    norms: list[list[float]] = []
    tris: list[list[int]] = []

    exp = TopExp_Explorer(shape, TopAbs_FACE)
    while exp.More():
        face = TopoDS.Face_s(exp.Current())
        exp.Next()
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(face, loc)
        if tri is None:
            continue
        trsf = loc.Transformation()
        rev = face.Orientation() == TopAbs_REVERSED
        n_nodes = tri.NbNodes()
        face_pts = np.empty((n_nodes, 3), dtype=np.float64)
        for i in range(1, n_nodes + 1):
            p = tri.Node(i).Transformed(trsf)
            face_pts[i - 1] = [p.X(), p.Y(), p.Z()]

        for t_idx in range(1, tri.NbTriangles() + 1):
            t = tri.Triangle(t_idx)
            i1, i2, i3 = t.Get()
            if rev:
                i2, i3 = i3, i2
            p1, p2, p3 = face_pts[i1 - 1], face_pts[i2 - 1], face_pts[i3 - 1]
            n = np.cross(p2 - p1, p3 - p1)
            nl = float(np.linalg.norm(n))
            if nl < 1e-10:
                continue
            n /= nl
            base = len(verts)
            verts.extend([p1.tolist(), p2.tolist(), p3.tolist()])
            norms.extend([n.tolist(), n.tolist(), n.tolist()])
            tris.append([base, base + 1, base + 2])

    if not verts:
        return (
            np.zeros((0, 3), dtype=np.float32),
            np.zeros((0, 3), dtype=np.float32),
            np.zeros((0, 3), dtype=np.uint32),
        )
    return (
        np.asarray(verts, dtype=np.float32),
        np.asarray(norms, dtype=np.float32),
        np.asarray(tris, dtype=np.uint32),
    )


def _resolve_deflection(
    preset: str = "standard",
    linear_deflection: Optional[float] = None,
    angular_deflection: Optional[float] = None,
) -> tuple[float, float]:
    lin, ang = STL_PRESETS.get(preset, STL_PRESETS["standard"])
    if linear_deflection is not None and linear_deflection > 0:
        lin = max(0.005, min(2.0, float(linear_deflection)))
    if angular_deflection is not None and angular_deflection > 0:
        ang = max(0.02, min(1.5, float(angular_deflection)))
    return lin, ang


# =====================================================================
# 1. 3D CAD & MESH EXPORTERS (STEP, IGES, STL, 3MF, OBJ, GLB)
# =====================================================================

def export_step_bytes(scope: Literal["part", "assembly"] = "part") -> bytes:
    """Export real OpenCASCADE AP214 STEP preserving assembly transforms, names & colors."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")

    asm = cq.Assembly(name=part_engine.name if scope == "part" else assembly_engine.name)
    for idx, (name, shp, hex_col, _m, _r, opacity) in enumerate(items):
        r, g, b = _hex_to_rgb01(hex_col)
        safe_name = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in name) or f"Body_{idx}"
        asm.add(cq.Shape.cast(shp), name=f"{safe_name}_{idx}", color=cq.Color(r, g, b, opacity))

    with tempfile.TemporaryDirectory() as td:
        out_path = os.path.join(td, "export.step")
        asm.export(out_path, exportType="STEP")
        with open(out_path, "rb") as f:
            return f.read()


def export_iges_bytes(scope: Literal["part", "assembly"] = "part") -> bytes:
    """Export real OpenCASCADE IGES (.iges) B-Rep model."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")

    IGESControl_Controller.Init_s()
    writer = IGESControl_Writer()
    for _name, shp, *_ in items:
        writer.AddShape(shp)
    writer.ComputeModel()

    with tempfile.TemporaryDirectory() as td:
        out_path = os.path.join(td, "export.iges")
        ok = writer.Write(out_path)
        if not ok:
            raise RuntimeError("OpenCASCADE IGESControl_Writer failed.")
        with open(out_path, "rb") as f:
            return f.read()


def export_stl_bytes(
    scope: Literal["part", "assembly"] = "part",
    binary: bool = True,
    preset: str = "standard",
    linear_deflection: Optional[float] = None,
    angular_deflection: Optional[float] = None,
) -> bytes:
    """Export Binary or ASCII STL with precision deflection presets for 3D printing."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")
    lin, ang = _resolve_deflection(preset, linear_deflection, angular_deflection)

    all_tris: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
    for _name, shp, *_ in items:
        verts, norms, tris = _triangulate_shape(shp, lin, ang)
        for t in tris:
            all_tris.append((norms[t[0]], verts[t[0]], verts[t[1]], verts[t[2]]))

    if binary:
        buf = io.BytesIO()
        header = f"Datum CAD OpenCASCADE Binary STL ({preset})".encode("ascii")[:80].ljust(80, b"\x00")
        buf.write(header)
        buf.write(struct.pack("<I", len(all_tris)))
        for n, v1, v2, v3 in all_tris:
            buf.write(
                struct.pack(
                    "<12fH",
                    float(n[0]), float(n[1]), float(n[2]),
                    float(v1[0]), float(v1[1]), float(v1[2]),
                    float(v2[0]), float(v2[1]), float(v2[2]),
                    float(v3[0]), float(v3[1]), float(v3[2]),
                    0,
                )
            )
        return buf.getvalue()

    lines = ["solid DatumCAD"]
    for n, v1, v2, v3 in all_tris:
        lines.append(f"  facet normal {n[0]:.6e} {n[1]:.6e} {n[2]:.6e}")
        lines.append("    outer loop")
        lines.append(f"      vertex {v1[0]:.6e} {v1[1]:.6e} {v1[2]:.6e}")
        lines.append(f"      vertex {v2[0]:.6e} {v2[1]:.6e} {v2[2]:.6e}")
        lines.append(f"      vertex {v3[0]:.6e} {v3[1]:.6e} {v3[2]:.6e}")
        lines.append("    endloop")
        lines.append("  endfacet")
    lines.append("endsolid DatumCAD\n")
    return "\n".join(lines).encode("utf-8")


def export_3mf_bytes(
    scope: Literal["part", "assembly"] = "part",
    preset: str = "standard",
    linear_deflection: Optional[float] = None,
    angular_deflection: Optional[float] = None,
) -> bytes:
    """Export standards-compliant 3MF archive preserving mm units and multi-part grouping."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")
    lin, ang = _resolve_deflection(preset, linear_deflection, angular_deflection)

    objects_xml: list[str] = []
    build_xml: list[str] = []

    for idx, (name, shp, *_rest) in enumerate(items, start=1):
        verts, _norms, tris = _triangulate_shape(shp, lin, ang)
        if len(tris) == 0:
            continue
        v_lines = [
            f'          <vertex x="{v[0]:.5f}" y="{v[1]:.5f}" z="{v[2]:.5f}"/>'
            for v in verts
        ]
        t_lines = [
            f'          <triangle v1="{int(t[0])}" v2="{int(t[1])}" v3="{int(t[2])}"/>'
            for t in tris
        ]
        objects_xml.append(
            f'    <object id="{idx}" name="{xml_escape(name)}" type="model">\n'
            f'      <mesh>\n'
            f'        <vertices>\n' + "\n".join(v_lines) + "\n        </vertices>\n"
            f'        <triangles>\n' + "\n".join(t_lines) + "\n        </triangles>\n"
            f'      </mesh>\n'
            f'    </object>'
        )
        build_xml.append(f'    <item objectid="{idx}"/>')

    model_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n'
        '  <metadata name="Application">Datum CAD (OpenCASCADE)</metadata>\n'
        '  <resources>\n' + "\n".join(objects_xml) + "\n  </resources>\n"
        '  <build>\n' + "\n".join(build_xml) + "\n  </build>\n"
        '</model>\n'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n'
        '</Types>\n'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n'
        '</Relationships>\n'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("3D/3dmodel.model", model_xml)
    return buf.getvalue()


def export_obj_bytes(
    scope: Literal["part", "assembly"] = "part",
    preset: str = "standard",
    linear_deflection: Optional[float] = None,
    angular_deflection: Optional[float] = None,
) -> bytes:
    """Export grouped Wavefront OBJ mesh with vertex normals."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")
    lin, ang = _resolve_deflection(preset, linear_deflection, angular_deflection)

    out = ["# Datum CAD OpenCASCADE Wavefront OBJ Export (units: mm)"]
    v_offset = 1
    for idx, (name, shp, hex_col, *_rest) in enumerate(items):
        verts, norms, tris = _triangulate_shape(shp, lin, ang)
        if len(tris) == 0:
            continue
        safe = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in name) or f"Part_{idx}"
        out.append(f"o {safe}")
        out.append(f"# color {hex_col}")
        for v in verts:
            out.append(f"v {v[0]:.5f} {v[1]:.5f} {v[2]:.5f}")
        for n in norms:
            out.append(f"vn {n[0]:.5f} {n[1]:.5f} {n[2]:.5f}")
        for t in tris:
            a, b, c = int(t[0]) + v_offset, int(t[1]) + v_offset, int(t[2]) + v_offset
            out.append(f"f {a}//{a} {b}//{b} {c}//{c}")
        v_offset += len(verts)
    return ("\n".join(out) + "\n").encode("utf-8")


def export_glb_bytes(
    scope: Literal["part", "assembly"] = "part",
    preset: str = "standard",
    linear_deflection: Optional[float] = None,
    angular_deflection: Optional[float] = None,
) -> bytes:
    """Export standards-compliant Binary glTF 2.0 (.glb) with PBR material colors."""
    items = _collect_export_items(scope)
    if not items:
        raise ValueError("No active solid geometry to export.")
    lin, ang = _resolve_deflection(preset, linear_deflection, angular_deflection)

    bin_chunks = bytearray()
    buffer_views: list[dict] = []
    accessors: list[dict] = []
    materials: list[dict] = []
    meshes: list[dict] = []
    nodes: list[dict] = []

    def _pad4() -> None:
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)

    def _add_buffer_view(raw: bytes, target: int) -> int:
        _pad4()
        offset = len(bin_chunks)
        bin_chunks.extend(raw)
        bv_idx = len(buffer_views)
        buffer_views.append(
            {"buffer": 0, "byteOffset": offset, "byteLength": len(raw), "target": target}
        )
        return bv_idx

    for idx, (name, shp, hex_col, metalness, roughness, opacity) in enumerate(items):
        verts, norms, tris = _triangulate_shape(shp, lin, ang)
        if len(tris) == 0:
            continue
        # Scale mm -> meters for glTF standard (or keep mm? Keep meters 0.001 so Windows 3D Viewer/Blender scale matches!)
        # Actually, CAD viewers expect mm or meters; let's export in meters (glTF spec mandates meters: 1 unit = 1 m).
        v_m = (verts * 0.001).astype(np.float32)
        vmin = v_m.min(axis=0).tolist()
        vmax = v_m.max(axis=0).tolist()
        flat_idx = tris.reshape(-1).astype(np.uint32)

        bv_pos = _add_buffer_view(v_m.tobytes(), 34962)
        bv_nrm = _add_buffer_view(norms.astype(np.float32).tobytes(), 34962)
        bv_idx = _add_buffer_view(flat_idx.tobytes(), 34963)

        acc_pos = len(accessors)
        accessors.append(
            {
                "bufferView": bv_pos,
                "componentType": 5126,
                "count": len(v_m),
                "type": "VEC3",
                "min": [float(x) for x in vmin],
                "max": [float(x) for x in vmax],
            }
        )
        acc_nrm = len(accessors)
        accessors.append(
            {
                "bufferView": bv_nrm,
                "componentType": 5126,
                "count": len(norms),
                "type": "VEC3",
            }
        )
        acc_idx = len(accessors)
        accessors.append(
            {
                "bufferView": bv_idx,
                "componentType": 5125,
                "count": len(flat_idx),
                "type": "SCALAR",
            }
        )

        r, g, b = _hex_to_rgb01(hex_col)
        mat_idx = len(materials)
        mat_def: dict = {
            "name": f"Mat_{idx}",
            "pbrMetallicRoughness": {
                "baseColorFactor": [r, g, b, opacity],
                "metallicFactor": float(metalness),
                "roughnessFactor": float(roughness),
            },
            "doubleSided": True,
        }
        if opacity < 0.99:
            mat_def["alphaMode"] = "BLEND"
        materials.append(mat_def)

        mesh_idx = len(meshes)
        meshes.append(
            {
                "name": name,
                "primitives": [
                    {
                        "attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm},
                        "indices": acc_idx,
                        "material": mat_idx,
                    }
                ],
            }
        )
        nodes.append({"name": name, "mesh": mesh_idx})

    _pad4()
    gltf = {
        "asset": {"version": "2.0", "generator": "Datum CAD OpenCASCADE"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
    out = io.BytesIO()
    out.write(struct.pack("<4sII", b"glTF", 2, total_len))
    out.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
    out.write(json_bytes)
    out.write(struct.pack("<I4s", len(bin_chunks), b"BIN\x00"))
    out.write(bin_chunks)
    return out.getvalue()


# =====================================================================
# 2. 2D DRAWING EXPORTERS (VECTOR PDF via ReportLab, LAYERED DXF, SVG)
# =====================================================================

def _format_dim_text(dim: DrawingDimension) -> str:
    base = (
        dim.override_text
        if dim.override_text
        else f"{dim.prefix}{dim.value:.{dim.precision}f}{'°' if dim.dim_type == 'angle' else ''}{dim.suffix}"
    )
    if dim.tolerance_type == "symmetric":
        return f"{base} ±{dim.tol_plus:.{dim.precision}f}"
    if dim.tolerance_type == "asymmetric":
        return f"{base} +{dim.tol_plus:.{dim.precision}f}/-{dim.tol_minus:.{dim.precision}f}"
    if dim.tolerance_type == "limits":
        return f"{base} ({dim.value - dim.tol_minus:.{dim.precision}f}-{dim.value + dim.tol_plus:.{dim.precision}f})"
    return base


def _draw_sheet_to_pdf(c: rl_canvas.Canvas, sheet: DrawingSheet, sheet_idx: int, total_sheets: int) -> None:
    """Render one engineering drawing sheet to ReportLab PDF at exact 1:1 millimeter paper scale."""
    W = sheet.width_mm
    H = sheet.height_mm
    c.setPageSize((W * RL_MM, H * RL_MM))

    def px(x_mm: float) -> float:
        return x_mm * RL_MM

    def py(y_top_mm: float) -> float:
        # Convert sheet top-down mm to ReportLab bottom-up points
        return (H - y_top_mm) * RL_MM

    margin = 10.0
    outer = 5.0
    # Outer zone box & inner thick ISO border
    c.setStrokeColor(HexColor("#334155"))
    c.setLineWidth(0.25 * RL_MM)
    c.rect(px(outer), py(H - outer), (W - 2 * outer) * RL_MM, (H - 2 * outer) * RL_MM, stroke=1, fill=0)

    c.setStrokeColor(HexColor("#0f172a"))
    c.setLineWidth(0.65 * RL_MM)
    c.rect(px(margin), py(H - margin), (W - 2 * margin) * RL_MM, (H - 2 * margin) * RL_MM, stroke=1, fill=0)

    # Zone Grid numbers & letters
    cols = 8 if W > 350 else 6
    rows = 6 if H > 250 else 4
    col_w = (W - 2 * margin) / cols
    row_h = (H - 2 * margin) / rows
    c.setFont("Helvetica", 7)
    c.setFillColor(HexColor("#475569"))
    c.setLineWidth(0.2 * RL_MM)
    for i in range(cols):
        cx = margin + (i + 0.5) * col_w
        c.drawCentredString(px(cx), py(outer + 3.5), str(i + 1))
        c.drawCentredString(px(cx), py(H - outer - 1.5), str(i + 1))
        if i > 0:
            sx = margin + i * col_w
            c.line(px(sx), py(outer), px(sx), py(margin))
            c.line(px(sx), py(H - margin), px(sx), py(H - outer))
    for i in range(rows):
        cy = margin + (i + 0.5) * row_h
        lbl = chr(65 + i)
        c.drawCentredString(px(outer + 2.5), py(cy + 1.0), lbl)
        c.drawCentredString(px(W - outer - 2.5), py(cy + 1.0), lbl)
        if i > 0:
            sy = margin + i * row_h
            c.line(px(outer), py(sy), px(margin), py(sy))
            c.line(px(W - margin), py(sy), px(W - outer), py(sy))

    # General Tolerance Note (bottom-left)
    tb = sheet.title_block
    c.setFont("Courier", 6.8)
    c.setFillColor(HexColor("#334155"))
    c.drawString(px(margin + 3), py(H - margin - 2.5), tb.notes)

    # Title Block (bottom-right)
    tbW, tbH = 165.0, 42.0
    tbX, tbY = W - margin - tbW, H - margin - tbH
    c.setFillColor(HexColor("#f8fafc"))
    c.setStrokeColor(HexColor("#0f172a"))
    c.setLineWidth(0.55 * RL_MM)
    c.rect(px(tbX), py(tbY + tbH), tbW * RL_MM, tbH * RL_MM, stroke=1, fill=1)

    c.setLineWidth(0.32 * RL_MM)
    for dy in (11.0, 26.0, 34.0):
        c.line(px(tbX), py(tbY + dy), px(tbX + tbW), py(tbY + dy))
    for dx in (52.0, 118.0):
        c.line(px(tbX + dx), py(tbY), px(tbX + dx), py(tbY + tbH))
    for dx in (86.0, 142.0):
        c.line(px(tbX + dx), py(tbY + 26.0), px(tbX + dx), py(tbY + tbH))

    c.setFillColor(HexColor("#64748b"))
    c.setFont("Helvetica", 5.5)
    c.drawString(px(tbX + 2), py(tbY + 3.2), "FIRST ANGLE (ISO)" if sheet.projection_standard == "first_angle" else "THIRD ANGLE (ANSI)")
    c.drawString(px(tbX + 54), py(tbY + 3.2), "COMPANY / STUDIO")
    c.drawString(px(tbX + 120), py(tbY + 3.2), "DRAWING NO.")
    c.drawString(px(tbX + 2), py(tbY + 14.2), "MATERIAL")
    c.drawString(px(tbX + 54), py(tbY + 14.2), "TITLE")
    c.drawString(px(tbX + 120), py(tbY + 14.2), "SCALE · SIZE")
    c.drawString(px(tbX + 2), py(tbY + 28.6), "MASS")
    c.drawString(px(tbX + 54), py(tbY + 28.6), "DRAWN BY")
    c.drawString(px(tbX + 88), py(tbY + 28.6), "DATE")
    c.drawString(px(tbX + 120), py(tbY + 28.6), "REV")
    c.drawString(px(tbX + 144), py(tbY + 28.6), "SHEET")

    c.setFillColor(HexColor("#0f172a"))
    c.setFont("Helvetica-Bold", 9.0)
    c.drawString(px(tbX + 54), py(tbY + 8.6), tb.company[:28])
    c.setFillColor(HexColor("#1d4ed8"))
    c.setFont("Courier-Bold", 9.2)
    c.drawString(px(tbX + 120), py(tbY + 8.6), tb.drawing_no[:18])
    c.setFillColor(HexColor("#0f172a"))
    c.setFont("Helvetica-Bold", 10.5)
    c.drawString(px(tbX + 54), py(tbY + 21.2), tb.title[:26])
    c.setFont("Helvetica-Bold", 7.8)
    c.drawString(px(tbX + 2), py(tbY + 20.5), tb.material[:24])
    c.setFont("Courier-Bold", 8.8)
    c.drawString(px(tbX + 120), py(tbY + 20.8), f"{tb.scale} · {sheet.paper_size}")
    c.setFont("Courier", 7.5)
    c.drawString(px(tbX + 2), py(tbY + 32.8), tb.mass)
    c.drawString(px(tbX + 54), py(tbY + 32.8), tb.author[:14])
    c.drawString(px(tbX + 88), py(tbY + 32.8), tb.date)
    c.setFont("Courier-Bold", 8.0)
    c.drawString(px(tbX + 120), py(tbY + 32.8), tb.revision)
    c.drawString(px(tbX + 144), py(tbY + 32.8), f"{sheet_idx + 1}/{total_sheets}")
    c.setFont("Courier", 6.2)
    c.setFillColor(HexColor("#475569"))
    c.drawString(px(tbX + 2), py(tbY + 39.0), "OCCT HLR VECTOR · UNITS: MM · DO NOT SCALE")

    # Parts List (BOM) Table
    bom = sheet.bom_table
    if bom.visible and bom.rows:
        col_ws = [14.0, 58.0, 12.0, 38.0, 22.0, 24.0]
        tot_w = sum(col_ws)
        hdr_h, row_h = 7.0, 6.2
        tot_h = hdr_h + len(bom.rows) * row_h
        bx, by = bom.x, bom.y
        c.setFillColor(HexColor("#ffffff"))
        c.setStrokeColor(HexColor("#0f172a"))
        c.setLineWidth(0.45 * RL_MM)
        c.rect(px(bx), py(by + tot_h), tot_w * RL_MM, tot_h * RL_MM, stroke=1, fill=1)
        c.setFillColor(HexColor("#e2e8f0"))
        c.rect(px(bx), py(by + hdr_h), tot_w * RL_MM, hdr_h * RL_MM, stroke=1, fill=1)
        c.setFillColor(HexColor("#0f172a"))
        c.setFont("Helvetica-Bold", 6.5)
        headers = ["ITEM", "PART NAME", "QTY", "MATERIAL", "UNIT (g)", "TOTAL (g)"]
        cx_acc = bx
        for i, htxt in enumerate(headers):
            c.drawString(px(cx_acc + 1.8), py(by + 4.8), htxt)
            cx_acc += col_ws[i]
            if i < len(headers) - 1:
                c.setLineWidth(0.22 * RL_MM)
                c.line(px(cx_acc), py(by), px(cx_acc), py(by + tot_h))
        c.setFont("Helvetica", 6.5)
        for r_idx, row in enumerate(bom.rows):
            ry = by + hdr_h + r_idx * row_h
            c.setLineWidth(0.22 * RL_MM)
            c.line(px(bx), py(ry), px(bx + tot_w), py(ry))
            vals = [row.item_no, row.part_name[:25], str(row.qty), row.material[:17], f"{row.unit_mass_g:.1f}", f"{row.total_mass_g:.1f}"]
            cx_acc = bx
            for i, val in enumerate(vals):
                c.drawString(px(cx_acc + 1.8), py(ry + 4.3), val)
                cx_acc += col_ws[i]

    # Projected Views (Shaded -> Hatches -> Hidden -> Smooth -> Sharp/Silhouette)
    for view in sheet.views:
        c.saveState()
        if view.view_type == "detail" and view.detail_circle:
            clip = c.beginPath()
            clip.circle(px(view.x), py(view.y), view.detail_circle.radius * view.scale * RL_MM)
            c.clipPath(clip, stroke=0, fill=0)

        if view.style == "shaded":
            for sf in view.shaded_faces:
                if len(sf.points) < 3:
                    continue
                p = c.beginPath()
                p.moveTo(px(view.x + sf.points[0][0] * view.scale), py(view.y - sf.points[0][1] * view.scale))
                for pt in sf.points[1:]:
                    p.lineTo(px(view.x + pt[0] * view.scale), py(view.y - pt[1] * view.scale))
                p.close()
                col = HexColor(sf.fill)
                c.setFillColor(col)
                c.setStrokeColor(col)
                c.setLineWidth(0.08 * RL_MM)
                c.drawPath(p, stroke=1, fill=1)

        if view.hatches:
            c.setStrokeColor(HexColor("#334155"))
            c.setLineWidth(0.18 * RL_MM)
            c.setDash()
            for h in view.hatches:
                c.line(
                    px(view.x + h.x1 * view.scale),
                    py(view.y - h.y1 * view.scale),
                    px(view.x + h.x2 * view.scale),
                    py(view.y - h.y2 * view.scale),
                )

        layer_styles = [
            ("hidden_sharp", "#64748b", 0.24, [2.2 * RL_MM, 1.2 * RL_MM], view.style == "hidden_lines"),
            ("visible_smooth", "#475569", 0.22, [], view.show_tangent_edges),
            ("visible_sharp", "#0f172a", 0.48, [], True),
            ("silhouette", "#0f172a", 0.48, [], True),
        ]
        for layer, hx, lw, dash, enabled in layer_styles:
            if not enabled:
                continue
            c.setStrokeColor(HexColor(hx))
            c.setLineWidth(lw * RL_MM)
            if dash:
                c.setDash(dash)
            else:
                c.setDash()
            for curve in view.curves:
                if curve.layer != layer or len(curve.points) < 2:
                    continue
                p = c.beginPath()
                p.moveTo(px(view.x + curve.points[0][0] * view.scale), py(view.y - curve.points[0][1] * view.scale))
                for pt in curve.points[1:]:
                    p.lineTo(px(view.x + pt[0] * view.scale), py(view.y - pt[1] * view.scale))
                c.drawPath(p, stroke=1, fill=0)

        c.restoreState()

        if view.view_type == "detail" and view.detail_circle:
            c.setStrokeColor(HexColor("#0f172a"))
            c.setLineWidth(0.35 * RL_MM)
            c.setDash([4 * RL_MM, 1.2 * RL_MM])
            c.circle(px(view.x), py(view.y), view.detail_circle.radius * view.scale * RL_MM, stroke=1, fill=0)
            c.setDash()

        # View label
        c.setFillColor(HexColor("#334155"))
        c.setFont("Courier-Bold", 7.8)
        cx_lbl = view.x + 0.5 * (view.bbox_model[0] + view.bbox_model[2]) * view.scale
        cy_lbl = view.y - view.bbox_model[1] * view.scale + 8.5
        c.drawCentredString(px(cx_lbl), py(cy_lbl), view.label)

    # Centermarks & Centerlines
    c.setStrokeColor(HexColor("#dc2626"))
    c.setLineWidth(0.22 * RL_MM)
    c.setDash([4 * RL_MM, 1 * RL_MM, 0.8 * RL_MM, 1 * RL_MM])
    for ca in sheet.center_annotations:
        v = next((vw for vw in sheet.views if vw.id == ca.view_id), None)
        if not v:
            continue
        x1, y1 = v.x + ca.p1[0] * v.scale, v.y - ca.p1[1] * v.scale
        if ca.kind == "centermark":
            r = ca.radius * v.scale
            c.line(px(x1 - r), py(y1), px(x1 + r), py(y1))
            c.line(px(x1), py(y1 - r), px(x1), py(y1 + r))
        elif ca.p2:
            x2, y2 = v.x + ca.p2[0] * v.scale, v.y - ca.p2[1] * v.scale
            c.line(px(x1), py(y1), px(x2), py(y2))
    c.setDash()

    # Smart Dimensions
    c.setStrokeColor(HexColor("#0f172a"))
    c.setFillColor(HexColor("#0f172a"))
    c.setFont("Courier-Bold", 7.8)
    c.setLineWidth(0.26 * RL_MM)
    for dim in sheet.dimensions:
        v = next((vw for vw in sheet.views if vw.id == dim.view_id), None)
        if not v:
            continue
        x1, y1 = v.x + dim.p1[0] * v.scale, v.y - dim.p1[1] * v.scale
        x2, y2 = v.x + dim.p2[0] * v.scale, v.y - dim.p2[1] * v.scale
        ox, oy = dim.text_offset
        txt = _format_dim_text(dim)
        if dim.dim_type in ("radius", "diameter"):
            lx, ly = x2 + ox * 0.7, y2 + oy * 0.7
            shelf = lx + (14.0 if lx >= x1 else -14.0)
            c.line(px(x2), py(y2), px(lx), py(ly))
            c.line(px(lx), py(ly), px(shelf), py(ly))
            c.drawCentredString(px(0.5 * (lx + shelf)), py(ly - 1.4), txt)
        elif dim.dim_type == "linear_h":
            dy = min(y1, y2) + oy
            c.line(px(x1), py(y1), px(x1), py(dy))
            c.line(px(x2), py(y2), px(x2), py(dy))
            c.line(px(x1), py(dy), px(x2), py(dy))
            c.drawCentredString(px(0.5 * (x1 + x2)), py(dy - 1.4), txt)
        elif dim.dim_type == "linear_v":
            dx = min(x1, x2) + ox
            c.line(px(x1), py(y1), px(dx), py(y1))
            c.line(px(x2), py(y2), px(dx), py(y2))
            c.line(px(dx), py(y1), px(dx), py(y2))
            c.saveState()
            c.translate(px(dx - 1.6), py(0.5 * (y1 + y2)))
            c.rotate(90)
            c.drawCentredString(0, 0, txt)
            c.restoreState()
        else:
            c.line(px(x1), py(y1), px(x2), py(y2))
            c.drawCentredString(px(0.5 * (x1 + x2)), py(0.5 * (y1 + y2) - 2.0), txt)

    # Leader Notes & Surface/Weld Callouts
    c.setFont("Helvetica-Bold", 6.8)
    for note in sheet.notes:
        ax, ay = note.anchor_sheet
        ex, ey = note.elbow_sheet
        tail = ex + (22.0 if ex >= ax else -22.0)
        c.line(px(ax), py(ay), px(ex), py(ey))
        c.line(px(ex), py(ey), px(tail), py(ey))
        label = f"{note.symbol_code} {note.text}".strip()
        c.drawString(px(min(ex, tail) + 1.5), py(ey - 1.5), label)

    # Assembly Balloons
    for bal in sheet.balloons:
        v = next((vw for vw in sheet.views if vw.id == bal.view_id), None)
        if not v:
            continue
        ax, ay = v.x + bal.anchor_model[0] * v.scale, v.y - bal.anchor_model[1] * v.scale
        bx, by = bal.bubble_sheet
        c.setStrokeColor(HexColor("#0f172a"))
        c.setLineWidth(0.3 * RL_MM)
        c.line(px(ax), py(ay), px(bx), py(by))
        c.setFillColor(HexColor("#ffffff"))
        c.setStrokeColor(HexColor("#1d4ed8"))
        c.setLineWidth(0.45 * RL_MM)
        c.circle(px(bx), py(by), 4.6 * RL_MM, stroke=1, fill=1)
        c.setFillColor(HexColor("#1d4ed8"))
        c.setFont("Courier-Bold", 9.0)
        c.drawCentredString(px(bx), py(by + 1.3), bal.item_no)


def export_drawing_pdf_bytes(sheet_id: Optional[str] = None) -> bytes:
    """Export Drawing sheet(s) as exact 1:1 millimeter print-ready Vector PDF via ReportLab."""
    doc = drawing_engine.get_document()
    sheets = [s for s in doc.sheets if s.id == sheet_id] if sheet_id else doc.sheets
    if not sheets:
        raise ValueError("No drawing sheet available to export.")

    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf)
    c.setTitle(doc.name)
    c.setAuthor("Datum CAD (OpenCASCADE HLR)")
    for idx, sh in enumerate(sheets):
        _draw_sheet_to_pdf(c, sh, idx, len(sheets))
        c.showPage()
    c.save()
    return buf.getvalue()


def export_drawing_dxf_bytes(sheet_id: Optional[str] = None) -> bytes:
    """Export active Drawing sheet to layered CAD DXF via ezdxf (VISIBLE, HIDDEN, CENTER, HATCH, DIMENSIONS, TITLEBLOCK)."""
    doc = drawing_engine.get_document()
    sheet = next((s for s in doc.sheets if s.id == sheet_id), doc.sheets[0])

    dxf = ezdxf.new("R2010")
    dxf.units = ezdxf.units.MM
    msp = dxf.modelspace()

    # Register standard linetypes & CAD layers
    if "DASHED" not in dxf.linetypes:
        dxf.linetypes.add("DASHED", pattern=[0.6, 0.4, -0.2])
    if "CENTER" not in dxf.linetypes:
        dxf.linetypes.add("CENTER", pattern=[1.2, 0.8, -0.15, 0.1, -0.15])

    dxf.layers.add("VISIBLE", color=7, lineweight=50)
    dxf.layers.add("SMOOTH", color=8, lineweight=25)
    dxf.layers.add("HIDDEN", color=8, linetype="DASHED", lineweight=25)
    dxf.layers.add("CENTER", color=1, linetype="CENTER", lineweight=18)
    dxf.layers.add("HATCH", color=9, lineweight=18)
    dxf.layers.add("DIMENSIONS", color=5, lineweight=25)
    dxf.layers.add("TITLEBLOCK", color=7, lineweight=35)

    W, H = sheet.width_mm, sheet.height_mm

    def dy(y_top: float) -> float:
        return H - y_top

    # Paper frame + Title Block
    msp.add_lwpolyline([(0, 0), (W, 0), (W, H), (0, H), (0, 0)], dxfattribs={"layer": "TITLEBLOCK"})
    msp.add_lwpolyline([(10, 10), (W - 10, 10), (W - 10, H - 10), (10, H - 10), (10, 10)], dxfattribs={"layer": "TITLEBLOCK"})
    tbW, tbH = 165.0, 42.0
    tbX = W - 10.0 - tbW
    msp.add_lwpolyline([(tbX, 10), (W - 10, 10), (W - 10, 10 + tbH), (tbX, 10 + tbH), (tbX, 10)], dxfattribs={"layer": "TITLEBLOCK"})
    msp.add_text(sheet.title_block.title, dxfattribs={"layer": "TITLEBLOCK", "height": 4.2, "insert": (tbX + 54, 10 + 20)})
    msp.add_text(f"{sheet.title_block.drawing_no} | {sheet.title_block.material} | {sheet.title_block.scale}", dxfattribs={"layer": "TITLEBLOCK", "height": 2.8, "insert": (tbX + 4, 10 + 6)})

    # Projected HLR Curves & Hatches
    layer_map = {
        "visible_sharp": "VISIBLE",
        "silhouette": "VISIBLE",
        "visible_smooth": "SMOOTH",
        "hidden_sharp": "HIDDEN",
    }
    for v in sheet.views:
        for h in v.hatches:
            msp.add_line(
                (v.x + h.x1 * v.scale, dy(v.y - h.y1 * v.scale)),
                (v.x + h.x2 * v.scale, dy(v.y - h.y2 * v.scale)),
                dxfattribs={"layer": "HATCH"},
            )
        for curve in v.curves:
            if curve.layer == "hidden_sharp" and v.style != "hidden_lines":
                continue
            if curve.layer == "visible_smooth" and not v.show_tangent_edges:
                continue
            lyr = layer_map.get(curve.layer, "VISIBLE")
            if curve.kind == "circle" and curve.center and curve.radius:
                msp.add_circle(
                    (v.x + curve.center[0] * v.scale, dy(v.y - curve.center[1] * v.scale)),
                    curve.radius * v.scale,
                    dxfattribs={"layer": lyr},
                )
            elif len(curve.points) >= 2:
                pts = [(v.x + p[0] * v.scale, dy(v.y - p[1] * v.scale)) for p in curve.points]
                if len(pts) == 2:
                    msp.add_line(pts[0], pts[1], dxfattribs={"layer": lyr})
                else:
                    msp.add_lwpolyline(pts, dxfattribs={"layer": lyr})
        msp.add_text(
            v.label,
            dxfattribs={
                "layer": "TITLEBLOCK",
                "height": 3.0,
                "insert": (v.x - 15.0, dy(v.y - v.bbox_model[1] * v.scale + 8.5)),
            },
        )

    # Centermarks & Centerlines
    for ca in sheet.center_annotations:
        v = next((vw for vw in sheet.views if vw.id == ca.view_id), None)
        if not v:
            continue
        x1, y1 = v.x + ca.p1[0] * v.scale, dy(v.y - ca.p1[1] * v.scale)
        if ca.kind == "centermark":
            r = ca.radius * v.scale
            msp.add_line((x1 - r, y1), (x1 + r, y1), dxfattribs={"layer": "CENTER"})
            msp.add_line((x1, y1 - r), (x1, y1 + r), dxfattribs={"layer": "CENTER"})
        elif ca.p2:
            x2, y2 = v.x + ca.p2[0] * v.scale, dy(v.y - ca.p2[1] * v.scale)
            msp.add_line((x1, y1), (x2, y2), dxfattribs={"layer": "CENTER"})

    # Dimensions
    for dim in sheet.dimensions:
        v = next((vw for vw in sheet.views if vw.id == dim.view_id), None)
        if not v:
            continue
        x1, y1 = v.x + dim.p1[0] * v.scale, dy(v.y - dim.p1[1] * v.scale)
        x2, y2 = v.x + dim.p2[0] * v.scale, dy(v.y - dim.p2[1] * v.scale)
        msp.add_line((x1, y1), (x2, y2), dxfattribs={"layer": "DIMENSIONS"})
        msp.add_text(
            _format_dim_text(dim),
            dxfattribs={"layer": "DIMENSIONS", "height": 3.2, "insert": (0.5 * (x1 + x2), 0.5 * (y1 + y2) + 2.0)},
        )

    # Balloons
    for bal in sheet.balloons:
        v = next((vw for vw in sheet.views if vw.id == bal.view_id), None)
        if not v:
            continue
        ax, ay = v.x + bal.anchor_model[0] * v.scale, dy(v.y - bal.anchor_model[1] * v.scale)
        bx, by = bal.bubble_sheet[0], dy(bal.bubble_sheet[1])
        msp.add_line((ax, ay), (bx, by), dxfattribs={"layer": "DIMENSIONS"})
        msp.add_circle((bx, by), 4.6, dxfattribs={"layer": "DIMENSIONS"})
        msp.add_text(bal.item_no, dxfattribs={"layer": "DIMENSIONS", "height": 3.4, "insert": (bx - 1.2, by - 1.5)})

    sio = io.StringIO()
    dxf.write(sio)
    return sio.getvalue().encode("utf-8")


def export_drawing_svg_bytes(sheet_id: Optional[str] = None) -> bytes:
    """Export active Drawing sheet as clean 1:1 millimeter standalone SVG."""
    doc = drawing_engine.get_document()
    sheet = next((s for s in doc.sheets if s.id == sheet_id), doc.sheets[0])
    W, H = sheet.width_mm, sheet.height_mm
    tb = sheet.title_block
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}mm" height="{H}mm" viewBox="0 0 {W} {H}">',
        f'  <rect x="0" y="0" width="{W}" height="{H}" fill="#ffffff"/>',
        f'  <rect x="10" y="10" width="{W - 20}" height="{H - 20}" fill="none" stroke="#0f172a" stroke-width="0.65"/>',
        f'  <rect x="{W - 175}" y="{H - 52}" width="165" height="42" fill="#f8fafc" stroke="#0f172a" stroke-width="0.5"/>',
        f'  <text x="{W - 170}" y="{H - 36}" font-family="sans-serif" font-size="4.4" font-weight="bold" fill="#0f172a">{xml_escape(tb.title)}</text>',
        f'  <text x="{W - 170}" y="{H - 24}" font-family="monospace" font-size="3.0" fill="#334155">{xml_escape(tb.drawing_no)} · {xml_escape(tb.material)} · {xml_escape(tb.scale)}</text>',
    ]
    for v in sheet.views:
        parts.append(f'  <g id="{xml_escape(v.id)}" transform="translate({v.x},{v.y})">')
        for h in v.hatches:
            parts.append(
                f'    <line x1="{h.x1 * v.scale:.3f}" y1="{-h.y1 * v.scale:.3f}" x2="{h.x2 * v.scale:.3f}" y2="{-h.y2 * v.scale:.3f}" stroke="#334155" stroke-width="0.18"/>'
            )
        for curve in v.curves:
            if curve.layer == "hidden_sharp" and v.style != "hidden_lines":
                continue
            if curve.layer == "visible_smooth" and not v.show_tangent_edges:
                continue
            pts = " ".join(f"{p[0] * v.scale:.3f},{-p[1] * v.scale:.3f}" for p in curve.points)
            if curve.layer == "hidden_sharp":
                parts.append(f'    <polyline points="{pts}" fill="none" stroke="#64748b" stroke-width="0.24" stroke-dasharray="2.2,1.2"/>')
            elif curve.layer == "visible_smooth":
                parts.append(f'    <polyline points="{pts}" fill="none" stroke="#475569" stroke-width="0.22"/>')
            else:
                parts.append(f'    <polyline points="{pts}" fill="none" stroke="#0f172a" stroke-width="0.48"/>')
        parts.append(f'    <text x="0" y="{-v.bbox_model[1] * v.scale + 8.5:.2f}" text-anchor="middle" font-family="monospace" font-size="3.1" fill="#334155">{xml_escape(v.label)}</text>')
        parts.append("  </g>")
    for dim in sheet.dimensions:
        v = next((vw for vw in sheet.views if vw.id == dim.view_id), None)
        if not v:
            continue
        x1, y1 = v.x + dim.p1[0] * v.scale, v.y - dim.p1[1] * v.scale
        x2, y2 = v.x + dim.p2[0] * v.scale, v.y - dim.p2[1] * v.scale
        parts.append(f'  <line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" stroke="#1d4ed8" stroke-width="0.25"/>')
        parts.append(f'  <text x="{0.5*(x1+x2):.2f}" y="{0.5*(y1+y2)-2:.2f}" text-anchor="middle" font-family="monospace" font-size="3.2" fill="#0f172a">{xml_escape(_format_dim_text(dim))}</text>')
    parts.append("</svg>\n")
    return "\n".join(parts).encode("utf-8")


# =====================================================================
# 3. QUICK LASER / CNC 2D PROFILE EXPORTERS (SKETCH OR PLANAR 3D FACE)
# =====================================================================

def _primitives_to_dxf_bytes(
    lines: list[tuple[float, float, float, float]],
    circles: list[tuple[float, float, float]],
    arcs: list[tuple[float, float, float, float, float]],
    polylines: list[list[tuple[float, float]]],
) -> bytes:
    dxf = ezdxf.new("R2010")
    dxf.units = ezdxf.units.MM
    dxf.layers.add("CUT_PROFILE", color=7, lineweight=35)
    msp = dxf.modelspace()
    for x1, y1, x2, y2 in lines:
        msp.add_line((x1, y1), (x2, y2), dxfattribs={"layer": "CUT_PROFILE"})
    for cx, cy, r in circles:
        msp.add_circle((cx, cy), r, dxfattribs={"layer": "CUT_PROFILE"})
    for cx, cy, r, a0_deg, a1_deg in arcs:
        msp.add_arc((cx, cy), r, a0_deg, a1_deg, dxfattribs={"layer": "CUT_PROFILE"})
    for pts in polylines:
        if len(pts) >= 2:
            msp.add_lwpolyline(pts, dxfattribs={"layer": "CUT_PROFILE"})
    sio = io.StringIO()
    dxf.write(sio)
    return sio.getvalue().encode("utf-8")


def _primitives_to_svg_bytes(
    lines: list[tuple[float, float, float, float]],
    circles: list[tuple[float, float, float]],
    arcs: list[tuple[float, float, float, float, float]],
    polylines: list[list[tuple[float, float]]],
) -> bytes:
    xs: list[float] = []
    ys: list[float] = []
    for x1, y1, x2, y2 in lines:
        xs.extend([x1, x2])
        ys.extend([y1, y2])
    for cx, cy, r in circles:
        xs.extend([cx - r, cx + r])
        ys.extend([cy - r, cy + r])
    for cx, cy, r, _a0, _a1 in arcs:
        xs.extend([cx - r, cx + r])
        ys.extend([cy - r, cy + r])
    for pts in polylines:
        for px, py in pts:
            xs.append(px)
            ys.append(py)
    if not xs:
        xs, ys = [0.0, 100.0], [0.0, 100.0]
    pad = 5.0
    min_x, max_x = min(xs) - pad, max(xs) + pad
    min_y, max_y = min(ys) - pad, max(ys) + pad
    w, h = max(10.0, max_x - min_x), max(10.0, max_y - min_y)

    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.2f}mm" height="{h:.2f}mm" viewBox="{min_x:.3f} {-max_y:.3f} {w:.3f} {h:.3f}">',
        '  <g fill="none" stroke="#000000" stroke-width="0.2">',
    ]
    for x1, y1, x2, y2 in lines:
        out.append(f'    <line x1="{x1:.4f}" y1="{-y1:.4f}" x2="{x2:.4f}" y2="{-y2:.4f}"/>')
    for cx, cy, r in circles:
        out.append(f'    <circle cx="{cx:.4f}" cy="{-cy:.4f}" r="{r:.4f}"/>')
    for cx, cy, r, a0_deg, a1_deg in arcs:
        # Sample arc cleanly so SVG sweep direction is always exact
        sweep = (a1_deg - a0_deg) % 360.0
        if sweep < 1e-3:
            sweep = 360.0
        pts = []
        for k in range(25):
            ang = math.radians(a0_deg + sweep * (k / 24.0))
            pts.append(f"{cx + r * math.cos(ang):.4f},{-(cy + r * math.sin(ang)):.4f}")
        out.append(f'    <polyline points="{" ".join(pts)}"/>')
    for pts in polylines:
        pstr = " ".join(f"{px:.4f},{-py:.4f}" for px, py in pts)
        out.append(f'    <polyline points="{pstr}"/>')
    out.append("  </g>")
    out.append("</svg>\n")
    return "\n".join(out).encode("utf-8")


def export_sketch_profile_bytes(sketch_id: str, fmt: Literal["dxf", "svg"] = "dxf") -> bytes:
    """Export a 2D Sketch directly as 1:1 mm DXF or SVG for Laser Cutting / CNC."""
    resp = part_engine.get_response()
    sk = next((s for s in resp.sketches if s.id == sketch_id), None)
    if not sk:
        raise KeyError(f"Sketch '{sketch_id}' not found.")

    lines: list[tuple[float, float, float, float]] = []
    circles: list[tuple[float, float, float]] = []
    arcs: list[tuple[float, float, float, float, float]] = []
    polylines: list[list[tuple[float, float]]] = []

    for e in sk.entities:
        if e.construction:
            continue
        if e.type == "line" and e.x1 is not None and e.y1 is not None and e.x2 is not None and e.y2 is not None:
            lines.append((e.x1, e.y1, e.x2, e.y2))
        elif e.type == "circle" and e.cx is not None and e.cy is not None and e.radius is not None:
            circles.append((e.cx, e.cy, e.radius))
        elif e.type == "arc" and e.cx is not None and e.cy is not None and e.radius is not None and e.x1 is not None and e.y1 is not None and e.x2 is not None and e.y2 is not None:
            a0 = math.degrees(math.atan2(e.y1 - e.cy, e.x1 - e.cx))
            a1 = math.degrees(math.atan2(e.y2 - e.cy, e.x2 - e.cx))
            arcs.append((e.cx, e.cy, e.radius, a0, a1))
        elif e.type == "spline" and e.points and len(e.points) >= 2:
            polylines.append([(p[0], p[1]) for p in e.points])

    return (
        _primitives_to_dxf_bytes(lines, circles, arcs, polylines)
        if fmt == "dxf"
        else _primitives_to_svg_bytes(lines, circles, arcs, polylines)
    )


def export_planar_face_bytes(body_id: str, face_id: str, fmt: Literal["dxf", "svg"] = "dxf") -> bytes:
    """Extract exact 2D boundary loops (outer + inner holes) from any planar B-Rep face as 1:1 DXF or SVG."""
    shp = part_engine.get_active_occ_shape(body_id)
    faces = dict(get_indexed_faces(shp))
    if face_id not in faces:
        raise KeyError(f"Face '{face_id}' not found on body '{body_id}'.")
    face = faces[face_id]
    surf = BRepAdaptor_Surface(face, True)
    if surf.GetType() != GeomAbs_Plane:
        raise ValueError(f"Face '{face_id}' is not planar. Select a flat planar face for Laser/CNC export.")

    pln = surf.Plane()
    pos = pln.Position()
    o = np.array([pos.Location().X(), pos.Location().Y(), pos.Location().Z()])
    ux = np.array([pos.XDirection().X(), pos.XDirection().Y(), pos.XDirection().Z()])
    vy = np.array([pos.YDirection().X(), pos.YDirection().Y(), pos.YDirection().Z()])

    def to_2d(p) -> tuple[float, float]:
        d = np.array([p.X(), p.Y(), p.Z()]) - o
        return (float(np.dot(d, ux)), float(np.dot(d, vy)))

    lines: list[tuple[float, float, float, float]] = []
    circles: list[tuple[float, float, float]] = []
    arcs: list[tuple[float, float, float, float, float]] = []
    polylines: list[list[tuple[float, float]]] = []

    exp = TopExp_Explorer(face, TopAbs_EDGE)
    while exp.More():
        edge = TopoDS.Edge_s(exp.Current())
        exp.Next()
        adaptor = BRepAdaptor_Curve(edge)
        u0, u1 = adaptor.FirstParameter(), adaptor.LastParameter()
        ctype = adaptor.GetType()
        if ctype == GeomAbs_Line:
            p1 = to_2d(adaptor.Value(u0))
            p2 = to_2d(adaptor.Value(u1))
            lines.append((p1[0], p1[1], p2[0], p2[1]))
        elif ctype == GeomAbs_Circle:
            circ = adaptor.Circle()
            c2 = to_2d(circ.Location())
            r = float(circ.Radius())
            if abs(u1 - u0) >= 2.0 * math.pi - 1e-3:
                circles.append((c2[0], c2[1], r))
            else:
                pts = [to_2d(adaptor.Value(u0 + (u1 - u0) * (k / 24.0))) for k in range(25)]
                polylines.append(pts)
        else:
            deflec = GCPnts_UniformDeflection(adaptor, 0.08)
            if deflec.IsDone() and deflec.NbPoints() >= 2:
                pts = [to_2d(deflec.Value(k)) for k in range(1, deflec.NbPoints() + 1)]
                polylines.append(pts)

    return (
        _primitives_to_dxf_bytes(lines, circles, arcs, polylines)
        if fmt == "dxf"
        else _primitives_to_svg_bytes(lines, circles, arcs, polylines)
    )
