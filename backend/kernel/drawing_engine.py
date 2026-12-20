"""OpenCASCADE 2D Technical Drawing Engine (ISO / DIN / ANSI).

Uses real OpenCASCADE Hidden-Line Removal (HLRBRep_Algo + HLRBRep_HLRToShape),
exact BRepAlgoAPI_Cut cross-section slicing with per-part diagonal hatching,
and exact analytical circular Detail View clipping.
"""

from __future__ import annotations

import hashlib
import math
import uuid
from datetime import date
from typing import Optional

import cadquery as cq
import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepLib import BRepLib
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.GCPnts import GCPnts_UniformDeflection
from OCP.GeomAbs import (
    GeomAbs_Circle,
    GeomAbs_Ellipse,
    GeomAbs_Line,
    GeomAbs_Plane,
)
from OCP.gp import gp_Ax2, gp_Ax3, gp_Dir, gp_Pnt, gp_Trsf, gp_Vec
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Face, TopoDS_Shape

from kernel.assembly_engine import _transform_occ_shape, assembly_engine
from kernel.materials import material_library
from kernel.part_engine import part_engine
from models.drawing import (
    PAPER_DIMENSIONS_MM,
    BalloonCallout,
    BomTablePlacement,
    CenterAnnotation,
    CreateBalloonRequest,
    CreateBaseViewRequest,
    CreateCenterRequest,
    CreateDetailViewRequest,
    CreateDimensionRequest,
    CreateNoteRequest,
    CreateProjectedViewRequest,
    CreateSectionViewRequest,
    CreateSheetRequest,
    CurveLayer,
    DetailCircleDef,
    DrawingCurve2D,
    DrawingDimension,
    DrawingDocumentResponse,
    DrawingSheet,
    DrawingView,
    HatchSegment2D,
    LeaderNote,
    PaperOrientation,
    PaperSize,
    ProjectionStandard,
    SectionLineDef,
    ShadedFace2D,
    SnapPoint2D,
    TitleBlockData,
    UpdateDimensionRequest,
    UpdateNoteRequest,
    UpdateSheetRequest,
    UpdateViewRequest,
    ViewOrientation,
    ViewSource,
    ViewStyle,
)


def _normalize(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else v


def _orientation_frame(orientation: ViewOrientation) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return (x_dir, y_dir, view_dir) right-handed basis for HLRAlgo_Projector.

    view_dir points FROM the model TOWARD the viewer (OCCT gp_Ax2 Z direction).
    x_dir points right on the 2D drawing sheet; y_dir = view_dir x x_dir points up.
    """
    if orientation == "front":
        z = np.array([0.0, -1.0, 0.0])
        x = np.array([1.0, 0.0, 0.0])
    elif orientation == "back":
        z = np.array([0.0, 1.0, 0.0])
        x = np.array([-1.0, 0.0, 0.0])
    elif orientation == "top":
        z = np.array([0.0, 0.0, 1.0])
        x = np.array([1.0, 0.0, 0.0])
    elif orientation == "bottom":
        z = np.array([0.0, 0.0, -1.0])
        x = np.array([1.0, 0.0, 0.0])
    elif orientation == "right":
        z = np.array([1.0, 0.0, 0.0])
        x = np.array([0.0, 1.0, 0.0])
    elif orientation == "left":
        z = np.array([-1.0, 0.0, 0.0])
        x = np.array([0.0, -1.0, 0.0])
    elif orientation == "iso_back":
        z = _normalize(np.array([-1.0, 1.0, 0.85]))
        up = np.array([0.0, 0.0, 1.0])
        x = _normalize(np.cross(up, z))
    else:  # "iso"
        z = _normalize(np.array([1.0, -1.0, 0.85]))
        up = np.array([0.0, 0.0, 1.0])
        x = _normalize(np.cross(up, z))
    y = _normalize(np.cross(z, x))
    return x, y, z


def _projected_orientation(
    parent_ori: ViewOrientation,
    direction: str,
    standard: ProjectionStandard,
) -> ViewOrientation:
    """Resolve orthographic projected orientation under ISO First-Angle or ANSI Third-Angle."""
    if direction == "iso":
        return "iso"

    # Third-Angle (ANSI): looking from the side you drag toward
    third_map: dict[str, dict[str, ViewOrientation]] = {
        "front": {"right": "right", "left": "left", "top": "top", "bottom": "bottom"},
        "back": {"right": "left", "left": "right", "top": "top", "bottom": "bottom"},
        "right": {"right": "back", "left": "front", "top": "top", "bottom": "bottom"},
        "left": {"right": "front", "left": "back", "top": "top", "bottom": "bottom"},
        "top": {"right": "right", "left": "left", "top": "back", "bottom": "front"},
        "bottom": {"right": "right", "left": "left", "top": "front", "bottom": "back"},
    }
    # First-Angle (ISO / DIN): inverted projection direction
    first_map: dict[str, dict[str, ViewOrientation]] = {
        "front": {"right": "left", "left": "right", "top": "bottom", "bottom": "top"},
        "back": {"right": "right", "left": "left", "top": "bottom", "bottom": "top"},
        "right": {"right": "front", "left": "back", "top": "bottom", "bottom": "top"},
        "left": {"right": "back", "left": "front", "top": "bottom", "bottom": "top"},
        "top": {"right": "left", "left": "right", "top": "front", "bottom": "back"},
        "bottom": {"right": "left", "left": "right", "top": "back", "bottom": "front"},
    }

    table = first_map if standard == "first_angle" else third_map
    return table.get(parent_ori, table["front"]).get(direction, "right")


def _format_scale_label(scale: float) -> str:
    if abs(scale - 1.0) < 1e-4:
        return "1:1"
    if scale > 1.0:
        if abs(scale - round(scale)) < 1e-3:
            return f"{int(round(scale))}:1"
        return f"{scale:.2g}:1"
    inv = 1.0 / max(scale, 1e-4)
    if abs(inv - round(inv)) < 1e-3:
        return f"1:{int(round(inv))}"
    return f"1:{inv:.2g}"


def _sheet_dims(size: PaperSize, orientation: PaperOrientation) -> tuple[float, float]:
    w, h = PAPER_DIMENSIONS_MM.get(size, (420.0, 297.0))
    return (w, h) if orientation == "landscape" else (h, w)


def _hex_shade(hex_color: str, factor: float) -> str:
    hx = hex_color.lstrip("#")
    if len(hx) != 6:
        hx = "c2c8d1"
    r = int(hx[0:2], 16)
    g = int(hx[2:4], 16)
    b = int(hx[4:6], 16)
    r = max(0, min(255, int(r * factor)))
    g = max(0, min(255, int(g * factor)))
    b = max(0, min(255, int(b * factor)))
    return f"#{r:02x}{g:02x}{b:02x}"


def _extract_shaded_faces(
    tagged_shapes: list[tuple[TopoDS_Shape, Optional[str], Optional[str], str]],
    x_dir: np.ndarray,
    y_dir: np.ndarray,
    z_dir: np.ndarray,
) -> list[ShadedFace2D]:
    """Project B-Rep tessellation triangles into back-to-front Lambert-shaded 2D faces."""
    light = _normalize(z_dir * 0.72 + y_dir * 0.45 + x_dir * 0.35)
    tris: list[tuple[float, list[list[float]], str, Optional[str]]] = []

    for shape, comp_id, _bom, color in tagged_shapes:
        BRepMesh_IncrementalMesh(shape, 0.85, False, 0.55, True)
        exp = TopExp_Explorer(shape, TopAbs_FACE)
        while exp.More():
            face = TopoDS.Face_s(exp.Current())
            loc = TopLoc_Location()
            tri = BRep_Tool.Triangulation_s(face, loc)
            if tri is not None:
                trsf = loc.Transformation()
                rev = face.Orientation() == TopAbs_REVERSED
                n_nodes = tri.NbNodes()
                pts3 = np.empty((n_nodes, 3), dtype=float)
                for i in range(1, n_nodes + 1):
                    p = tri.Node(i).Transformed(trsf)
                    pts3[i - 1] = [p.X(), p.Y(), p.Z()]
                n_tris = tri.NbTriangles()
                for t_idx in range(1, n_tris + 1):
                    t = tri.Triangle(t_idx)
                    i1, i2, i3 = t.Get()
                    if rev:
                        i2, i3 = i3, i2
                    v1, v2, v3 = pts3[i1 - 1], pts3[i2 - 1], pts3[i3 - 1]
                    nvec = np.cross(v2 - v1, v3 - v1)
                    nlen = float(np.linalg.norm(nvec))
                    if nlen < 1e-8:
                        continue
                    nvec /= nlen
                    # Back-face cull triangles pointing away from viewer
                    if float(np.dot(nvec, z_dir)) <= -0.02:
                        continue
                    ndotl = max(0.0, float(np.dot(nvec, light)))
                    shade = 0.56 + 0.44 * ndotl
                    fill = _hex_shade(color, shade)
                    depth = float(np.dot((v1 + v2 + v3) / 3.0, z_dir))
                    p2d = [
                        [round(float(np.dot(v, x_dir)), 3), round(float(np.dot(v, y_dir)), 3)]
                        for v in (v1, v2, v3)
                    ]
                    tris.append((depth, p2d, fill, comp_id))
            exp.Next()

    # Sort back-to-front (ascending depth along view_dir)
    tris.sort(key=lambda item: item[0])
    return [
        ShadedFace2D(points=p2d, fill=fill, depth=round(depth, 3), component_id=cid)
        for depth, p2d, fill, cid in tris
    ]


def _compute_component_2d_bboxes(
    tagged_shapes: list[tuple[TopoDS_Shape, Optional[str], Optional[str], str]],
    x_dir: np.ndarray,
    y_dir: np.ndarray,
) -> list[tuple[Optional[str], Optional[str], float, float, float, float]]:
    """Precompute 2D projected bounding boxes of each component for fast balloon/edge attribution."""
    out = []
    for shape, comp_id, bom_item, _color in tagged_shapes:
        if not comp_id:
            continue
        BRepMesh_IncrementalMesh(shape, 0.8, False, 0.5, True)
        us: list[float] = []
        vs: list[float] = []
        exp = TopExp_Explorer(shape, TopAbs_FACE)
        while exp.More():
            face = TopoDS.Face_s(exp.Current())
            loc = TopLoc_Location()
            tri = BRep_Tool.Triangulation_s(face, loc)
            if tri is not None:
                trsf = loc.Transformation()
                for i in range(1, tri.NbNodes() + 1):
                    p = tri.Node(i).Transformed(trsf)
                    vec = np.array([p.X(), p.Y(), p.Z()])
                    us.append(float(np.dot(vec, x_dir)))
                    vs.append(float(np.dot(vec, y_dir)))
            exp.Next()
        if us:
            out.append((comp_id, bom_item, min(us) - 0.5, min(vs) - 0.5, max(us) + 0.5, max(vs) + 0.5))
    return out


def _attribute_component(
    u: float,
    v: float,
    comp_boxes: list[tuple[Optional[str], Optional[str], float, float, float, float]],
) -> tuple[Optional[str], Optional[str]]:
    if not comp_boxes:
        return None, None
    best = None
    best_area = float("inf")
    for cid, bom, u0, v0, u1, v1 in comp_boxes:
        if u0 <= u <= u1 and v0 <= v <= v1:
            area = (u1 - u0) * (v1 - v0)
            if area < best_area:
                best_area = area
                best = (cid, bom)
    return best if best is not None else (comp_boxes[0][0], comp_boxes[0][1])


def _run_hlr_projection(
    tagged_shapes: list[tuple[TopoDS_Shape, Optional[str], Optional[str], str]],
    x_dir: np.ndarray,
    y_dir: np.ndarray,
    z_dir: np.ndarray,
    include_hidden: bool = True,
    include_smooth: bool = True,
) -> tuple[list[DrawingCurve2D], list[SnapPoint2D], list[float]]:
    """Run real OpenCASCADE HLRBRep_Algo and extract classified 2D curves + snap points."""
    hlr = HLRBRep_Algo()
    for shape, _cid, _bom, _col in tagged_shapes:
        if not shape.IsNull():
            hlr.Add(shape)

    ax2 = gp_Ax2(
        gp_Pnt(0.0, 0.0, 0.0),
        gp_Dir(float(z_dir[0]), float(z_dir[1]), float(z_dir[2])),
        gp_Dir(float(x_dir[0]), float(x_dir[1]), float(x_dir[2])),
    )
    hlr.Projector(HLRAlgo_Projector(ax2))
    hlr.Update()
    hlr.Hide()

    hlr_shapes = HLRBRep_HLRToShape(hlr)
    comp_boxes = _compute_component_2d_bboxes(tagged_shapes, x_dir, y_dir) if len(tagged_shapes) > 1 else []
    single_cid = tagged_shapes[0][1] if len(tagged_shapes) == 1 else None
    single_bom = tagged_shapes[0][2] if len(tagged_shapes) == 1 else None

    layer_getters: list[tuple[CurveLayer, TopoDS_Shape]] = [
        ("visible_sharp", hlr_shapes.VCompound()),
        ("silhouette", hlr_shapes.OutLineVCompound()),
    ]
    if include_smooth:
        layer_getters.append(("visible_smooth", hlr_shapes.Rg1LineVCompound()))
    if include_hidden:
        layer_getters.append(("hidden_sharp", hlr_shapes.HCompound()))
        if include_smooth:
            layer_getters.append(("hidden_sharp", hlr_shapes.OutLineHCompound()))

    curves: list[DrawingCurve2D] = []
    raw_snaps: list[SnapPoint2D] = []
    min_u, min_v = float("inf"), float("inf")
    max_u, max_v = float("-inf"), float("-inf")
    c_idx = 0
    s_idx = 0

    def _update_bounds(u: float, v: float) -> None:
        nonlocal min_u, min_v, max_u, max_v
        if u < min_u:
            min_u = u
        if v < min_v:
            min_v = v
        if u > max_u:
            max_u = u
        if v > max_v:
            max_v = v

    for layer, comp in layer_getters:
        if comp is None or comp.IsNull():
            continue
        exp = TopExp_Explorer(comp, TopAbs_EDGE)
        while exp.More():
            edge = TopoDS.Edge_s(exp.Current())
            exp.Next()
            try:
                BRepLib.BuildCurve3d_s(edge)
                adaptor = BRepAdaptor_Curve(edge)
                u0 = adaptor.FirstParameter()
                u1 = adaptor.LastParameter()
                if not math.isfinite(u0) or not math.isfinite(u1) or abs(u1 - u0) < 1e-7:
                    continue
                ctype = adaptor.GetType()
                p_mid = adaptor.Value(0.5 * (u0 + u1))
                cid, bom = (
                    _attribute_component(p_mid.X(), p_mid.Y(), comp_boxes)
                    if comp_boxes
                    else (single_cid, single_bom)
                )

                if ctype == GeomAbs_Line:
                    pa = adaptor.Value(u0)
                    pb = adaptor.Value(u1)
                    ax_, ay_ = round(pa.X(), 4), round(pa.Y(), 4)
                    bx_, by_ = round(pb.X(), 4), round(pb.Y(), 4)
                    seg_len = math.hypot(bx_ - ax_, by_ - ay_)
                    if seg_len < 0.02:
                        continue
                    _update_bounds(ax_, ay_)
                    _update_bounds(bx_, by_)
                    c_idx += 1
                    curves.append(
                        DrawingCurve2D(
                            id=f"c{c_idx}",
                            layer=layer,
                            kind="line",
                            points=[[ax_, ay_], [bx_, by_]],
                            length=round(seg_len, 4),
                            component_id=cid,
                            bom_item_no=bom,
                        )
                    )
                    if layer in ("visible_sharp", "silhouette"):
                        for kind, sx, sy in [
                            ("vertex", ax_, ay_),
                            ("vertex", bx_, by_),
                            ("midpoint", round(0.5 * (ax_ + bx_), 4), round(0.5 * (ay_ + by_), 4)),
                        ]:
                            s_idx += 1
                            raw_snaps.append(
                                SnapPoint2D(
                                    id=f"s{s_idx}",
                                    kind=kind,  # type: ignore[arg-type]
                                    x=sx,
                                    y=sy,
                                    component_id=cid,
                                    bom_item_no=bom,
                                )
                            )
                elif ctype == GeomAbs_Circle:
                    circ = adaptor.Circle()
                    ctr = circ.Location()
                    r = float(circ.Radius())
                    cx, cy = round(ctr.X(), 4), round(ctr.Y(), 4)
                    sweep = abs(u1 - u0)
                    is_full = sweep >= (2.0 * math.pi - 1e-3)
                    n_seg = max(16, min(64, int(math.ceil(sweep / (math.pi / 18.0)))))
                    pts: list[list[float]] = []
                    for k in range(n_seg + 1):
                        t = u0 + (u1 - u0) * (k / n_seg)
                        pt = adaptor.Value(t)
                        px, py = round(pt.X(), 4), round(pt.Y(), 4)
                        pts.append([px, py])
                        _update_bounds(px, py)
                    p_start = adaptor.Value(u0)
                    p_end = adaptor.Value(u1)
                    a0 = math.atan2(p_start.Y() - cy, p_start.X() - cx)
                    a1 = math.atan2(p_end.Y() - cy, p_end.X() - cx)
                    c_idx += 1
                    curves.append(
                        DrawingCurve2D(
                            id=f"c{c_idx}",
                            layer=layer,
                            kind="circle" if is_full else "arc",
                            points=pts,
                            center=[cx, cy],
                            radius=round(r, 4),
                            start_angle=round(a0, 5),
                            end_angle=round(a1, 5),
                            length=round(r * sweep, 4),
                            component_id=cid,
                            bom_item_no=bom,
                        )
                    )
                    if layer in ("visible_sharp", "silhouette", "visible_smooth"):
                        s_idx += 1
                        raw_snaps.append(
                            SnapPoint2D(
                                id=f"s{s_idx}",
                                kind="center",
                                x=cx,
                                y=cy,
                                radius=round(r, 4),
                                component_id=cid,
                                bom_item_no=bom,
                            )
                        )
                        if is_full:
                            for qx, qy in [(cx + r, cy), (cx - r, cy), (cx, cy + r), (cx, cy - r)]:
                                s_idx += 1
                                raw_snaps.append(
                                    SnapPoint2D(
                                        id=f"s{s_idx}",
                                        kind="quadrant",
                                        x=round(qx, 4),
                                        y=round(qy, 4),
                                        radius=round(r, 4),
                                        component_id=cid,
                                        bom_item_no=bom,
                                    )
                                )
                        else:
                            for sx, sy in [(pts[0][0], pts[0][1]), (pts[-1][0], pts[-1][1])]:
                                s_idx += 1
                                raw_snaps.append(
                                    SnapPoint2D(
                                        id=f"s{s_idx}",
                                        kind="vertex",
                                        x=sx,
                                        y=sy,
                                        radius=round(r, 4),
                                        component_id=cid,
                                        bom_item_no=bom,
                                    )
                                )
                else:
                    # Ellipse / B-Spline: adaptive discretization
                    pts = []
                    try:
                        deflec = GCPnts_UniformDeflection(adaptor, 0.12)
                        if deflec.IsDone() and deflec.NbPoints() >= 2:
                            for k in range(1, deflec.NbPoints() + 1):
                                pt = deflec.Value(k)
                                px, py = round(pt.X(), 4), round(pt.Y(), 4)
                                pts.append([px, py])
                                _update_bounds(px, py)
                    except Exception:
                        pts = []
                    if len(pts) < 2:
                        n_seg = 24 if ctype == GeomAbs_Ellipse else 28
                        for k in range(n_seg + 1):
                            pt = adaptor.Value(u0 + (u1 - u0) * (k / n_seg))
                            px, py = round(pt.X(), 4), round(pt.Y(), 4)
                            pts.append([px, py])
                            _update_bounds(px, py)
                    if len(pts) >= 2:
                        poly_len = sum(
                            math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
                            for i in range(len(pts) - 1)
                        )
                        if poly_len < 0.02:
                            continue
                        c_idx += 1
                        curves.append(
                            DrawingCurve2D(
                                id=f"c{c_idx}",
                                layer=layer,
                                kind="polyline",
                                points=pts,
                                length=round(poly_len, 4),
                                component_id=cid,
                                bom_item_no=bom,
                            )
                        )
                        if layer in ("visible_sharp", "silhouette"):
                            for sx, sy in [(pts[0][0], pts[0][1]), (pts[-1][0], pts[-1][1])]:
                                s_idx += 1
                                raw_snaps.append(
                                    SnapPoint2D(
                                        id=f"s{s_idx}",
                                        kind="vertex",
                                        x=sx,
                                        y=sy,
                                        component_id=cid,
                                        bom_item_no=bom,
                                    )
                                )
            except Exception:
                continue

    # Deduplicate snap points (prefer 'center' > 'vertex' > 'quadrant' > 'midpoint')
    priority = {"center": 0, "vertex": 1, "quadrant": 2, "midpoint": 3}
    raw_snaps.sort(key=lambda sp: (priority.get(sp.kind, 9), -(sp.radius or 0.0)))
    snaps: list[SnapPoint2D] = []
    for sp in raw_snaps:
        dup = False
        for existing in snaps:
            if abs(existing.x - sp.x) < 0.08 and abs(existing.y - sp.y) < 0.08:
                if existing.kind == sp.kind or (existing.kind == "center" and sp.kind != "center"):
                    dup = True
                    break
        if not dup:
            snaps.append(sp)

    if not math.isfinite(min_u):
        bbox = [0.0, 0.0, 0.0, 0.0]
    else:
        bbox = [round(min_u, 3), round(min_v, 3), round(max_u, 3), round(max_v, 3)]
    return curves, snaps, bbox


def _hatch_planar_face_2d(
    face: TopoDS_Face,
    x_dir: np.ndarray,
    y_dir: np.ndarray,
    angle_deg: float,
    spacing: float,
    part_index: int,
    component_id: Optional[str],
) -> list[HatchSegment2D]:
    """Generate exact clipped diagonal hatch segments across a planar cut face (handles inner holes)."""
    # Extract all outer + inner boundary edge segments of the planar face in 2D (u, v)
    edges_2d: list[tuple[float, float, float, float]] = []
    exp = TopExp_Explorer(face, TopAbs_EDGE)
    while exp.More():
        edge = TopoDS.Edge_s(exp.Current())
        exp.Next()
        try:
            adaptor = BRepAdaptor_Curve(edge)
            u0, u1 = adaptor.FirstParameter(), adaptor.LastParameter()
            if not math.isfinite(u0) or not math.isfinite(u1):
                continue
            n_pts = 2 if adaptor.GetType() == GeomAbs_Line else 24
            prev = None
            for k in range(n_pts + 1):
                pt = adaptor.Value(u0 + (u1 - u0) * (k / n_pts))
                v3 = np.array([pt.X(), pt.Y(), pt.Z()])
                pu, pv = float(np.dot(v3, x_dir)), float(np.dot(v3, y_dir))
                if prev is not None:
                    edges_2d.append((prev[0], prev[1], pu, pv))
                prev = (pu, pv)
        except Exception:
            continue

    if len(edges_2d) < 3:
        return []

    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    # Rotate all edges into hatch frame where hatch lines are horizontal (y' = const)
    rot_edges: list[tuple[float, float, float, float]] = []
    ymin, ymax = float("inf"), float("-inf")
    for x1, y1, x2, y2 in edges_2d:
        rx1, ry1 = x1 * ca + y1 * sa, -x1 * sa + y1 * ca
        rx2, ry2 = x2 * ca + y2 * sa, -x2 * sa + y2 * ca
        rot_edges.append((rx1, ry1, rx2, ry2))
        ymin = min(ymin, ry1, ry2)
        ymax = max(ymax, ry1, ry2)

    if not math.isfinite(ymin) or (ymax - ymin) < 0.2:
        return []

    hatches: list[HatchSegment2D] = []
    y_val = math.floor(ymin / spacing) * spacing + spacing * 0.5
    while y_val < ymax:
        xs: list[float] = []
        for rx1, ry1, rx2, ry2 in rot_edges:
            if (ry1 <= y_val < ry2) or (ry2 <= y_val < ry1):
                if abs(ry2 - ry1) > 1e-10:
                    t = (y_val - ry1) / (ry2 - ry1)
                    xs.append(rx1 + t * (rx2 - rx1))
        xs.sort()
        # Even-odd pairing automatically skips inner holes!
        for i in range(0, len(xs) - 1, 2):
            xa, xb = xs[i], xs[i + 1]
            if xb - xa > 0.15:
                # Rotate back to 2D drawing coordinates
                u1 = xa * ca - y_val * sa
                v1 = xa * sa + y_val * ca
                u2 = xb * ca - y_val * sa
                v2 = xb * sa + y_val * ca
                hatches.append(
                    HatchSegment2D(
                        x1=round(u1, 3),
                        y1=round(v1, 3),
                        x2=round(u2, 3),
                        y2=round(v2, 3),
                        part_index=part_index,
                        component_id=component_id,
                    )
                )
        y_val += spacing
    return hatches


def _clip_segment_to_circle(
    x1: float, y1: float, x2: float, y2: float, cx: float, cy: float, r: float
) -> Optional[tuple[float, float, float, float]]:
    """Analytically clip a 2D line segment to the interior of circle (cx, cy, r)."""
    dx, dy = x2 - x1, y2 - y1
    fx, fy = x1 - cx, y1 - cy
    a = dx * dx + dy * dy
    if a < 1e-12:
        return None
    b = 2.0 * (fx * dx + fy * dy)
    c = fx * fx + fy * fy - r * r
    disc = b * b - 4.0 * a * c
    if disc < 0.0:
        return None
    sqrt_d = math.sqrt(disc)
    t1 = (-b - sqrt_d) / (2.0 * a)
    t2 = (-b + sqrt_d) / (2.0 * a)
    ta = max(0.0, t1)
    tb = min(1.0, t2)
    if tb - ta < 1e-6:
        return None
    return (
        x1 + ta * dx - cx,
        y1 + ta * dy - cy,
        x1 + tb * dx - cx,
        y1 + tb * dy - cy,
    )


class DrawingEngine:
    """Manages Multi-Sheet 2D Technical Drawings backed by live OpenCASCADE HLR."""

    def __init__(self) -> None:
        self.drawing_id = "dwg_active"
        self.name = "Bracket_Engineering_Drawings.ddwg"
        self.sheets: list[DrawingSheet] = []
        self.active_sheet_id = "sheet_1"
        self._initialized = False
        self._lazy_builder = None

    def _get_part_revision(self) -> str:
        resp = part_engine.get_response()
        sig = (
            f"p:{len(resp.features)}:{resp.rollback_index}:{resp.material_id}:"
            f"{resp.parameters}:{round(resp.physical_properties.mass_g, 3) if resp.physical_properties else 0}"
        )
        return hashlib.md5(sig.encode()).hexdigest()[:10]

    def _get_assembly_revision(self) -> str:
        comps = assembly_engine.components
        sig = (
            f"a:{len(comps)}:{round(assembly_engine.explode_factor, 3)}:"
            + "|".join(
                f"{c.instance_id}:{c.suppressed}:{[round(x, 2) for x in c.position]}:{[round(x, 3) for x in c.quaternion]}"
                for c in comps
            )
        )
        return hashlib.md5(sig.encode()).hexdigest()[:10]

    def _source_revision(self, source: ViewSource) -> str:
        return self._get_part_revision() if source == "part" else self._get_assembly_revision()

    def _collect_source_shapes(
        self, source: ViewSource
    ) -> list[tuple[TopoDS_Shape, Optional[str], Optional[str], str]]:
        """Collect live OpenCASCADE shapes tagged with (shape, component_id, bom_item_no, hex_color)."""
        if source == "part":
            resp = part_engine.get_response()
            mat = material_library.get(resp.material_id)
            color = mat.appearance.color
            out = []
            for b in resp.bodies:
                shp = part_engine.get_active_occ_shape(b.body_id)
                b_col = b.appearance.color if b.appearance else color
                out.append((shp, b.body_id, "1", b_col))
            return out

        # Assembly (normal or exploded)
        _, _, bom_parts = assembly_engine._compute_boms_and_physics()
        bom_by_part = {r.part_id: r.item_no for r in bom_parts}
        explode = assembly_engine.explode_factor if source == "assembly" else max(0.85, assembly_engine.explode_factor)
        out = []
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
            col = custom_app.color if custom_app else mat.appearance.color
            out.append((w_shape, c.instance_id, bom_by_part.get(c.part_id, "?"), col))
        return out

    def _compute_standard_view(
        self,
        view_id: str,
        name: str,
        label: str,
        view_type: str,
        source: ViewSource,
        orientation: ViewOrientation,
        scale: float,
        style: ViewStyle,
        show_tangent_edges: bool,
        x: float,
        y: float,
        parent_view_id: Optional[str] = None,
        projection_direction: Optional[str] = None,
    ) -> DrawingView:
        tagged = self._collect_source_shapes(source)
        x_dir, y_dir, z_dir = _orientation_frame(orientation)
        curves, snaps, bbox = _run_hlr_projection(
            tagged,
            x_dir,
            y_dir,
            z_dir,
            include_hidden=(style == "hidden_lines"),
            include_smooth=show_tangent_edges,
        )
        shaded = _extract_shaded_faces(tagged, x_dir, y_dir, z_dir) if style == "shaded" else []

        # Center projected coordinates around bbox center so view.x / view.y is the true geometric center!
        cu = 0.5 * (bbox[0] + bbox[2])
        cv = 0.5 * (bbox[1] + bbox[3])
        if abs(cu) > 1e-6 or abs(cv) > 1e-6:
            for c in curves:
                c.points = [[round(p[0] - cu, 4), round(p[1] - cv, 4)] for p in c.points]
                if c.center:
                    c.center = [round(c.center[0] - cu, 4), round(c.center[1] - cv, 4)]
            for s in snaps:
                s.x = round(s.x - cu, 4)
                s.y = round(s.y - cv, 4)
            for sf in shaded:
                sf.points = [[round(p[0] - cu, 3), round(p[1] - cv, 3)] for p in sf.points]
            bbox = [
                round(bbox[0] - cu, 3),
                round(bbox[1] - cv, 3),
                round(bbox[2] - cu, 3),
                round(bbox[3] - cv, 3),
            ]

        return DrawingView(
            id=view_id,
            name=name,
            label=label,
            view_type=view_type,  # type: ignore[arg-type]
            source=source,
            orientation=orientation,
            scale=scale,
            scale_label=_format_scale_label(scale),
            style=style,
            show_tangent_edges=show_tangent_edges,
            x=round(x, 2),
            y=round(y, 2),
            parent_view_id=parent_view_id,
            projection_direction=projection_direction,  # type: ignore[arg-type]
            bbox_model=bbox,
            curves=curves,
            snap_points=snaps,
            hatches=[],
            shaded_faces=shaded,
            source_revision=self._source_revision(source),
            stale=False,
        )

    def _compute_section_view(
        self,
        parent: DrawingView,
        view_id: str,
        sec_def: SectionLineDef,
        x: float,
        y: float,
        scale: float,
        style: ViewStyle,
    ) -> DrawingView:
        """Exact OpenCASCADE BRepAlgoAPI_Cut section slicing + diagonal hatching + HLR."""
        tagged = self._collect_source_shapes(parent.source)
        px_dir, py_dir, pz_dir = _orientation_frame(parent.orientation)

        # Compute parent's original unshifted 3D center offset so parent model coords align to world!
        # Re-evaluate raw bbox center in parent frame
        raw_curves, _, raw_bbox = _run_hlr_projection(tagged, px_dir, py_dir, pz_dir, include_hidden=False, include_smooth=False)
        parent_cu = 0.5 * (raw_bbox[0] + raw_bbox[2])
        parent_cv = 0.5 * (raw_bbox[1] + raw_bbox[3])

        u1, v1 = sec_def.x1 + parent_cu, sec_def.y1 + parent_cv
        u2, v2 = sec_def.x2 + parent_cu, sec_def.y2 + parent_cv
        du, dv = u2 - u1, v2 - v1
        llen = math.hypot(du, dv)
        if llen < 1e-4:
            du, dv, llen = 0.0, 1.0, 1.0
        t_dir = _normalize((du / llen) * px_dir + (dv / llen) * py_dir)
        # Cut normal perpendicular to cutting line and parent view direction
        cut_normal = _normalize(np.cross(pz_dir, t_dir))
        if sec_def.flip:
            cut_normal = -cut_normal

        # 3D anchor point on cutting plane
        mid_u, mid_v = 0.5 * (u1 + u2), 0.5 * (v1 + v2)
        plane_pt = mid_u * px_dir + mid_v * py_dir

        # Section view frame: looking FROM +cut_normal toward -cut_normal (the kept half!)
        sec_z = cut_normal
        sec_x = t_dir
        sec_y = _normalize(np.cross(sec_z, sec_x))

        # Construct a massive half-space solid on the +cut_normal side to cut away
        big = 2000.0
        # Build box in local frame centered at plane_pt + (big/2)*cut_normal
        box_ax3 = gp_Ax3(
            gp_Pnt(float(plane_pt[0]), float(plane_pt[1]), float(plane_pt[2])),
            gp_Dir(float(cut_normal[0]), float(cut_normal[1]), float(cut_normal[2])),
            gp_Dir(float(sec_x[0]), float(sec_x[1]), float(sec_x[2])),
        )
        trsf = gp_Trsf()
        trsf.SetTransformation(box_ax3)
        trsf.Invert()
        halfspace_local = cq.Workplane("XY").box(big, big, big, centered=(True, True, False)).val().wrapped
        from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
        halfspace = BRepBuilderAPI_Transform(halfspace_local, trsf, True).Shape()

        cut_tagged: list[tuple[TopoDS_Shape, Optional[str], Optional[str], str]] = []
        hatches: list[HatchSegment2D] = []
        hatch_angles = [45.0, -45.0, 30.0, -60.0, 60.0, -30.0]
        hatch_spacings = [3.2, 2.6, 3.6, 2.4, 3.0, 2.8]

        for idx, (shape, cid, bom, col) in enumerate(tagged):
            try:
                cut_op = BRepAlgoAPI_Cut(shape, halfspace)
                cut_op.Build()
                if not cut_op.IsDone():
                    continue
                sliced = cut_op.Shape()
                if sliced.IsNull():
                    continue
                cut_tagged.append((sliced, cid, bom, col))

                # Find planar cross-section faces lying right on the cutting plane
                exp = TopExp_Explorer(sliced, TopAbs_FACE)
                while exp.More():
                    face = TopoDS.Face_s(exp.Current())
                    exp.Next()
                    try:
                        surf = BRepAdaptor_Surface(face, True)
                        if surf.GetType() != GeomAbs_Plane:
                            continue
                        pln = surf.Plane()
                        p_loc = pln.Location()
                        f_norm = pln.Axis().Direction()
                        fn = np.array([f_norm.X(), f_norm.Y(), f_norm.Z()])
                        fp = np.array([p_loc.X(), p_loc.Y(), p_loc.Z()])
                        dist = abs(float(np.dot(fp - plane_pt, cut_normal)))
                        if abs(float(np.dot(fn, cut_normal))) > 0.995 and dist < 0.15:
                            ang = hatch_angles[idx % len(hatch_angles)]
                            spc = hatch_spacings[idx % len(hatch_spacings)]
                            hatches.extend(_hatch_planar_face_2d(face, sec_x, sec_y, ang, spc, idx, cid))
                    except Exception:
                        continue
            except Exception:
                continue

        if not cut_tagged:
            cut_tagged = tagged

        curves, snaps, bbox = _run_hlr_projection(
            cut_tagged,
            sec_x,
            sec_y,
            sec_z,
            include_hidden=(style == "hidden_lines"),
            include_smooth=True,
        )
        shaded = _extract_shaded_faces(cut_tagged, sec_x, sec_y, sec_z) if style == "shaded" else []

        cu = 0.5 * (bbox[0] + bbox[2])
        cv = 0.5 * (bbox[1] + bbox[3])
        if abs(cu) > 1e-6 or abs(cv) > 1e-6:
            for c in curves:
                c.points = [[round(p[0] - cu, 4), round(p[1] - cv, 4)] for p in c.points]
                if c.center:
                    c.center = [round(c.center[0] - cu, 4), round(c.center[1] - cv, 4)]
            for s in snaps:
                s.x = round(s.x - cu, 4)
                s.y = round(s.y - cv, 4)
            for h in hatches:
                h.x1 = round(h.x1 - cu, 3)
                h.y1 = round(h.y1 - cv, 3)
                h.x2 = round(h.x2 - cu, 3)
                h.y2 = round(h.y2 - cv, 3)
            for sf in shaded:
                sf.points = [[round(p[0] - cu, 3), round(p[1] - cv, 3)] for p in sf.points]
            bbox = [
                round(bbox[0] - cu, 3),
                round(bbox[1] - cv, 3),
                round(bbox[2] - cu, 3),
                round(bbox[3] - cv, 3),
            ]

        return DrawingView(
            id=view_id,
            name=f"Section {sec_def.label}-{sec_def.label}",
            label=f"SECTION {sec_def.label}-{sec_def.label} ({_format_scale_label(scale)})",
            view_type="section",
            source=parent.source,
            orientation=parent.orientation,
            scale=scale,
            scale_label=_format_scale_label(scale),
            style=style,
            show_tangent_edges=True,
            x=round(x, 2),
            y=round(y, 2),
            parent_view_id=parent.id,
            section_line=sec_def,
            bbox_model=bbox,
            curves=curves,
            snap_points=snaps,
            hatches=hatches,
            shaded_faces=shaded,
            source_revision=self._source_revision(parent.source),
            stale=False,
        )

    def _compute_detail_view(
        self,
        parent: DrawingView,
        view_id: str,
        det_def: DetailCircleDef,
        x: float,
        y: float,
        scale: float,
    ) -> DrawingView:
        """Exact circular clipping + magnification of a parent view region."""
        cx, cy, r = det_def.cx, det_def.cy, det_def.radius
        clipped_curves: list[DrawingCurve2D] = []
        c_idx = 0

        for curve in parent.curves:
            pts = curve.points
            if len(pts) < 2:
                continue
            # Clip each segment of the curve/polyline against circle (cx, cy, r)
            acc: list[list[float]] = []
            for i in range(len(pts) - 1):
                res = _clip_segment_to_circle(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], cx, cy, r)
                if res is not None:
                    ax, ay, bx, by = res
                    if acc and math.hypot(acc[-1][0] - ax, acc[-1][1] - ay) < 0.05:
                        acc.append([round(bx, 4), round(by, 4)])
                    else:
                        if len(acc) >= 2:
                            c_idx += 1
                            clipped_curves.append(
                                DrawingCurve2D(
                                    id=f"dc{c_idx}",
                                    layer=curve.layer,
                                    kind="line" if len(acc) == 2 else "polyline",
                                    points=acc,
                                    center=[round(curve.center[0] - cx, 4), round(curve.center[1] - cy, 4)]
                                    if curve.center
                                    else None,
                                    radius=curve.radius,
                                    component_id=curve.component_id,
                                    bom_item_no=curve.bom_item_no,
                                )
                            )
                        acc = [[round(ax, 4), round(ay, 4)], [round(bx, 4), round(by, 4)]]
                else:
                    if len(acc) >= 2:
                        c_idx += 1
                        clipped_curves.append(
                            DrawingCurve2D(
                                id=f"dc{c_idx}",
                                layer=curve.layer,
                                kind="line" if len(acc) == 2 else "polyline",
                                points=acc,
                                center=[round(curve.center[0] - cx, 4), round(curve.center[1] - cy, 4)]
                                if curve.center
                                else None,
                                radius=curve.radius,
                                component_id=curve.component_id,
                                bom_item_no=curve.bom_item_no,
                            )
                        )
                    acc = []
            if len(acc) >= 2:
                c_idx += 1
                clipped_curves.append(
                    DrawingCurve2D(
                        id=f"dc{c_idx}",
                        layer=curve.layer,
                        kind="line" if len(acc) == 2 else "polyline",
                        points=acc,
                        center=[round(curve.center[0] - cx, 4), round(curve.center[1] - cy, 4)]
                        if curve.center
                        else None,
                        radius=curve.radius,
                        component_id=curve.component_id,
                        bom_item_no=curve.bom_item_no,
                    )
                )

        clipped_snaps: list[SnapPoint2D] = []
        for s in parent.snap_points:
            if math.hypot(s.x - cx, s.y - cy) <= r + 0.05:
                clipped_snaps.append(
                    SnapPoint2D(
                        id=f"d_{s.id}",
                        kind=s.kind,
                        x=round(s.x - cx, 4),
                        y=round(s.y - cy, 4),
                        radius=s.radius,
                        component_id=s.component_id,
                        bom_item_no=s.bom_item_no,
                    )
                )

        clipped_hatches: list[HatchSegment2D] = []
        for h in parent.hatches:
            res = _clip_segment_to_circle(h.x1, h.y1, h.x2, h.y2, cx, cy, r)
            if res is not None:
                clipped_hatches.append(
                    HatchSegment2D(
                        x1=round(res[0], 3),
                        y1=round(res[1], 3),
                        x2=round(res[2], 3),
                        y2=round(res[3], 3),
                        part_index=h.part_index,
                        component_id=h.component_id,
                    )
                )

        return DrawingView(
            id=view_id,
            name=f"Detail {det_def.label}",
            label=f"DETAIL {det_def.label} ({_format_scale_label(scale)})",
            view_type="detail",
            source=parent.source,
            orientation=parent.orientation,
            scale=scale,
            scale_label=_format_scale_label(scale),
            style=parent.style,
            show_tangent_edges=parent.show_tangent_edges,
            x=round(x, 2),
            y=round(y, 2),
            parent_view_id=parent.id,
            detail_circle=det_def,
            bbox_model=[-round(r, 3), -round(r, 3), round(r, 3), round(r, 3)],
            curves=clipped_curves,
            snap_points=clipped_snaps,
            hatches=clipped_hatches,
            shaded_faces=[],
            source_revision=parent.source_revision,
            stale=False,
        )

    def _build_default_sheets(self) -> None:
        """Build 2 production-grade default A3 Landscape sheets: Part Drawing + Assembly BOM Drawing."""
        part_resp = part_engine.get_response()
        part_mass_str = (
            f"{part_resp.physical_properties.mass_g:.1f} g"
            if part_resp.physical_properties
            else "—"
        )
        today = date.today().isoformat()

        # --- SHEET 1: Machined Bracket Part Drawing (ISO First-Angle A3) ---
        v_front = self._compute_standard_view(
            view_id="view_front",
            name="Front View",
            label="FRONT (1:1)",
            view_type="base",
            source="part",
            orientation="front",
            scale=1.0,
            style="hidden_lines",
            show_tangent_edges=True,
            x=122.0,
            y=95.0,
        )
        v_top = self._compute_standard_view(
            view_id="view_top",
            name="Top View",
            label="TOP (1:1)",
            view_type="projected",
            source="part",
            orientation="top",
            scale=1.0,
            style="hidden_lines",
            show_tangent_edges=True,
            x=122.0,
            y=206.0,
            parent_view_id="view_front",
            projection_direction="bottom",
        )
        v_left = self._compute_standard_view(
            view_id="view_right",
            name="Side View",
            label="LEFT (1:1)",
            view_type="projected",
            source="part",
            orientation="left",
            scale=1.0,
            style="hidden_lines",
            show_tangent_edges=True,
            x=248.0,
            y=95.0,
            parent_view_id="view_front",
            projection_direction="right",
        )
        v_iso = self._compute_standard_view(
            view_id="view_iso",
            name="Isometric View",
            label="ISOMETRIC (1:1.5)",
            view_type="projected",
            source="part",
            orientation="iso",
            scale=0.68,
            style="shaded",
            show_tangent_edges=True,
            x=348.0,
            y=90.0,
            parent_view_id="view_front",
            projection_direction="iso",
        )

        # Starter associative dimensions from real HLR bbox & circle snaps
        fb = v_front.bbox_model
        tb = v_top.bbox_model
        starter_dims: list[DrawingDimension] = [
            DrawingDimension(
                id="dim_1",
                view_id="view_front",
                dim_type="linear_h",
                p1=[fb[0], fb[3]],
                p2=[fb[2], fb[3]],
                text_offset=[0.0, -14.0],
                value=round(fb[2] - fb[0], 3),
                precision=2,
                tolerance_type="symmetric",
                tol_plus=0.1,
                tol_minus=0.1,
            ),
            DrawingDimension(
                id="dim_2",
                view_id="view_front",
                dim_type="linear_v",
                p1=[fb[0], fb[1]],
                p2=[fb[0], fb[3]],
                text_offset=[-18.0, 0.0],
                value=round(fb[3] - fb[1], 3),
                precision=2,
            ),
            DrawingDimension(
                id="dim_3",
                view_id="view_top",
                dim_type="linear_v",
                p1=[tb[0], tb[1]],
                p2=[tb[0], tb[3]],
                text_offset=[-18.0, 0.0],
                value=round(tb[3] - tb[1], 3),
                precision=2,
            ),
        ]
        starter_centers: list[CenterAnnotation] = []
        # Find main bore circle in Front view for Ø dimension + centermark
        front_circles = [s for s in v_front.snap_points if s.kind == "center" and (s.radius or 0) >= 6.0]
        if front_circles:
            bore = max(front_circles, key=lambda s: s.radius or 0.0)
            r = bore.radius or 9.0
            starter_dims.append(
                DrawingDimension(
                    id="dim_4",
                    view_id="view_front",
                    dim_type="diameter",
                    p1=[bore.x, bore.y],
                    p2=[round(bore.x + r * 0.707, 3), round(bore.y + r * 0.707, 3)],
                    text_offset=[22.0, -16.0],
                    value=round(r * 2.0, 3),
                    precision=2,
                    prefix="Ø",
                    tolerance_type="asymmetric",
                    tol_plus=0.02,
                    tol_minus=0.0,
                )
            )
            starter_centers.append(
                CenterAnnotation(
                    id="cm_1",
                    view_id="view_front",
                    kind="centermark",
                    p1=[bore.x, bore.y],
                    radius=r + 3.0,
                )
            )
        # Add centermarks on mounting holes in Top view
        top_holes = [s for s in v_top.snap_points if s.kind == "center" and 2.5 <= (s.radius or 0) <= 6.5][:4]
        for idx, h in enumerate(top_holes, start=2):
            starter_centers.append(
                CenterAnnotation(
                    id=f"cm_{idx}",
                    view_id="view_top",
                    kind="centermark",
                    p1=[h.x, h.y],
                    radius=(h.radius or 3.5) + 2.5,
                )
            )

        sheet1 = DrawingSheet(
            id="sheet_1",
            name="Sheet 1 — Part",
            paper_size="A3",
            orientation="landscape",
            width_mm=420.0,
            height_mm=297.0,
            projection_standard="first_angle",
            title_block=TitleBlockData(
                title=part_resp.name.replace(".dprt", "").replace("_", " ").upper(),
                drawing_no="DWG-6061-01",
                material=part_resp.material,
                mass=part_mass_str,
                scale="1:1",
                author="Datum CAD",
                date=today,
                revision="A",
            ),
            views=[v_front, v_top, v_left, v_iso],
            dimensions=starter_dims,
            center_annotations=starter_centers,
            notes=[
                LeaderNote(
                    id="note_1",
                    view_id="view_front",
                    kind="surface_finish",
                    anchor_sheet=[122.0, 95.0 - fb[3]],
                    elbow_sheet=[160.0, 44.0],
                    text="MACHINED DATUM FACE",
                    symbol_code="Ra 1.6",
                )
            ],
            balloons=[],
            bom_table=BomTablePlacement(visible=False, x=230.0, y=14.0, mode="parts_only", rows=[]),
        )

        # --- SHEET 2: Assembly Exploded Drawing + BOM Table + Balloons ---
        asm_resp = assembly_engine.solve_and_build_response()
        asm_mass_str = (
            f"{asm_resp.physical_properties.mass_g:.1f} g"
            if asm_resp.physical_properties
            else "—"
        )
        v_asm_exp = self._compute_standard_view(
            view_id="view_asm_exploded",
            name="Exploded Isometric",
            label="EXPLODED ASSEMBLY (1:1.5)",
            view_type="base",
            source="assembly_exploded",
            orientation="iso",
            scale=0.68,
            style="shaded",
            show_tangent_edges=True,
            x=152.0,
            y=152.0,
        )
        v_asm_front = self._compute_standard_view(
            view_id="view_asm_front",
            name="Assembly Front",
            label="ASSEMBLED FRONT (1:1.5)",
            view_type="base",
            source="assembly",
            orientation="front",
            scale=0.68,
            style="no_hidden_lines",
            show_tangent_edges=True,
            x=330.0,
            y=158.0,
        )

        # Auto-generate crisp starter Balloons for each BOM item on the Exploded Isometric view!
        starter_balloons: list[BalloonCallout] = []
        seen_items: set[str] = set()
        bom_name_map = {r.item_no: r.part_name for r in asm_resp.bom_parts_only}
        # Pick one representative curve midpoint per BOM item
        item_anchors: list[tuple[str, str, float, float]] = []
        for c in v_asm_exp.curves:
            if c.bom_item_no and c.bom_item_no not in seen_items and c.component_id and len(c.points) >= 2:
                seen_items.add(c.bom_item_no)
                mp = c.points[len(c.points) // 2]
                item_anchors.append((c.bom_item_no, c.component_id, mp[0], mp[1]))
        item_anchors.sort(key=lambda x: int(x[0]) if x[0].isdigit() else 99)

        balloon_offsets = [(-58.0, -48.0), (54.0, -52.0), (62.0, -14.0), (-64.0, 32.0), (58.0, 44.0)]
        for idx, (item_no, comp_id, au, av) in enumerate(item_anchors):
            sx = v_asm_exp.x + au * v_asm_exp.scale
            sy = v_asm_exp.y - av * v_asm_exp.scale
            ox, oy = balloon_offsets[idx % len(balloon_offsets)]
            starter_balloons.append(
                BalloonCallout(
                    id=f"bal_{idx + 1}",
                    view_id=v_asm_exp.id,
                    component_id=comp_id,
                    item_no=item_no,
                    part_name=bom_name_map.get(item_no, comp_id),
                    anchor_model=[au, av],
                    bubble_sheet=[round(sx + ox * 0.55, 1), round(sy + oy * 0.55, 1)],
                )
            )

        sheet2 = DrawingSheet(
            id="sheet_2",
            name="Sheet 2 — Assembly & BOM",
            paper_size="A3",
            orientation="landscape",
            width_mm=420.0,
            height_mm=297.0,
            projection_standard="first_angle",
            title_block=TitleBlockData(
                title="BRACKET PIVOT ASSEMBLY",
                drawing_no="ASM-6061-01",
                material="Multi-Material (See BOM)",
                mass=asm_mass_str,
                scale="1:1.5",
                author="Datum CAD",
                date=today,
                revision="A",
            ),
            views=[v_asm_exp, v_asm_front],
            dimensions=[],
            center_annotations=[],
            notes=[],
            balloons=starter_balloons,
            bom_table=BomTablePlacement(
                visible=True,
                x=232.0,
                y=14.0,
                mode="parts_only",
                rows=asm_resp.bom_parts_only,
            ),
        )

        self.sheets = [sheet1, sheet2]
        self.active_sheet_id = "sheet_1"
        self._initialized = True

    def set_lazy_builder(self, builder_fn) -> None:
        self._lazy_builder = builder_fn
        self._initialized = False

    def ensure_initialized(self) -> None:
        if not self._initialized:
            if self._lazy_builder is not None:
                fn = self._lazy_builder
                self._lazy_builder = None
                fn()
            else:
                self._build_default_sheets()

    def _get_sheet(self, sheet_id: str) -> DrawingSheet:
        self.ensure_initialized()
        for s in self.sheets:
            if s.id == sheet_id:
                return s
        raise KeyError(f"Drawing sheet '{sheet_id}' not found.")

    def _get_view(self, sheet: DrawingSheet, view_id: str) -> DrawingView:
        for v in sheet.views:
            if v.id == view_id:
                return v
        raise KeyError(f"Drawing view '{view_id}' not found.")

    def get_document(self) -> DrawingDocumentResponse:
        self.ensure_initialized()
        part_rev = self._get_part_revision()
        asm_rev = self._get_assembly_revision()
        any_stale = False
        for sh in self.sheets:
            for v in sh.views:
                curr = part_rev if v.source == "part" else asm_rev
                v.stale = bool(v.source_revision and v.source_revision != curr)
                if v.stale:
                    any_stale = True
        return DrawingDocumentResponse(
            drawing_id=self.drawing_id,
            name=self.name,
            active_sheet_id=self.active_sheet_id,
            sheets=self.sheets,
            is_stale=any_stale,
            part_revision=part_rev,
            assembly_revision=asm_rev,
        )

    def reset(self) -> DrawingDocumentResponse:
        self._lazy_builder = None
        self._initialized = False
        self._build_default_sheets()
        return self.get_document()

    def update_all_views(self) -> DrawingDocumentResponse:
        """Re-project all views across all sheets from live Part & Assembly OCCT solids."""
        self.ensure_initialized()
        part_resp = part_engine.get_response()
        asm_resp = assembly_engine.solve_and_build_response()

        for sh in self.sheets:
            # Refresh BOM table rows if visible
            if sh.bom_table.visible:
                sh.bom_table.rows = (
                    asm_resp.bom_structured
                    if sh.bom_table.mode == "structured"
                    else asm_resp.bom_parts_only
                )
            # Refresh views in dependency order (base/projected first, then section/detail)
            view_map: dict[str, DrawingView] = {}
            new_views: list[DrawingView] = []
            for v in sh.views:
                if v.view_type in ("base", "projected"):
                    rebuilt = self._compute_standard_view(
                        view_id=v.id,
                        name=v.name,
                        label=v.label,
                        view_type=v.view_type,
                        source=v.source,
                        orientation=v.orientation,
                        scale=v.scale,
                        style=v.style,
                        show_tangent_edges=v.show_tangent_edges,
                        x=v.x,
                        y=v.y,
                        parent_view_id=v.parent_view_id,
                        projection_direction=v.projection_direction,
                    )
                    view_map[rebuilt.id] = rebuilt
                    new_views.append(rebuilt)
                elif v.view_type == "section" and v.parent_view_id and v.section_line:
                    parent = view_map.get(v.parent_view_id) or next((pv for pv in sh.views if pv.id == v.parent_view_id), None)
                    if parent:
                        rebuilt = self._compute_section_view(
                            parent, v.id, v.section_line, v.x, v.y, v.scale, v.style
                        )
                        view_map[rebuilt.id] = rebuilt
                        new_views.append(rebuilt)
                elif v.view_type == "detail" and v.parent_view_id and v.detail_circle:
                    parent = view_map.get(v.parent_view_id) or next((pv for pv in sh.views if pv.id == v.parent_view_id), None)
                    if parent:
                        rebuilt = self._compute_detail_view(
                            parent, v.id, v.detail_circle, v.x, v.y, v.scale
                        )
                        view_map[rebuilt.id] = rebuilt
                        new_views.append(rebuilt)
            sh.views = new_views

            # Sync title block mass/material
            has_asm = any(v.source != "part" for v in sh.views)
            if has_asm and asm_resp.physical_properties:
                sh.title_block.mass = f"{asm_resp.physical_properties.mass_g:.1f} g"
            elif part_resp.physical_properties:
                sh.title_block.mass = f"{part_resp.physical_properties.mass_g:.1f} g"
                sh.title_block.material = part_resp.material

        return self.get_document()

    # --- Sheet Management ---
    def add_sheet(self, req: CreateSheetRequest) -> DrawingDocumentResponse:
        self.ensure_initialized()
        w, h = _sheet_dims(req.paper_size, req.orientation)
        sid = f"sheet_{uuid.uuid4().hex[:6]}"
        idx = len(self.sheets) + 1
        part_resp = part_engine.get_response()
        sh = DrawingSheet(
            id=sid,
            name=req.name or f"Sheet {idx}",
            paper_size=req.paper_size,
            orientation=req.orientation,
            width_mm=w,
            height_mm=h,
            projection_standard=req.projection_standard,
            title_block=TitleBlockData(
                title=part_resp.name.replace(".dprt", "").upper(),
                drawing_no=f"DWG-6061-0{idx}",
                material=part_resp.material,
                mass=f"{part_resp.physical_properties.mass_g:.1f} g" if part_resp.physical_properties else "—",
                scale="1:1",
                date=date.today().isoformat(),
            ),
        )
        self.sheets.append(sh)
        self.active_sheet_id = sid
        return self.get_document()

    def update_sheet(self, sheet_id: str, req: UpdateSheetRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        if req.name is not None:
            sh.name = req.name
        if req.paper_size is not None:
            sh.paper_size = req.paper_size
        if req.orientation is not None:
            sh.orientation = req.orientation
        if req.paper_size is not None or req.orientation is not None:
            sh.width_mm, sh.height_mm = _sheet_dims(sh.paper_size, sh.orientation)
        if req.projection_standard is not None:
            sh.projection_standard = req.projection_standard
        if req.title_block is not None:
            sh.title_block = req.title_block
        if req.bom_table is not None:
            bt = req.bom_table
            if bt.visible:
                _, structured, parts_only = assembly_engine._compute_boms_and_physics()
                bt.rows = structured if bt.mode == "structured" else parts_only
            sh.bom_table = bt
        return self.get_document()

    def delete_sheet(self, sheet_id: str) -> DrawingDocumentResponse:
        self.ensure_initialized()
        if len(self.sheets) <= 1:
            raise ValueError("Cannot delete the last remaining drawing sheet.")
        self.sheets = [s for s in self.sheets if s.id != sheet_id]
        if self.active_sheet_id == sheet_id:
            self.active_sheet_id = self.sheets[0].id
        return self.get_document()

    # --- View Creation & Editing ---
    def add_base_view(self, sheet_id: str, req: CreateBaseViewRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        vid = f"view_{uuid.uuid4().hex[:6]}"
        label = req.label or f"{req.orientation.upper()} ({_format_scale_label(req.scale)})"
        v = self._compute_standard_view(
            view_id=vid,
            name=f"{req.orientation.capitalize()} View",
            label=label,
            view_type="base",
            source=req.source,
            orientation=req.orientation,
            scale=req.scale,
            style=req.style,
            show_tangent_edges=req.show_tangent_edges,
            x=req.x,
            y=req.y,
        )
        sh.views.append(v)
        return self.get_document()

    def add_projected_view(self, sheet_id: str, req: CreateProjectedViewRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        parent = self._get_view(sh, req.parent_view_id)
        ori = _projected_orientation(parent.orientation, req.direction, sh.projection_standard)
        dist = req.distance_mm
        nx, ny = parent.x, parent.y
        if req.direction == "right":
            nx += dist
        elif req.direction == "left":
            nx -= dist
        elif req.direction == "top":
            ny -= dist
        elif req.direction == "bottom":
            ny += dist
        elif req.direction == "iso":
            nx += dist * 0.85
            ny -= dist * 0.65

        style = req.style or ("shaded" if req.direction == "iso" else parent.style)
        vid = f"view_{uuid.uuid4().hex[:6]}"
        v = self._compute_standard_view(
            view_id=vid,
            name=f"{ori.capitalize()} Projected",
            label=f"{ori.upper()} ({_format_scale_label(parent.scale)})",
            view_type="projected",
            source=parent.source,
            orientation=ori,
            scale=parent.scale,
            style=style,
            show_tangent_edges=parent.show_tangent_edges,
            x=nx,
            y=ny,
            parent_view_id=parent.id,
            projection_direction=req.direction,
        )
        sh.views.append(v)
        return self.get_document()

    def add_section_view(self, sheet_id: str, req: CreateSectionViewRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        parent = self._get_view(sh, req.parent_view_id)
        vid = f"sec_{uuid.uuid4().hex[:6]}"
        sec_def = SectionLineDef(
            label=req.label.upper() or "A",
            x1=req.x1,
            y1=req.y1,
            x2=req.x2,
            y2=req.y2,
            flip=req.flip,
        )
        v = self._compute_section_view(
            parent=parent,
            view_id=vid,
            sec_def=sec_def,
            x=req.x,
            y=req.y,
            scale=req.scale or parent.scale,
            style=req.style,
        )
        sh.views.append(v)
        return self.get_document()

    def add_detail_view(self, sheet_id: str, req: CreateDetailViewRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        parent = self._get_view(sh, req.parent_view_id)
        vid = f"det_{uuid.uuid4().hex[:6]}"
        det_def = DetailCircleDef(
            label=req.label.upper() or "B",
            cx=req.cx,
            cy=req.cy,
            radius=max(3.0, req.radius),
        )
        v = self._compute_detail_view(
            parent=parent,
            view_id=vid,
            det_def=det_def,
            x=req.x,
            y=req.y,
            scale=req.scale,
        )
        sh.views.append(v)
        return self.get_document()

    def update_view(self, sheet_id: str, view_id: str, req: UpdateViewRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        v = self._get_view(sh, view_id)
        old_x, old_y = v.x, v.y
        needs_reproject = False

        if req.x is not None:
            v.x = round(req.x, 2)
        if req.y is not None:
            v.y = round(req.y, 2)

        # Keep orthogonally projected children aligned when parent base view moves!
        dx, dy = v.x - old_x, v.y - old_y
        if abs(dx) > 1e-4 or abs(dy) > 1e-4:
            for child in sh.views:
                if child.parent_view_id == v.id and child.view_type == "projected":
                    if child.projection_direction in ("right", "left"):
                        child.y = round(child.y + dy, 2)
                    elif child.projection_direction in ("top", "bottom"):
                        child.x = round(child.x + dx, 2)
            # Also enforce alignment if moving a projected child directly
            if v.view_type == "projected" and v.parent_view_id:
                parent = next((p for p in sh.views if p.id == v.parent_view_id), None)
                if parent:
                    if v.projection_direction in ("right", "left"):
                        v.y = parent.y
                    elif v.projection_direction in ("top", "bottom"):
                        v.x = parent.x

        if req.scale is not None and abs(req.scale - v.scale) > 1e-5:
            v.scale = max(0.1, min(10.0, req.scale))
            v.scale_label = _format_scale_label(v.scale)
        if req.style is not None and req.style != v.style:
            v.style = req.style
            needs_reproject = True
        if req.show_tangent_edges is not None and req.show_tangent_edges != v.show_tangent_edges:
            v.show_tangent_edges = req.show_tangent_edges
            needs_reproject = True
        if req.label is not None:
            v.label = req.label

        if needs_reproject and v.view_type in ("base", "projected"):
            rebuilt = self._compute_standard_view(
                view_id=v.id,
                name=v.name,
                label=v.label,
                view_type=v.view_type,
                source=v.source,
                orientation=v.orientation,
                scale=v.scale,
                style=v.style,
                show_tangent_edges=v.show_tangent_edges,
                x=v.x,
                y=v.y,
                parent_view_id=v.parent_view_id,
                projection_direction=v.projection_direction,
            )
            sh.views = [rebuilt if item.id == v.id else item for item in sh.views]

        return self.get_document()

    def delete_view(self, sheet_id: str, view_id: str) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.views = [v for v in sh.views if v.id != view_id]
        sh.dimensions = [d for d in sh.dimensions if d.view_id != view_id]
        sh.center_annotations = [c for c in sh.center_annotations if c.view_id != view_id]
        sh.balloons = [b for b in sh.balloons if b.view_id != view_id]
        return self.get_document()

    # --- Annotations: Dimensions, Centers, Notes, Balloons ---
    def add_dimension(self, sheet_id: str, req: CreateDimensionRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        dim = DrawingDimension(id=f"dim_{uuid.uuid4().hex[:6]}", **req.model_dump())
        sh.dimensions.append(dim)
        return self.get_document()

    def update_dimension(self, sheet_id: str, dim_id: str, req: UpdateDimensionRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        for d in sh.dimensions:
            if d.id == dim_id:
                for field, val in req.model_dump(exclude_none=True).items():
                    setattr(d, field, val)
                return self.get_document()
        raise KeyError(f"Dimension '{dim_id}' not found.")

    def delete_dimension(self, sheet_id: str, dim_id: str) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.dimensions = [d for d in sh.dimensions if d.id != dim_id]
        return self.get_document()

    def add_center(self, sheet_id: str, req: CreateCenterRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.center_annotations.append(CenterAnnotation(id=f"ctr_{uuid.uuid4().hex[:6]}", **req.model_dump()))
        return self.get_document()

    def delete_center(self, sheet_id: str, center_id: str) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.center_annotations = [c for c in sh.center_annotations if c.id != center_id]
        return self.get_document()

    def add_note(self, sheet_id: str, req: CreateNoteRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.notes.append(LeaderNote(id=f"note_{uuid.uuid4().hex[:6]}", **req.model_dump()))
        return self.get_document()

    def update_note(self, sheet_id: str, note_id: str, req: UpdateNoteRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        for n in sh.notes:
            if n.id == note_id:
                for field, val in req.model_dump(exclude_none=True).items():
                    setattr(n, field, val)
                return self.get_document()
        raise KeyError(f"Note '{note_id}' not found.")

    def delete_note(self, sheet_id: str, note_id: str) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.notes = [n for n in sh.notes if n.id != note_id]
        return self.get_document()

    def add_balloon(self, sheet_id: str, req: CreateBalloonRequest) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        # Resolve BOM item_no and part_name from live assembly BOM
        _, _, bom_parts = assembly_engine._compute_boms_and_physics()
        bom_by_part = {r.part_id: (r.item_no, r.part_name) for r in bom_parts}
        comp = next((c for c in assembly_engine.components if c.instance_id == req.component_id), None)
        item_no = req.item_no or "?"
        part_name = req.part_name or req.component_id
        if comp and comp.part_id in bom_by_part:
            item_no, part_name = bom_by_part[comp.part_id]
        sh.balloons.append(
            BalloonCallout(
                id=f"bal_{uuid.uuid4().hex[:6]}",
                view_id=req.view_id,
                component_id=req.component_id,
                item_no=item_no,
                part_name=part_name,
                anchor_model=req.anchor_model,
                bubble_sheet=req.bubble_sheet,
            )
        )
        return self.get_document()

    def delete_balloon(self, sheet_id: str, balloon_id: str) -> DrawingDocumentResponse:
        sh = self._get_sheet(sheet_id)
        sh.balloons = [b for b in sh.balloons if b.id != balloon_id]
        return self.get_document()


drawing_engine = DrawingEngine()
