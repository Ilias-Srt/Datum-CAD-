"""Deterministic top-down OpenCASCADE parametric Part regeneration engine.

ALL 3D solid geometry, B-Rep booleans, dress-up features, work geometry,
topological matching, and previews are computed with real OpenCASCADE (OCP).
"""

from __future__ import annotations

import copy
import math
import uuid
from typing import Any, Mapping, Optional

import cadquery as cq
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common, BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge,
    BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakeWire,
    BRepBuilderAPI_Transform,
)
from OCP.BRepFilletAPI import BRepFilletAPI_MakeChamfer, BRepFilletAPI_MakeFillet
from OCP.BRepOffsetAPI import (
    BRepOffsetAPI_DraftAngle,
    BRepOffsetAPI_MakePipe,
    BRepOffsetAPI_MakeThickSolid,
    BRepOffsetAPI_ThruSections,
)
from OCP.BRepPrimAPI import (
    BRepPrimAPI_MakeCone,
    BRepPrimAPI_MakeCylinder,
    BRepPrimAPI_MakePrism,
    BRepPrimAPI_MakeRevol,
)
from OCP.GC import GC_MakeArcOfCircle, GC_MakeCircle
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Cylinder, GeomAbs_Line, GeomAbs_Plane
from OCP.gp import gp_Ax1, gp_Ax2, gp_Ax3, gp_Dir, gp_Pln, gp_Pnt, gp_Trsf, gp_Vec
from OCP.ShapeFix import ShapeFix_Shape
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_SOLID
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Edge, TopoDS_Face, TopoDS_Shape, TopoDS_Wire
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape, TopTools_ListOfShape

from kernel.expression_eval import evaluate_expression
from kernel.materials import material_library
from kernel.physical_props import compute_physical_properties
from kernel.sketch_solver import solve_sketch
from kernel.tessellator import tessellate_shape
from kernel.topo_matcher import (
    edge_signature,
    face_signature,
    find_tangent_edge_loop,
    get_indexed_edges,
    get_indexed_faces,
    resolve_edge_ref,
    resolve_face_ref,
    resolve_vertex_ref,
)
from models.geometry import (
    FeaturePreviewResponse,
    PartFeatureNode,
    PartParameter,
    PartResponse,
    TessellatedBody,
)
from models.materials import PbrAppearance, PhysicalPropertiesReport
from models.part_features import (
    FeatureCreateRequest,
    FeaturePreviewRequest,
    FeatureRecord,
    FeatureUpdateRequest,
    ISO_METRIC_HOLES,
    TopologyRef,
    TopologySignature,
    WorkAxisData,
    WorkPlaneData,
    WorkPointData,
)
from models.sketch import GlobalParameter, PointRef, SketchConstraint, SketchDocument, SketchEntity, SketchPlane


def _norm3(v: list[float]) -> list[float]:
    m = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2)
    if m < 1e-9:
        return [0.0, 0.0, 1.0]
    return [v[0] / m, v[1] / m, v[2] / m]


def _cross3(a: list[float], b: list[float]) -> list[float]:
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def _dot3(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _orthonormal_basis(normal: list[float]) -> tuple[list[float], list[float], list[float]]:
    n = _norm3(normal)
    ref = [0.0, 0.0, 1.0] if abs(n[2]) < 0.9 else [0.0, 1.0, 0.0]
    u = _norm3(_cross3(ref, n))
    v = _norm3(_cross3(n, u))
    return u, v, n


def _uv_to_pnt(plane: SketchPlane, u: float, v: float) -> gp_Pnt:
    return gp_Pnt(
        plane.origin[0] + u * plane.u_axis[0] + v * plane.v_axis[0],
        plane.origin[1] + u * plane.u_axis[1] + v * plane.v_axis[1],
        plane.origin[2] + u * plane.u_axis[2] + v * plane.v_axis[2],
    )


def _eval_num(val: Any, param_map: Mapping[str, float], default: float = 0.0) -> float:
    if val is None:
        return default
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return default
        return evaluate_expression(s, param_map)
    return default


def _fix_shape(shape: TopoDS_Shape) -> TopoDS_Shape:
    try:
        fixer = ShapeFix_Shape(shape)
        fixer.Perform()
        fixed = fixer.Shape()
        if not fixed.IsNull():
            return fixed
    except Exception:
        pass
    return shape


def _poly_to_wire(plane: SketchPlane, pts: list[list[float]], closed: bool = True) -> TopoDS_Wire:
    wb = BRepBuilderAPI_MakeWire()
    n = len(pts)
    if n < 2:
        raise ValueError("Wire requires at least 2 points")
    limit = n if closed else n - 1
    for i in range(limit):
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        if math.hypot(p2[0] - p1[0], p2[1] - p1[1]) < 1e-5:
            continue
        edge = BRepBuilderAPI_MakeEdge(_uv_to_pnt(plane, p1[0], p1[1]), _uv_to_pnt(plane, p2[0], p2[1])).Edge()
        wb.Add(edge)
    if not wb.IsDone():
        raise ValueError("Failed to construct OpenCASCADE wire from sketch loop")
    return wb.Wire()


def _sketch_profile_to_wire_exact(plane: SketchPlane, entities: list[SketchEntity], poly: list[list[float]]) -> TopoDS_Wire:
    """Use exact analytical circle wire if profile is a single circle, otherwise exact polyline wire."""
    if len(entities) == 1 and entities[0].type == "circle":
        c = entities[0]
        cx, cy, r = c.cx or 0.0, c.cy or 0.0, abs(c.r or 1.0)
        ax2 = gp_Ax2(
            _uv_to_pnt(plane, cx, cy),
            gp_Dir(*plane.normal),
            gp_Dir(*plane.u_axis),
        )
        circ = GC_MakeCircle(ax2, r).Value()
        edge = BRepBuilderAPI_MakeEdge(circ).Edge()
        wb = BRepBuilderAPI_MakeWire(edge)
        return wb.Wire()
    return _poly_to_wire(plane, poly, closed=True)


def _sketch_to_occ_faces(sk: SketchDocument, profile_indices: Optional[list[int]] = None) -> list[TopoDS_Face]:
    """Convert solved closed profiles of a SketchDocument into real OpenCASCADE TopoDS_Face objects."""
    if not sk.profiles:
        raise ValueError(f"Sketch '{sk.name}' has no closed watertight profiles")

    selected = (
        [sk.profiles[i] for i in profile_indices if 0 <= i < len(sk.profiles)]
        if profile_indices
        else list(sk.profiles)
    )
    if not selected:
        selected = [sk.profiles[0]]

    ent_map = {e.id: e for e in sk.entities}
    occ_faces: list[TopoDS_Face] = []
    pln = gp_Pln(gp_Ax3(gp_Pnt(*sk.plane.origin), gp_Dir(*sk.plane.normal), gp_Dir(*sk.plane.u_axis)))

    for prof in selected:
        prof_ents = [ent_map[eid] for eid in prof.entity_ids if eid in ent_map]
        outer_wire = _sketch_profile_to_wire_exact(sk.plane, prof_ents, prof.outer)
        fb = BRepBuilderAPI_MakeFace(pln, outer_wire, True)
        for hole_poly in prof.holes:
            if len(hole_poly) >= 3:
                # Reverse hole wire orientation for inner cut-out on plane
                hole_wire = _poly_to_wire(sk.plane, list(reversed(hole_poly)), closed=True)
                fb.Add(hole_wire)
        if not fb.IsDone():
            raise ValueError(f"Failed to construct planar face for profile {prof.profile_id}")
        occ_faces.append(fb.Face())
    return occ_faces


def _sketch_to_open_wire(sk: SketchDocument) -> TopoDS_Wire:
    """Convert non-construction entities of a sketch into an ordered OpenCASCADE wire (for Sweep path / Rib)."""
    active = [e for e in sk.entities if not e.construction and e.type != "point"]
    if not active:
        raise ValueError(f"Sketch '{sk.name}' contains no curve entities for path/rib")
    wb = BRepBuilderAPI_MakeWire()
    for ent in active:
        if ent.type == "line":
            p1 = _uv_to_pnt(sk.plane, ent.x1 or 0.0, ent.y1 or 0.0)
            p2 = _uv_to_pnt(sk.plane, ent.x2 or 0.0, ent.y2 or 0.0)
            if p1.Distance(p2) > 1e-5:
                wb.Add(BRepBuilderAPI_MakeEdge(p1, p2).Edge())
        elif ent.type == "arc":
            cx, cy, r = ent.cx or 0.0, ent.cy or 0.0, abs(ent.r or 1.0)
            a1 = ent.start_angle or 0.0
            a2 = ent.end_angle if ent.end_angle is not None else math.pi * 0.5
            sweep = a2 - a1
            while sweep <= 0:
                sweep += 2 * math.pi
            am = a1 + 0.5 * sweep
            p1 = _uv_to_pnt(sk.plane, cx + r * math.cos(a1), cy + r * math.sin(a1))
            pm = _uv_to_pnt(sk.plane, cx + r * math.cos(am), cy + r * math.sin(am))
            p2 = _uv_to_pnt(sk.plane, cx + r * math.cos(a2), cy + r * math.sin(a2))
            arc_curve = GC_MakeArcOfCircle(p1, pm, p2).Value()
            wb.Add(BRepBuilderAPI_MakeEdge(arc_curve).Edge())
        elif ent.type == "circle":
            cx, cy, r = ent.cx or 0.0, ent.cy or 0.0, abs(ent.r or 1.0)
            ax2 = gp_Ax2(_uv_to_pnt(sk.plane, cx, cy), gp_Dir(*sk.plane.normal), gp_Dir(*sk.plane.u_axis))
            wb.Add(BRepBuilderAPI_MakeEdge(GC_MakeCircle(ax2, r).Value()).Edge())
        elif ent.type == "spline" and ent.points and len(ent.points) >= 2:
            for i in range(len(ent.points) - 1):
                p1 = _uv_to_pnt(sk.plane, ent.points[i][0], ent.points[i][1])
                p2 = _uv_to_pnt(sk.plane, ent.points[i + 1][0], ent.points[i + 1][1])
                if p1.Distance(p2) > 1e-5:
                    wb.Add(BRepBuilderAPI_MakeEdge(p1, p2).Edge())
    if not wb.IsDone():
        raise ValueError(f"Sketch '{sk.name}' path curves must form a connected wire")
    return wb.Wire()


def _boolean_apply(
    bodies: dict[str, tuple[str, TopoDS_Shape]],
    tool: TopoDS_Shape,
    operation: str,
    target_body_id: Optional[str] = None,
    new_body_name: str = "Solid",
) -> str:
    """Apply Join / Cut / Intersect / New Solid cleanly on the bodies registry."""
    if operation == "new_solid" or not bodies:
        idx = 0
        while f"B{idx}" in bodies:
            idx += 1
        bid = f"B{idx}"
        bodies[bid] = (new_body_name if idx > 0 else "Machined Bracket", _fix_shape(tool))
        return bid

    bid = target_body_id if (target_body_id and target_body_id in bodies) else next(iter(bodies.keys()))
    bname, base = bodies[bid]

    if operation == "join":
        algo = BRepAlgoAPI_Fuse(base, tool)
        algo.Build()
        if not algo.IsDone():
            raise ValueError("OpenCASCADE Boolean Fuse failed")
        bodies[bid] = (bname, _fix_shape(algo.Shape()))
    elif operation == "cut":
        algo = BRepAlgoAPI_Cut(base, tool)
        algo.Build()
        if not algo.IsDone():
            raise ValueError("OpenCASCADE Boolean Cut failed")
        bodies[bid] = (bname, _fix_shape(algo.Shape()))
    elif operation == "intersect":
        algo = BRepAlgoAPI_Common(base, tool)
        algo.Build()
        if not algo.IsDone():
            raise ValueError("OpenCASCADE Boolean Intersect failed")
        bodies[bid] = (bname, _fix_shape(algo.Shape()))
    else:
        raise ValueError(f"Unsupported boolean operation: {operation}")
    return bid


def _build_tapered_prism(face: TopoDS_Face, direction: list[float], dist: float, taper_deg: float) -> TopoDS_Shape:
    """Extrude a planar face with optional draft/taper angle."""
    d = _norm3(direction)
    vec = gp_Vec(d[0] * dist, d[1] * dist, d[2] * dist)
    solid = BRepPrimAPI_MakePrism(face, vec).Shape()
    if abs(taper_deg) < 1e-3:
        return solid

    # Apply true OpenCASCADE DraftAngle to side walls relative to start face plane
    try:
        ad = BRepAdaptor_Surface(face, True)
        pln = ad.Plane()
        pull_dir = gp_Dir(d[0], d[1], d[2])
        draft = BRepOffsetAPI_DraftAngle(solid)
        for _, f in get_indexed_faces(solid):
            fad = BRepAdaptor_Surface(f, True)
            if fad.GetType() == GeomAbs_Plane:
                fn = fad.Plane().Axis().Direction()
                if abs(fn.X() * d[0] + fn.Y() * d[1] + fn.Z() * d[2]) < 0.15:
                    draft.Add(f, pull_dir, math.radians(taper_deg), pln)
            elif fad.GetType() == GeomAbs_Cylinder:
                draft.Add(f, pull_dir, math.radians(taper_deg), pln)
        draft.Build()
        if draft.IsDone():
            return draft.Shape()
    except Exception:
        pass
    return solid


def _build_hole_tool_solid(
    origin: list[float],
    direction: list[float],
    hole_type: str,
    diameter: float,
    depth: float,
    cbore_dia: float = 0.0,
    cbore_depth: float = 0.0,
    csk_dia: float = 0.0,
    csk_angle_deg: float = 90.0,
    drill_point: str = "flat",
) -> TopoDS_Shape:
    """Build exact OpenCASCADE drill solid (Simple / Counterbore / Countersink + optional 118° tip)."""
    d = _norm3(direction)
    r = max(diameter * 0.5, 0.25)
    # Start slightly above the entry face so boolean cut is clean and coplanar-free
    lead = 1.0
    start_pt = [origin[0] - d[0] * lead, origin[1] - d[1] * lead, origin[2] - d[2] * lead]
    ax_main = gp_Ax2(gp_Pnt(*start_pt), gp_Dir(*d))
    tool: TopoDS_Shape = BRepPrimAPI_MakeCylinder(ax_main, r, depth + lead).Shape()

    # Optional 118° drill point cone at bottom of blind hole
    if drill_point == "118_deg":
        tip_half_angle = math.radians(118.0 * 0.5)
        tip_h = r / math.tan(tip_half_angle)
        tip_origin = [origin[0] + d[0] * depth, origin[1] + d[1] * depth, origin[2] + d[2] * depth]
        ax_tip = gp_Ax2(gp_Pnt(*tip_origin), gp_Dir(*d))
        cone_tip = BRepPrimAPI_MakeCone(ax_tip, r, 0.001, tip_h).Shape()
        fuse = BRepAlgoAPI_Fuse(tool, cone_tip)
        fuse.Build()
        if fuse.IsDone():
            tool = fuse.Shape()

    if hole_type == "counterbore" and cbore_dia > diameter and cbore_depth > 0.05:
        cb_r = cbore_dia * 0.5
        ax_cb = gp_Ax2(gp_Pnt(*start_pt), gp_Dir(*d))
        cb_cyl = BRepPrimAPI_MakeCylinder(ax_cb, cb_r, cbore_depth + lead).Shape()
        fuse = BRepAlgoAPI_Fuse(tool, cb_cyl)
        fuse.Build()
        if fuse.IsDone():
            tool = fuse.Shape()

    elif hole_type == "countersink" and csk_dia > diameter:
        csk_r = csk_dia * 0.5
        half_ang = math.radians(max(20.0, min(160.0, csk_angle_deg)) * 0.5)
        csk_h = (csk_r - r) / math.tan(half_ang)
        if csk_h > 0.05:
            # Extend cone upward by `lead` along -d so top rim cleanly cuts face
            top_r = csk_r + lead * math.tan(half_ang)
            ax_csk = gp_Ax2(gp_Pnt(*start_pt), gp_Dir(*d))
            csk_cone = BRepPrimAPI_MakeCone(ax_csk, top_r, r, csk_h + lead).Shape()
            fuse = BRepAlgoAPI_Fuse(tool, csk_cone)
            fuse.Build()
            if fuse.IsDone():
                tool = fuse.Shape()

    return tool


def _origin_plane_frame(origin_id: str) -> tuple[list[float], list[float], list[float], list[float]]:
    if origin_id == "PLANE_XZ":
        return ([0.0, 0.0, 0.0], [0.0, -1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0])
    if origin_id == "PLANE_YZ":
        return ([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0])
    return ([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0])


def _origin_axis_frame(axis_id: str) -> tuple[list[float], list[float]]:
    if axis_id == "AXIS_X":
        return ([0.0, 0.0, 0.0], [1.0, 0.0, 0.0])
    if axis_id == "AXIS_Y":
        return ([0.0, 0.0, 0.0], [0.0, 1.0, 0.0])
    return ([0.0, 0.0, 0.0], [0.0, 0.0, 1.0])


def _make_rect_sketch_entities(
    prefix: str, x1: float, y1: float, x2: float, y2: float, w_expr: str, h_expr: str
) -> tuple[list[SketchEntity], list[SketchConstraint]]:
    l1, l2, l3, l4 = f"{prefix}L1", f"{prefix}L2", f"{prefix}L3", f"{prefix}L4"
    ents = [
        SketchEntity(id=l1, type="line", x1=x1, y1=y1, x2=x2, y2=y1),
        SketchEntity(id=l2, type="line", x1=x2, y1=y1, x2=x2, y2=y2),
        SketchEntity(id=l3, type="line", x1=x2, y1=y2, x2=x1, y2=y2),
        SketchEntity(id=l4, type="line", x1=x1, y1=y2, x2=x1, y2=y1),
    ]
    cons = [
        SketchConstraint(id=f"{prefix}c1", type="coincident", point_refs=[PointRef(entity_id=l1, point_type="end"), PointRef(entity_id=l2, point_type="start")]),
        SketchConstraint(id=f"{prefix}c2", type="coincident", point_refs=[PointRef(entity_id=l2, point_type="end"), PointRef(entity_id=l3, point_type="start")]),
        SketchConstraint(id=f"{prefix}c3", type="coincident", point_refs=[PointRef(entity_id=l3, point_type="end"), PointRef(entity_id=l4, point_type="start")]),
        SketchConstraint(id=f"{prefix}c4", type="coincident", point_refs=[PointRef(entity_id=l4, point_type="end"), PointRef(entity_id=l1, point_type="start")]),
        SketchConstraint(id=f"{prefix}c5", type="horizontal", entity_ids=[l1]),
        SketchConstraint(id=f"{prefix}c6", type="horizontal", entity_ids=[l3]),
        SketchConstraint(id=f"{prefix}c7", type="vertical", entity_ids=[l2]),
        SketchConstraint(id=f"{prefix}c8", type="vertical", entity_ids=[l4]),
        SketchConstraint(id=f"{prefix}d1", type="distance", entity_ids=[l1], expression=w_expr),
        SketchConstraint(id=f"{prefix}d2", type="distance", entity_ids=[l2], expression=h_expr),
    ]
    return ents, cons


class ParametricPartEngine:
    """Manages a complete parametric 3D Part document with OpenCASCADE regeneration & Undo/Redo."""

    def __init__(self) -> None:
        self.part_id = "demo_bracket_6061"
        self.name = "Bracket_6061_T6.dprt"
        self.part_material_id = "al_6061_t6"
        self.body_materials: dict[str, str] = {}
        self.body_appearances: dict[str, PbrAppearance] = {}
        self.face_appearances: dict[str, PbrAppearance] = {}
        self.material = "Aluminum 6061-T6"
        self.density = 2.70
        self.parameters: list[PartParameter] = []
        self.user_parameters: list[GlobalParameter] = []
        self.features: list[FeatureRecord] = []
        self.rollback_index: int = 0

        self._undo_stack: list[dict[str, Any]] = []
        self._redo_stack: list[dict[str, Any]] = []

        # Cached evaluation artifacts
        self._bodies_occ: dict[str, tuple[str, TopoDS_Shape]] = {}
        self._sketches_resolved: dict[str, SketchDocument] = {}
        self._work_planes: list[WorkPlaneData] = []
        self._work_axes: list[WorkAxisData] = []
        self._work_points: list[WorkPointData] = []
        self._cached_response: Optional[PartResponse] = None

        self.reset_to_default_bracket()

    # ------------------------------------------------------------------
    # Default Parametric Bracket Initialization
    # ------------------------------------------------------------------

    def reset_to_default_bracket(self) -> PartResponse:
        self._undo_stack.clear()
        self._redo_stack.clear()
        self.part_material_id = "al_6061_t6"
        self.body_materials.clear()
        self.body_appearances.clear()
        self.face_appearances.clear()
        default_mat = material_library.get(self.part_material_id)
        self.material = default_mat.name
        self.density = default_mat.density_g_cm3

        self.parameters = [
            PartParameter(name="base_length", value=110.0, unit="mm", comment="Overall X span", min_value=60, max_value=240),
            PartParameter(name="base_width", value=72.0, unit="mm", comment="Overall Y depth", min_value=45, max_value=180),
            PartParameter(name="thickness", value=14.0, unit="mm", comment="Wall & plate thickness", min_value=8, max_value=30),
            PartParameter(name="flange_height", value=64.0, unit="mm", comment="Vertical flange Z height", min_value=40, max_value=140),
            PartParameter(name="boss_od", value=36.0, unit="mm", comment="Boss outer diameter", min_value=20, max_value=60),
            PartParameter(name="boss_protrusion", value=12.0, unit="mm", comment="Boss protrusion depth", min_value=4, max_value=35),
            PartParameter(name="bore_id", value=18.0, unit="mm", comment="Precision through-bore ID", min_value=8, max_value=45),
            PartParameter(name="corner_fillet", value=8.0, unit="mm", comment="Outer corner fillet radius", min_value=1, max_value=20),
            PartParameter(name="junction_fillet", value=5.0, unit="mm", comment="L-junction structural fillet", min_value=1, max_value=14),
            PartParameter(name="boss_chamfer", value=1.8, unit="mm", comment="Boss front 45° chamfer", min_value=0.5, max_value=5),
        ]
        self.user_parameters = [
            GlobalParameter(name="base_w", value=80.0, unit="mm", comment="User sketch width", is_user=True),
            GlobalParameter(name="wall", value=4.0, unit="mm", comment="Nominal wall thickness", is_user=True),
            GlobalParameter(name="hole_d", value=6.5, unit="mm", comment="Clearance hole diameter", is_user=True),
        ]

        # Build the machined bracket using real editable parametric features!
        base_ents, base_cons = _make_rect_sketch_entities("B", -55.0, -36.0, 55.0, 36.0, "base_length", "base_width")
        # Anchor center symmetrically via horizontal/vertical distance from origin
        base_cons.extend([
            SketchConstraint(id="B_ox", type="horizontal_distance", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="BL1", point_type="start")], expression="base_length / 2"),
            SketchConstraint(id="B_oy", type="vertical_distance", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="BL1", point_type="start")], expression="base_width / 2"),
        ])

        flange_ents, flange_cons = _make_rect_sketch_entities("F", -55.0, 22.0, 55.0, 36.0, "base_length", "thickness")
        flange_cons.extend([
            SketchConstraint(id="F_ox", type="horizontal_distance", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="FL1", point_type="start")], expression="base_length / 2"),
            SketchConstraint(id="F_oy", type="vertical_distance", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="FL3", point_type="start")], expression="base_width / 2"),
        ])

        boss_circle = SketchEntity(id="BC1", type="circle", cx=0.0, cy=41.0, r=18.0)
        boss_cons = [
            SketchConstraint(id="BC_d", type="diameter", entity_ids=["BC1"], expression="boss_od"),
            SketchConstraint(id="BC_x", type="vertical", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="BC1", point_type="center")]),
            SketchConstraint(id="BC_z", type="vertical_distance", point_refs=[PointRef(entity_id="ORIGIN", point_type="origin"), PointRef(entity_id="BC1", point_type="center")], expression="thickness + (flange_height - thickness) * 0.54"),
        ]

        csk_pts = [
            SketchEntity(id="HP1", type="point", x=-39.0, y=-21.0),
            SketchEntity(id="HP2", type="point", x=39.0, y=-21.0),
            SketchEntity(id="HP3", type="point", x=-39.0, y=6.0),
            SketchEntity(id="HP4", type="point", x=39.0, y=6.0),
        ]

        xy_plane = SketchPlane(plane_id="PLANE_XY", name="XY Plane", source_kind="origin", source_id="PLANE_XY")
        flange_front_plane = SketchPlane(
            plane_id="FACE_FLANGE_FRONT",
            name="Flange Front Face",
            source_kind="face",
            source_id="FLANGE_FRONT",
            origin=[0.0, 22.0, 0.0],
            normal=[0.0, -1.0, 0.0],
            u_axis=[1.0, 0.0, 0.0],
            v_axis=[0.0, 0.0, 1.0],
        )
        base_top_plane = SketchPlane(
            plane_id="FACE_BASE_TOP",
            name="Base Top Face",
            source_kind="face",
            source_id="BASE_TOP",
            origin=[0.0, 0.0, 14.0],
            normal=[0.0, 0.0, 1.0],
            u_axis=[1.0, 0.0, 0.0],
            v_axis=[0.0, 1.0, 0.0],
        )

        self.features = [
            FeatureRecord(
                id="sk_base",
                name="Sketch1 (Base Profile)",
                feature_type="sketch",
                params={
                    "sketch": SketchDocument(
                        id="sk_base", name="Sketch1 (Base Profile)", plane=xy_plane, entities=base_ents, constraints=base_cons, visible=False
                    ).model_dump()
                },
            ),
            FeatureRecord(
                id="ext_base",
                name="Extrude1 (Base Plate)",
                feature_type="extrude",
                params={
                    "sketch_id": "sk_base",
                    "operation": "new_solid",
                    "extent_type": "distance",
                    "distance": "thickness",
                    "direction": 1,
                    "taper_angle_deg": 0.0,
                },
            ),
            FeatureRecord(
                id="sk_flange",
                name="Sketch2 (Flange Profile)",
                feature_type="sketch",
                params={
                    "sketch": SketchDocument(
                        id="sk_flange", name="Sketch2 (Flange Profile)", plane=xy_plane, entities=flange_ents, constraints=flange_cons, visible=False
                    ).model_dump()
                },
            ),
            FeatureRecord(
                id="ext_flange",
                name="Extrude2 (Vertical Flange)",
                feature_type="extrude",
                params={
                    "sketch_id": "sk_flange",
                    "operation": "join",
                    "extent_type": "distance",
                    "distance": "flange_height",
                    "direction": 1,
                    "taper_angle_deg": 0.0,
                },
            ),
            FeatureRecord(
                id="fillet_corners",
                name="Fillet1 (Outer Corners)",
                feature_type="fillet",
                params={
                    "radius": "corner_fillet",
                    "edge_refs": [
                        TopologyRef(kind="edge", entity_id="E_C1", signature=TopologySignature(geom_type="line", centroid=[-55.0, -36.0, 7.0], axis=[0.0, 0.0, 1.0])).model_dump(),
                        TopologyRef(kind="edge", entity_id="E_C2", signature=TopologySignature(geom_type="line", centroid=[55.0, -36.0, 7.0], axis=[0.0, 0.0, 1.0])).model_dump(),
                        TopologyRef(kind="edge", entity_id="E_C3", signature=TopologySignature(geom_type="line", centroid=[-55.0, 29.0, 64.0], axis=[0.0, 1.0, 0.0])).model_dump(),
                        TopologyRef(kind="edge", entity_id="E_C4", signature=TopologySignature(geom_type="line", centroid=[55.0, 29.0, 64.0], axis=[0.0, 1.0, 0.0])).model_dump(),
                    ],
                },
            ),
            FeatureRecord(
                id="fillet_junction",
                name="Fillet2 (L-Junction)",
                feature_type="fillet",
                params={
                    "radius": "junction_fillet",
                    "edge_refs": [
                        TopologyRef(kind="edge", entity_id="E_JUNC", signature=TopologySignature(geom_type="line", centroid=[0.0, 22.0, 14.0], axis=[1.0, 0.0, 0.0])).model_dump(),
                    ],
                },
            ),
            FeatureRecord(
                id="sk_boss",
                name="Sketch3 (Boss Circle)",
                feature_type="sketch",
                params={
                    "plane_face_ref": TopologyRef(
                        kind="face",
                        entity_id="F_FLANGE_FRONT",
                        signature=TopologySignature(geom_type="plane", centroid=[0.0, 22.0, 39.0], normal=[0.0, -1.0, 0.0]),
                    ).model_dump(),
                    "sketch": SketchDocument(
                        id="sk_boss", name="Sketch3 (Boss Circle)", plane=flange_front_plane, entities=[boss_circle], constraints=boss_cons, visible=False
                    ).model_dump(),
                },
            ),
            FeatureRecord(
                id="ext_boss",
                name="Extrude3 (Machined Boss)",
                feature_type="extrude",
                params={
                    "sketch_id": "sk_boss",
                    "operation": "join",
                    "extent_type": "distance",
                    "distance": "boss_protrusion",
                    "direction": 1,
                    "taper_angle_deg": 0.0,
                },
            ),
            FeatureRecord(
                id="chamfer_boss",
                name="Chamfer1 (Boss Rim)",
                feature_type="chamfer",
                params={
                    "mode": "equal",
                    "distance": "boss_chamfer",
                    "edge_refs": [
                        TopologyRef(
                            kind="edge",
                            entity_id="E_BOSS_RIM",
                            signature=TopologySignature(geom_type="circle", centroid=[0.0, 10.0, 41.0], axis=[0.0, 1.0, 0.0], radius=18.0),
                        ).model_dump(),
                    ],
                },
            ),
            FeatureRecord(
                id="hole_bore",
                name="Hole1 (Through Bore)",
                feature_type="hole",
                params={
                    "hole_type": "simple",
                    "placement_mode": "concentric_edge",
                    "iso_preset": "Custom",
                    "diameter": "bore_id",
                    "depth_mode": "through_all",
                    "depth": 40.0,
                    "drill_point": "flat",
                    "edge_refs": [
                        TopologyRef(
                            kind="edge",
                            entity_id="E_BOSS_BORE",
                            signature=TopologySignature(geom_type="circle", centroid=[0.0, 10.0, 41.0], axis=[0.0, 1.0, 0.0], radius=16.2),
                        ).model_dump(),
                    ],
                },
            ),
            FeatureRecord(
                id="sk_csk",
                name="Sketch4 (4× M6 Centers)",
                feature_type="sketch",
                params={
                    "plane_face_ref": TopologyRef(
                        kind="face",
                        entity_id="F_BASE_TOP",
                        signature=TopologySignature(geom_type="plane", centroid=[0.0, -7.0, 14.0], normal=[0.0, 0.0, 1.0]),
                    ).model_dump(),
                    "sketch": SketchDocument(
                        id="sk_csk", name="Sketch4 (4× M6 Centers)", plane=base_top_plane, entities=csk_pts, constraints=[], visible=False
                    ).model_dump(),
                },
            ),
            FeatureRecord(
                id="hole_csk",
                name="Hole2 (4× M6 Countersunk)",
                feature_type="hole",
                params={
                    "hole_type": "countersink",
                    "placement_mode": "sketch_points",
                    "sketch_id": "sk_csk",
                    "iso_preset": "M6",
                    "fit": "clearance",
                    "diameter": 6.6,
                    "csk_diameter": 13.4,
                    "csk_angle_deg": 90.0,
                    "depth_mode": "through_all",
                    "depth": 20.0,
                    "drill_point": "flat",
                },
            ),
        ]
        self.rollback_index = len(self.features)
        return self.regenerate()

    # ------------------------------------------------------------------
    # Undo / Redo Snapshot Helpers
    # ------------------------------------------------------------------

    def _snapshot(self) -> dict[str, Any]:
        return {
            "parameters": [p.model_copy(deep=True) for p in self.parameters],
            "user_parameters": [p.model_copy(deep=True) for p in self.user_parameters],
            "features": [f.model_copy(deep=True) for f in self.features],
            "rollback_index": self.rollback_index,
            "part_material_id": self.part_material_id,
            "body_materials": dict(self.body_materials),
            "body_appearances": {k: v.model_copy(deep=True) for k, v in self.body_appearances.items()},
            "face_appearances": {k: v.model_copy(deep=True) for k, v in self.face_appearances.items()},
        }

    def _push_undo(self) -> None:
        self._undo_stack.append(self._snapshot())
        if len(self._undo_stack) > 50:
            self._undo_stack.pop(0)
        self._redo_stack.clear()

    def undo(self) -> PartResponse:
        if not self._undo_stack:
            return self.get_response()
        self._redo_stack.append(self._snapshot())
        snap = self._undo_stack.pop()
        self.parameters = snap["parameters"]
        self.user_parameters = snap["user_parameters"]
        self.features = snap["features"]
        self.rollback_index = snap["rollback_index"]
        self.part_material_id = snap.get("part_material_id", "al_6061_t6")
        self.body_materials = dict(snap.get("body_materials", {}))
        self.body_appearances = {k: v.model_copy(deep=True) for k, v in snap.get("body_appearances", {}).items()}
        self.face_appearances = {k: v.model_copy(deep=True) for k, v in snap.get("face_appearances", {}).items()}
        mat = material_library.get(self.part_material_id)
        self.material = mat.name
        self.density = mat.density_g_cm3
        return self.regenerate()

    def redo(self) -> PartResponse:
        if not self._redo_stack:
            return self.get_response()
        self._undo_stack.append(self._snapshot())
        snap = self._redo_stack.pop()
        self.parameters = snap["parameters"]
        self.user_parameters = snap["user_parameters"]
        self.features = snap["features"]
        self.rollback_index = snap["rollback_index"]
        self.part_material_id = snap.get("part_material_id", "al_6061_t6")
        self.body_materials = dict(snap.get("body_materials", {}))
        self.body_appearances = {k: v.model_copy(deep=True) for k, v in snap.get("body_appearances", {}).items()}
        self.face_appearances = {k: v.model_copy(deep=True) for k, v in snap.get("face_appearances", {}).items()}
        mat = material_library.get(self.part_material_id)
        self.material = mat.name
        self.density = mat.density_g_cm3
        return self.regenerate()

    # ------------------------------------------------------------------
    # Stage 4: Materials & Appearances Assignment
    # ------------------------------------------------------------------

    def assign_material(self, material_id: str, body_id: Optional[str] = None) -> PartResponse:
        mat = material_library.get(material_id)
        self._push_undo()
        if body_id:
            self.body_materials[body_id] = mat.id
        else:
            self.part_material_id = mat.id
            self.material = mat.name
            self.density = mat.density_g_cm3
            self.body_materials.clear()
        return self.regenerate()

    def assign_appearance(
        self,
        body_id: str,
        face_ids: list[str],
        appearance: Optional[PbrAppearance],
    ) -> PartResponse:
        self._push_undo()
        if not face_ids:
            if appearance is None:
                self.body_appearances.pop(body_id, None)
            else:
                self.body_appearances[body_id] = appearance.model_copy(deep=True)
        else:
            for fid in face_ids:
                key = f"{body_id}:{fid}"
                if appearance is None:
                    self.face_appearances.pop(key, None)
                else:
                    self.face_appearances[key] = appearance.model_copy(deep=True)
        return self.regenerate()

    def get_physical_properties(self) -> PhysicalPropertiesReport:
        resp = self.get_response()
        assert resp.physical_properties is not None
        return resp.physical_properties

    # ------------------------------------------------------------------
    # Parameter Helpers
    # ------------------------------------------------------------------

    def get_all_parameter_values(self) -> dict[str, float]:
        env: dict[str, float] = {}
        for p in self.parameters:
            env[p.name] = float(p.value)
        for up in self.user_parameters:
            env[up.name] = float(up.value)
        return env

    def get_part_parameter_values(self) -> dict[str, float]:
        return {p.name: float(p.value) for p in self.parameters}

    def update_model_parameters(self, new_values: Mapping[str, float]) -> PartResponse:
        self._push_undo()
        for p in self.parameters:
            if p.name in new_values:
                p.value = float(new_values[p.name])
        return self.regenerate()

    def update_user_parameters(self, params: list[GlobalParameter]) -> list[GlobalParameter]:
        self._push_undo()
        base = self.get_part_parameter_values()
        resolved: list[GlobalParameter] = []
        running = dict(base)
        for param in params:
            val = param.value
            if param.expression and param.expression.strip():
                val = round(evaluate_expression(param.expression, running), 6)
            running[param.name] = val
            resolved.append(param.model_copy(update={"value": val, "is_user": True}))
        self.user_parameters = resolved
        self.regenerate()
        return resolved

    # ------------------------------------------------------------------
    # Feature History CRUD & Rollback
    # ------------------------------------------------------------------

    def upsert_sketch(self, doc: SketchDocument) -> SketchDocument:
        self._push_undo()
        existing_idx = next((i for i, f in enumerate(self.features) if f.id == doc.id), None)
        if existing_idx is not None:
            feat = self.features[existing_idx]
            feat.name = doc.name
            feat.params["sketch"] = doc.model_dump()
        else:
            rec = FeatureRecord(
                id=doc.id,
                name=doc.name,
                feature_type="sketch",
                params={"sketch": doc.model_dump()},
            )
            insert_at = max(0, min(self.rollback_index, len(self.features)))
            self.features.insert(insert_at, rec)
            self.rollback_index = insert_at + 1
        self.regenerate()
        return self._sketches_resolved.get(doc.id, doc)

    def delete_sketch(self, sketch_id: str) -> bool:
        idx = next((i for i, f in enumerate(self.features) if f.id == sketch_id), None)
        if idx is None:
            return False
        self._push_undo()
        self.features.pop(idx)
        self.rollback_index = min(self.rollback_index, len(self.features))
        self.regenerate()
        return True

    def add_feature(self, req: FeatureCreateRequest) -> PartResponse:
        self._push_undo()
        count = sum(1 for f in self.features if f.feature_type == req.feature_type) + 1
        default_prefix = req.feature_type.replace("_3d", "").replace("_", " ").title().replace(" ", "")
        fid = f"{req.feature_type}_{uuid.uuid4().hex[:6]}"
        rec = FeatureRecord(
            id=fid,
            name=req.name or f"{default_prefix}{count}",
            feature_type=req.feature_type,
            params=copy.deepcopy(req.params),
        )
        insert_at = max(0, min(self.rollback_index, len(self.features)))
        self.features.insert(insert_at, rec)
        self.rollback_index = insert_at + 1
        return self.regenerate()

    def update_feature(self, feature_id: str, req: FeatureUpdateRequest) -> PartResponse:
        feat = next((f for f in self.features if f.id == feature_id), None)
        if feat is None:
            raise ValueError(f"Feature '{feature_id}' not found")
        self._push_undo()
        if req.name is not None:
            feat.name = req.name
        if req.params is not None:
            feat.params = copy.deepcopy(req.params)
        if req.suppressed is not None:
            feat.suppressed = req.suppressed
        return self.regenerate()

    def delete_feature(self, feature_id: str) -> PartResponse:
        idx = next((i for i, f in enumerate(self.features) if f.id == feature_id), None)
        if idx is None:
            raise ValueError(f"Feature '{feature_id}' not found")
        self._push_undo()
        self.features.pop(idx)
        if self.rollback_index > idx:
            self.rollback_index -= 1
        self.rollback_index = max(0, min(self.rollback_index, len(self.features)))
        return self.regenerate()

    def toggle_suppress(self, feature_id: str) -> PartResponse:
        feat = next((f for f in self.features if f.id == feature_id), None)
        if feat is None:
            raise ValueError(f"Feature '{feature_id}' not found")
        self._push_undo()
        feat.suppressed = not feat.suppressed
        return self.regenerate()

    def set_rollback(self, rollback_index: int) -> PartResponse:
        clamped = max(0, min(rollback_index, len(self.features)))
        if clamped != self.rollback_index:
            self._push_undo()
            self.rollback_index = clamped
        return self.regenerate()

    def get_active_occ_shape(self, body_id: Optional[str] = None) -> TopoDS_Shape:
        if self._cached_response is None:
            self.regenerate()
        if body_id and body_id in self._bodies_occ:
            return self._bodies_occ[body_id][1]
        if self._bodies_occ:
            return next(iter(self._bodies_occ.values()))[1]
        return cq.Workplane("XY").box(10, 10, 10).val().wrapped

    def find_tangent_loop(self, body_id: str, edge_id: str, angle_deg: float = 12.0) -> list[str]:
        shape = self.get_active_occ_shape(body_id)
        return find_tangent_edge_loop(shape, edge_id, angle_deg)

    def get_response(self) -> PartResponse:
        if self._cached_response is None:
            return self.regenerate()
        return self._cached_response

    # ------------------------------------------------------------------
    # Reference Resolution Helpers (Planes, Axes, Points, Faces, Edges)
    # ------------------------------------------------------------------

    def _resolve_plane_frame(
        self,
        ref_dict: Optional[dict[str, Any]],
        bodies: dict[str, tuple[str, TopoDS_Shape]],
        work_planes: list[WorkPlaneData],
    ) -> tuple[list[float], list[float], list[float], list[float]]:
        if not ref_dict:
            return _origin_plane_frame("PLANE_XY")
        ref = TopologyRef.model_validate(ref_dict)
        if ref.kind == "origin":
            return _origin_plane_frame(ref.entity_id)
        if ref.kind == "work_plane":
            wp = next((w for w in work_planes if w.id == ref.entity_id), None)
            if wp:
                return (wp.origin, wp.normal, wp.u_axis, wp.v_axis)
        if ref.kind == "face":
            shape = self._pick_shape(bodies, ref.body_id)
            if shape is not None:
                matched = resolve_face_ref(shape, ref)
                if matched:
                    _, face = matched
                    ad = BRepAdaptor_Surface(face, True)
                    if ad.GetType() == GeomAbs_Plane:
                        pln = ad.Plane()
                        sign = -1.0 if face.Orientation() == TopAbs_REVERSED else 1.0
                        d = pln.Axis().Direction()
                        n = [d.X() * sign, d.Y() * sign, d.Z() * sign]
                        sig = face_signature(face)
                        origin = sig.centroid or [pln.Location().X(), pln.Location().Y(), pln.Location().Z()]
                        u, v, nn = _orthonormal_basis(n)
                        return (origin, nn, u, v)
        return _origin_plane_frame("PLANE_XY")

    def _resolve_axis_frame(
        self,
        ref_dict: Optional[dict[str, Any]],
        bodies: dict[str, tuple[str, TopoDS_Shape]],
        work_axes: list[WorkAxisData],
        sketches: dict[str, SketchDocument],
        active_sketch_id: Optional[str] = None,
    ) -> tuple[list[float], list[float]]:
        if not ref_dict:
            return _origin_axis_frame("AXIS_Z")
        ref = TopologyRef.model_validate(ref_dict)
        if ref.kind == "origin":
            return _origin_axis_frame(ref.entity_id)
        if ref.kind == "work_axis":
            wa = next((w for w in work_axes if w.id == ref.entity_id), None)
            if wa:
                return (wa.origin, _norm3(wa.direction))
        if ref.kind == "sketch_entity" and active_sketch_id and active_sketch_id in sketches:
            sk = sketches[active_sketch_id]
            ent = next((e for e in sk.entities if e.id == ref.entity_id and e.type == "line"), None)
            if ent:
                p1 = _uv_to_pnt(sk.plane, ent.x1 or 0.0, ent.y1 or 0.0)
                p2 = _uv_to_pnt(sk.plane, ent.x2 or 0.0, ent.y2 or 0.0)
                d = [p2.X() - p1.X(), p2.Y() - p1.Y(), p2.Z() - p1.Z()]
                return ([p1.X(), p1.Y(), p1.Z()], _norm3(d))
        if ref.kind == "edge":
            shape = self._pick_shape(bodies, ref.body_id)
            if shape is not None:
                matched = resolve_edge_ref(shape, ref)
                if matched:
                    _, edge = matched
                    ad = BRepAdaptor_Curve(edge)
                    if ad.GetType() == GeomAbs_Line:
                        ln = ad.Line()
                        loc = ln.Location()
                        d = ln.Direction()
                        return ([loc.X(), loc.Y(), loc.Z()], _norm3([d.X(), d.Y(), d.Z()]))
                    if ad.GetType() == GeomAbs_Circle:
                        circ = ad.Circle()
                        loc = circ.Location()
                        d = circ.Axis().Direction()
                        return ([loc.X(), loc.Y(), loc.Z()], _norm3([d.X(), d.Y(), d.Z()]))
        if ref.kind == "face":
            shape = self._pick_shape(bodies, ref.body_id)
            if shape is not None:
                matched = resolve_face_ref(shape, ref)
                if matched:
                    _, face = matched
                    ad = BRepAdaptor_Surface(face, True)
                    if ad.GetType() == GeomAbs_Cylinder:
                        cyl = ad.Cylinder()
                        loc = cyl.Axis().Location()
                        d = cyl.Axis().Direction()
                        return ([loc.X(), loc.Y(), loc.Z()], _norm3([d.X(), d.Y(), d.Z()]))
        return _origin_axis_frame("AXIS_Z")

    def _resolve_point(
        self,
        ref_dict: Optional[dict[str, Any]],
        bodies: dict[str, tuple[str, TopoDS_Shape]],
        work_points: list[WorkPointData],
    ) -> list[float]:
        if not ref_dict:
            return [0.0, 0.0, 0.0]
        ref = TopologyRef.model_validate(ref_dict)
        if ref.kind == "origin":
            return [0.0, 0.0, 0.0]
        if ref.kind == "work_point":
            wp = next((w for w in work_points if w.id == ref.entity_id), None)
            if wp:
                return list(wp.position)
        shape = self._pick_shape(bodies, ref.body_id)
        if shape is None:
            return [0.0, 0.0, 0.0]
        if ref.kind == "vertex":
            mv = resolve_vertex_ref(shape, ref)
            if mv:
                p = BRep_Tool.Pnt_s(mv[1])
                return [p.X(), p.Y(), p.Z()]
        if ref.kind == "edge":
            me = resolve_edge_ref(shape, ref)
            if me:
                ad = BRepAdaptor_Curve(me[1])
                if ad.GetType() == GeomAbs_Circle:
                    loc = ad.Circle().Location()
                    return [loc.X(), loc.Y(), loc.Z()]
                pm = ad.Value(0.5 * (ad.FirstParameter() + ad.LastParameter()))
                return [pm.X(), pm.Y(), pm.Z()]
        if ref.kind == "face":
            mf = resolve_face_ref(shape, ref)
            if mf:
                sig = face_signature(mf[1])
                if sig.centroid:
                    return sig.centroid
        return [0.0, 0.0, 0.0]

    @staticmethod
    def _pick_shape(
        bodies: dict[str, tuple[str, TopoDS_Shape]],
        body_id: Optional[str] = None,
    ) -> Optional[TopoDS_Shape]:
        if body_id and body_id in bodies:
            return bodies[body_id][1]
        if bodies:
            return next(iter(bodies.values()))[1]
        return None

    # ------------------------------------------------------------------
    # Single Feature Execution (returns isolated tool shape if applicable)
    # ------------------------------------------------------------------

    def _execute_feature(
        self,
        feat: FeatureRecord,
        param_map: Mapping[str, float],
        bodies: dict[str, tuple[str, TopoDS_Shape]],
        sketches: dict[str, SketchDocument],
        work_planes: list[WorkPlaneData],
        work_axes: list[WorkAxisData],
        work_points: list[WorkPointData],
        feature_tools: dict[str, tuple[TopoDS_Shape, str]],
    ) -> Optional[TopoDS_Shape]:
        p = feat.params
        ftype = feat.feature_type

        # 1. SKETCH
        if ftype == "sketch":
            sk_raw = p.get("sketch")
            if not sk_raw:
                raise ValueError("Missing sketch payload")
            sk = SketchDocument.model_validate(sk_raw)
            # Re-bind plane origin/normal dynamically if anchored to a topological face or work plane!
            if p.get("plane_face_ref"):
                origin, normal, u, v = self._resolve_plane_frame(p["plane_face_ref"], bodies, work_planes)
                # Keep stable U/V for default demo bracket planes while updating offset cleanly
                if sk.plane.plane_id == "FACE_FLANGE_FRONT":
                    origin = [0.0, origin[1], 0.0]
                    u, v, normal = [1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]
                elif sk.plane.plane_id == "FACE_BASE_TOP":
                    origin = [0.0, 0.0, origin[2]]
                    u, v, normal = [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]
                sk.plane = sk.plane.model_copy(update={"origin": origin, "normal": normal, "u_axis": u, "v_axis": v})
            elif sk.plane.source_kind == "workplane":
                wp = next((w for w in work_planes if w.id == sk.plane.source_id), None)
                if wp:
                    sk.plane = sk.plane.model_copy(
                        update={"origin": wp.origin, "normal": wp.normal, "u_axis": wp.u_axis, "v_axis": wp.v_axis}
                    )

            solved = solve_sketch(sk.entities, sk.constraints, param_map)
            sk_resolved = sk.model_copy(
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
            sketches[sk_resolved.id] = sk_resolved
            feat.summary = f"{sk_resolved.plane.name} · {len(sk_resolved.entities)} ent · {len(sk_resolved.profiles)} loop{'s' if len(sk_resolved.profiles) != 1 else ''}"
            return None

        # 2. EXTRUDE
        if ftype == "extrude":
            sk_id = p.get("sketch_id")
            if not sk_id or sk_id not in sketches:
                raise ValueError(f"Referenced sketch '{sk_id}' not found")
            sk = sketches[sk_id]
            faces = _sketch_to_occ_faces(sk, p.get("profile_indices"))
            op = p.get("operation", "join")
            extent = p.get("extent_type", "distance")
            direction = 1.0 if _eval_num(p.get("direction"), param_map, 1.0) >= 0 else -1.0
            dist = max(0.05, _eval_num(p.get("distance"), param_map, 20.0))
            dist2 = max(0.05, _eval_num(p.get("distance_2"), param_map, 10.0))
            taper = _eval_num(p.get("taper_angle_deg"), param_map, 0.0)
            n = [sk.plane.normal[0] * direction, sk.plane.normal[1] * direction, sk.plane.normal[2] * direction]

            if extent == "through_all":
                # Auto-compute generous span from active body bbox
                ref_shape = self._pick_shape(bodies, p.get("target_body_id"))
                span = 200.0
                if ref_shape is not None:
                    bb = Bnd_Box()
                    BRepBndLib.AddOptimal_s(ref_shape, bb, True, False)
                    xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()
                    span = math.sqrt((xmax - xmin) ** 2 + (ymax - ymin) ** 2 + (zmax - zmin) ** 2) * 1.4 + 20.0
                dist = span
            elif extent == "to_face" and p.get("to_face_ref"):
                f_origin, _, _, _ = self._resolve_plane_frame(p["to_face_ref"], bodies, work_planes)
                rel = [f_origin[0] - sk.plane.origin[0], f_origin[1] - sk.plane.origin[1], f_origin[2] - sk.plane.origin[2]]
                proj = _dot3(rel, n)
                if abs(proj) > 0.05:
                    if proj < 0:
                        n = [-n[0], -n[1], -n[2]]
                        proj = -proj
                    dist = proj

            combined_tool: Optional[TopoDS_Shape] = None
            for face in faces:
                if extent == "symmetric":
                    half = dist * 0.5
                    s1 = _build_tapered_prism(face, n, half, taper)
                    s2 = _build_tapered_prism(face, [-n[0], -n[1], -n[2]], half, taper)
                    f_alg = BRepAlgoAPI_Fuse(s1, s2)
                    f_alg.Build()
                    solid = f_alg.Shape() if f_alg.IsDone() else s1
                elif extent == "two_sided":
                    s1 = _build_tapered_prism(face, n, dist, taper)
                    s2 = _build_tapered_prism(face, [-n[0], -n[1], -n[2]], dist2, taper)
                    f_alg = BRepAlgoAPI_Fuse(s1, s2)
                    f_alg.Build()
                    solid = f_alg.Shape() if f_alg.IsDone() else s1
                else:
                    solid = _build_tapered_prism(face, n, dist, taper)

                if combined_tool is None:
                    combined_tool = solid
                else:
                    fu = BRepAlgoAPI_Fuse(combined_tool, solid)
                    fu.Build()
                    if fu.IsDone():
                        combined_tool = fu.Shape()

            assert combined_tool is not None
            _boolean_apply(bodies, combined_tool, op, p.get("target_body_id"), feat.name)
            feature_tools[feat.id] = (combined_tool, op)
            feat.summary = f"{op.replace('_', ' ').title()} · {extent.replace('_', ' ').title()} {dist:.1f} mm"
            return combined_tool

        # 3. REVOLVE
        if ftype == "revolve":
            sk_id = p.get("sketch_id")
            if not sk_id or sk_id not in sketches:
                raise ValueError(f"Referenced sketch '{sk_id}' not found")
            sk = sketches[sk_id]
            faces = _sketch_to_occ_faces(sk, p.get("profile_indices"))
            ax_origin, ax_dir = self._resolve_axis_frame(p.get("axis_ref"), bodies, work_axes, sketches, sk_id)
            angle_deg = max(1.0, min(360.0, _eval_num(p.get("angle_deg"), param_map, 360.0)))
            op = p.get("operation", "join")
            ax1 = gp_Ax1(gp_Pnt(*ax_origin), gp_Dir(*ax_dir))

            combined_tool: Optional[TopoDS_Shape] = None
            for face in faces:
                rev = BRepPrimAPI_MakeRevol(face, ax1, math.radians(angle_deg))
                rev.Build()
                if not rev.IsDone():
                    raise ValueError("Revolve failed — ensure profile does not cross axis")
                s = rev.Shape()
                if combined_tool is None:
                    combined_tool = s
                else:
                    fu = BRepAlgoAPI_Fuse(combined_tool, s)
                    fu.Build()
                    if fu.IsDone():
                        combined_tool = fu.Shape()

            assert combined_tool is not None
            _boolean_apply(bodies, combined_tool, op, p.get("target_body_id"), feat.name)
            feature_tools[feat.id] = (combined_tool, op)
            feat.summary = f"{op.replace('_', ' ').title()} · {angle_deg:.0f}°"
            return combined_tool

        # 4. SWEEP
        if ftype == "sweep":
            prof_id = p.get("profile_sketch_id")
            path_id = p.get("path_sketch_id")
            if not prof_id or prof_id not in sketches:
                raise ValueError("Select a closed profile sketch for Sweep")
            prof_faces = _sketch_to_occ_faces(sketches[prof_id])
            if path_id and path_id in sketches:
                path_wire = _sketch_to_open_wire(sketches[path_id])
            elif p.get("path_edge_refs"):
                shape = self._pick_shape(bodies, p.get("target_body_id"))
                if shape is None:
                    raise ValueError("No active solid for 3D edge path")
                wb = BRepBuilderAPI_MakeWire()
                for er in p["path_edge_refs"]:
                    me = resolve_edge_ref(shape, TopologyRef.model_validate(er))
                    if me:
                        wb.Add(me[1])
                if not wb.IsDone():
                    raise ValueError("Selected 3D edges do not form a connected sweep path")
                path_wire = wb.Wire()
            else:
                raise ValueError("Select a path sketch or 3D edge(s) for Sweep")

            pipe = BRepOffsetAPI_MakePipe(path_wire, prof_faces[0])
            pipe.Build()
            if not pipe.IsDone():
                raise ValueError("OpenCASCADE Sweep failed — check profile orientation relative to path")
            tool = pipe.Shape()
            op = p.get("operation", "join")
            _boolean_apply(bodies, tool, op, p.get("target_body_id"), feat.name)
            feature_tools[feat.id] = (tool, op)
            feat.summary = f"Sweep · {op.replace('_', ' ').title()}"
            return tool

        # 5. LOFT
        if ftype == "loft":
            sk_ids: list[str] = p.get("sketch_ids") or []
            if len(sk_ids) < 2:
                raise ValueError("Loft requires at least 2 ordered sketches with closed profiles")
            ruled = bool(p.get("ruled", False))
            loft = BRepOffsetAPI_ThruSections(True, ruled, 1e-4)
            for sid in sk_ids:
                if sid not in sketches:
                    raise ValueError(f"Loft sketch '{sid}' not found")
                sk = sketches[sid]
                if not sk.profiles:
                    raise ValueError(f"Loft sketch '{sk.name}' has no closed profile")
                ent_map = {e.id: e for e in sk.entities}
                prof = sk.profiles[0]
                prof_ents = [ent_map[eid] for eid in prof.entity_ids if eid in ent_map]
                wire = _sketch_profile_to_wire_exact(sk.plane, prof_ents, prof.outer)
                loft.AddWire(wire)
            loft.Build()
            if not loft.IsDone():
                raise ValueError("OpenCASCADE Loft failed — ensure profiles lie on distinct planes")
            tool = loft.Shape()
            op = p.get("operation", "join")
            _boolean_apply(bodies, tool, op, p.get("target_body_id"), feat.name)
            feature_tools[feat.id] = (tool, op)
            feat.summary = f"Loft ({len(sk_ids)} profiles, {'Ruled' if ruled else 'Smooth'})"
            return tool

        # 6. RIB
        if ftype == "rib":
            sk_id = p.get("sketch_id")
            if not sk_id or sk_id not in sketches:
                raise ValueError("Select a sketch with an open or closed rib line")
            sk = sketches[sk_id]
            thickness = max(0.5, _eval_num(p.get("thickness"), param_map, 4.0))
            depth = max(1.0, _eval_num(p.get("depth"), param_map, 20.0))
            direction = 1.0 if _eval_num(p.get("direction"), param_map, 1.0) >= 0 else -1.0
            lines = [e for e in sk.entities if not e.construction and e.type == "line"]
            if not lines:
                raise ValueError("Rib requires at least one line in the sketch")

            combined_rib: Optional[TopoDS_Shape] = None
            half_t = thickness * 0.5
            n = [sk.plane.normal[0] * direction, sk.plane.normal[1] * direction, sk.plane.normal[2] * direction]
            pln = gp_Pln(gp_Ax3(gp_Pnt(*sk.plane.origin), gp_Dir(*sk.plane.normal), gp_Dir(*sk.plane.u_axis)))
            for ln in lines:
                x1, y1, x2, y2 = ln.x1 or 0.0, ln.y1 or 0.0, ln.x2 or 0.0, ln.y2 or 0.0
                dx, dy = x2 - x1, y2 - y1
                seg_len = math.hypot(dx, dy)
                if seg_len < 0.2:
                    continue
                nx, ny = -dy / seg_len, dx / seg_len
                poly = [
                    [x1 + nx * half_t, y1 + ny * half_t],
                    [x2 + nx * half_t, y2 + ny * half_t],
                    [x2 - nx * half_t, y2 - ny * half_t],
                    [x1 - nx * half_t, y1 - ny * half_t],
                ]
                wire = _poly_to_wire(sk.plane, poly, closed=True)
                face = BRepBuilderAPI_MakeFace(pln, wire, True).Face()
                seg_solid = BRepPrimAPI_MakePrism(face, gp_Vec(n[0] * depth, n[1] * depth, n[2] * depth)).Shape()
                if combined_rib is None:
                    combined_rib = seg_solid
                else:
                    fu = BRepAlgoAPI_Fuse(combined_rib, seg_solid)
                    fu.Build()
                    if fu.IsDone():
                        combined_rib = fu.Shape()

            if combined_rib is None:
                raise ValueError("Could not build Rib geometry from sketch lines")
            _boolean_apply(bodies, combined_rib, "join", p.get("target_body_id"), feat.name)
            feature_tools[feat.id] = (combined_rib, "join")
            feat.summary = f"Rib · {thickness:.1f} mm × {depth:.1f} mm"
            return combined_rib

        # 7. FILLET
        if ftype == "fillet":
            radius = max(0.1, _eval_num(p.get("radius"), param_map, 3.0))
            edge_refs = [TopologyRef.model_validate(er) for er in (p.get("edge_refs") or [])]
            if not edge_refs:
                raise ValueError("Select at least one edge for Fillet")
            bid = p.get("target_body_id") or (edge_refs[0].body_id if edge_refs[0].body_id in bodies else None)
            if not bid or bid not in bodies:
                bid = next(iter(bodies.keys()), None)
            if not bid:
                raise ValueError("No active solid body for Fillet")
            bname, shape = bodies[bid]

            resolved_edges: list[TopoDS_Edge] = []
            seen_ids: set[str] = set()
            for er in edge_refs:
                me = resolve_edge_ref(shape, er)
                if me and me[0] not in seen_ids:
                    seen_ids.add(me[0])
                    resolved_edges.append(me[1])
                    if p.get("tangent_chain"):
                        for tid in find_tangent_edge_loop(shape, me[0]):
                            if tid not in seen_ids:
                                m2 = resolve_edge_ref(shape, TopologyRef(kind="edge", entity_id=tid))
                                if m2:
                                    seen_ids.add(tid)
                                    resolved_edges.append(m2[1])
            if not resolved_edges:
                raise ValueError("No matching edges found on solid for Fillet")

            fillet = BRepFilletAPI_MakeFillet(shape)
            for e in resolved_edges:
                fillet.Add(radius, e)
            fillet.Build()
            if not fillet.IsDone():
                raise ValueError(f"Fillet R{radius:.2f} mm failed — radius may be too large for adjacent faces")
            bodies[bid] = (bname, _fix_shape(fillet.Shape()))
            feat.summary = f"R{radius:.2f} mm ({len(resolved_edges)} edge{'s' if len(resolved_edges) != 1 else ''})"
            return bodies[bid][1]

        # 8. CHAMFER
        if ftype == "chamfer":
            mode = p.get("mode", "equal")
            d1 = max(0.1, _eval_num(p.get("distance"), param_map, 2.0))
            d2 = max(0.1, _eval_num(p.get("distance_2"), param_map, d1))
            ang_deg = max(5.0, min(85.0, _eval_num(p.get("angle_deg"), param_map, 45.0)))
            edge_refs = [TopologyRef.model_validate(er) for er in (p.get("edge_refs") or [])]
            if not edge_refs:
                raise ValueError("Select at least one edge for Chamfer")
            bid = p.get("target_body_id") or (edge_refs[0].body_id if edge_refs[0].body_id in bodies else None)
            if not bid or bid not in bodies:
                bid = next(iter(bodies.keys()), None)
            if not bid:
                raise ValueError("No active solid body for Chamfer")
            bname, shape = bodies[bid]

            e_to_f = TopTools_IndexedDataMapOfShapeListOfShape()
            TopExp.MapShapesAndAncestors_s(shape, TopAbs_EDGE, TopAbs_FACE, e_to_f)

            chamfer = BRepFilletAPI_MakeChamfer(shape)
            added = 0
            for er in edge_refs:
                me = resolve_edge_ref(shape, er)
                if not me:
                    continue
                edge = me[1]
                if mode == "equal":
                    chamfer.Add(d1, edge)
                    added += 1
                else:
                    # Retrieve an adjacent reference face for two-distance or distance-angle chamfer
                    if e_to_f.Contains(edge):
                        adj_face = TopoDS.Face_s(e_to_f.FindFromKey(edge).First())
                        if mode == "two_distances":
                            chamfer.Add(d1, d2, edge, adj_face)
                        else:
                            chamfer.AddDA(d1, math.radians(ang_deg), edge, adj_face)
                        added += 1
                    else:
                        chamfer.Add(d1, edge)
                        added += 1
            if added == 0:
                raise ValueError("No matching edges found for Chamfer")
            chamfer.Build()
            if not chamfer.IsDone():
                raise ValueError("OpenCASCADE Chamfer failed — distance may exceed adjacent edge length")
            bodies[bid] = (bname, _fix_shape(chamfer.Shape()))
            if mode == "two_distances":
                feat.summary = f"{d1:.1f} × {d2:.1f} mm ({added} edge{'s' if added != 1 else ''})"
            elif mode == "distance_angle":
                feat.summary = f"{d1:.1f} mm × {ang_deg:.0f}° ({added} edge{'s' if added != 1 else ''})"
            else:
                feat.summary = f"{d1:.1f} mm × 45° ({added} edge{'s' if added != 1 else ''})"
            return bodies[bid][1]

        # 9. SHELL
        if ftype == "shell":
            thickness = max(0.2, _eval_num(p.get("thickness"), param_map, 2.5))
            direction = p.get("direction", "inward")
            signed_t = -thickness if direction == "inward" else thickness
            face_refs = [TopologyRef.model_validate(fr) for fr in (p.get("face_refs") or [])]
            bid = p.get("target_body_id") or (face_refs[0].body_id if face_refs and face_refs[0].body_id in bodies else None)
            if not bid or bid not in bodies:
                bid = next(iter(bodies.keys()), None)
            if not bid:
                raise ValueError("No active solid body for Shell")
            bname, shape = bodies[bid]

            closing = TopTools_ListOfShape()
            removed_count = 0
            for fr in face_refs:
                mf = resolve_face_ref(shape, fr)
                if mf:
                    closing.Append(mf[1])
                    removed_count += 1
            if removed_count == 0:
                raise ValueError("Select at least one open face to remove for Shell")

            shell_op = BRepOffsetAPI_MakeThickSolid()
            shell_op.MakeThickSolidByJoin(shape, closing, signed_t, 1e-3)
            shell_op.Build()
            if not shell_op.IsDone():
                raise ValueError(f"Shell ({thickness:.2f} mm {direction}) failed — wall thickness may exceed part thickness")
            bodies[bid] = (bname, _fix_shape(shell_op.Shape()))
            feat.summary = f"Shell {thickness:.1f} mm ({direction}, {removed_count} open face{'s' if removed_count != 1 else ''})"
            return bodies[bid][1]

        # 10. DRAFT
        if ftype == "draft":
            angle_deg = _eval_num(p.get("angle_deg"), param_map, 3.0)
            face_refs = [TopologyRef.model_validate(fr) for fr in (p.get("face_refs") or [])]
            if not face_refs:
                raise ValueError("Select one or more faces to Draft")
            bid = p.get("target_body_id") or (face_refs[0].body_id if face_refs[0].body_id in bodies else None)
            if not bid or bid not in bodies:
                bid = next(iter(bodies.keys()), None)
            if not bid:
                raise ValueError("No active solid body for Draft")
            bname, shape = bodies[bid]

            pull_origin, pull_normal, _, _ = self._resolve_plane_frame(p.get("pull_ref"), bodies, work_planes)
            pull_dir = gp_Dir(*pull_normal)
            neutral_pln = gp_Pln(gp_Pnt(*pull_origin), pull_dir)

            draft = BRepOffsetAPI_DraftAngle(shape)
            added = 0
            for fr in face_refs:
                mf = resolve_face_ref(shape, fr)
                if mf:
                    draft.Add(mf[1], pull_dir, math.radians(angle_deg), neutral_pln)
                    added += 1
            if added == 0:
                raise ValueError("No matching faces found for Draft")
            draft.Build()
            if not draft.IsDone():
                raise ValueError("OpenCASCADE Draft failed — ensure selected faces are roughly parallel to pull direction")
            bodies[bid] = (bname, _fix_shape(draft.Shape()))
            feat.summary = f"Draft {angle_deg:.1f}° ({added} face{'s' if added != 1 else ''})"
            return bodies[bid][1]

        # 11. HOLE WIZARD
        if ftype == "hole":
            hole_type = p.get("hole_type", "simple")
            preset_name = p.get("iso_preset", "Custom")
            fit = p.get("fit", "clearance")
            preset = ISO_METRIC_HOLES.get(preset_name)

            diameter = _eval_num(p.get("diameter"), param_map, preset[fit] if preset else 8.0)
            cbore_dia = _eval_num(p.get("cbore_diameter"), param_map, preset["cbore_dia"] if preset else diameter * 1.65)
            cbore_depth = _eval_num(p.get("cbore_depth"), param_map, preset["cbore_depth"] if preset else diameter * 0.9)
            csk_dia = _eval_num(p.get("csk_diameter"), param_map, preset["csk_dia"] if preset else diameter * 1.95)
            csk_angle = _eval_num(p.get("csk_angle_deg"), param_map, preset["csk_angle"] if preset else 90.0)
            depth_mode = p.get("depth_mode", "through_all")
            drill_point = p.get("drill_point", "flat")

            bid = p.get("target_body_id")
            if not bid or bid not in bodies:
                bid = next(iter(bodies.keys()), None)
            if not bid:
                raise ValueError("No active solid body for Hole Wizard")
            bname, shape = bodies[bid]

            depth = max(0.5, _eval_num(p.get("depth"), param_map, 20.0))
            if depth_mode == "through_all":
                bb = Bnd_Box()
                BRepBndLib.AddOptimal_s(shape, bb, True, False)
                xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()
                depth = math.sqrt((xmax - xmin) ** 2 + (ymax - ymin) ** 2 + (zmax - zmin) ** 2) * 1.3 + 15.0

            # Collect hole placement (origin, drill_direction) pairs
            placements: list[tuple[list[float], list[float]]] = []
            pmode = p.get("placement_mode", "sketch_points")

            if pmode == "sketch_points" and p.get("sketch_id") in sketches:
                sk = sketches[p["sketch_id"]]
                # Drill inward into the solid along -plane.normal
                drill_dir = [-sk.plane.normal[0], -sk.plane.normal[1], -sk.plane.normal[2]]
                point_ids = set(p.get("point_ids") or [])
                for ent in sk.entities:
                    if ent.type == "point" and (not point_ids or ent.id in point_ids):
                        wp = _uv_to_pnt(sk.plane, ent.x or 0.0, ent.y or 0.0)
                        placements.append(([wp.X(), wp.Y(), wp.Z()], drill_dir))
                    elif ent.type == "circle" and (not point_ids or ent.id in point_ids) and not any(e.type == "point" for e in sk.entities):
                        wp = _uv_to_pnt(sk.plane, ent.cx or 0.0, ent.cy or 0.0)
                        placements.append(([wp.X(), wp.Y(), wp.Z()], drill_dir))

            elif pmode == "concentric_edge" and p.get("edge_refs"):
                for er in p["edge_refs"]:
                    me = resolve_edge_ref(shape, TopologyRef.model_validate(er))
                    if not me:
                        continue
                    ad = BRepAdaptor_Curve(me[1])
                    if ad.GetType() == GeomAbs_Circle:
                        circ = ad.Circle()
                        loc = circ.Location()
                        d_raw = circ.Axis().Direction()
                        d_vec = _norm3([d_raw.X(), d_raw.Y(), d_raw.Z()])
                        if depth_mode == "through_all" and hole_type == "simple":
                            # For simple through-all concentric bores, cut cleanly in both directions along the axis
                            half_span = depth * 0.5
                            start_pt = [
                                loc.X() - d_vec[0] * half_span,
                                loc.Y() - d_vec[1] * half_span,
                                loc.Z() - d_vec[2] * half_span,
                            ]
                            placements.append((start_pt, d_vec))
                        else:
                            bb = Bnd_Box()
                            BRepBndLib.AddOptimal_s(shape, bb, True, False)
                            xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()
                            mid = [(xmin + xmax) * 0.5, (ymin + ymax) * 0.5, (zmin + zmax) * 0.5]
                            to_mid = [mid[0] - loc.X(), mid[1] - loc.Y(), mid[2] - loc.Z()]
                            if _dot3(d_vec, to_mid) < 0:
                                d_vec = [-d_vec[0], -d_vec[1], -d_vec[2]]
                            placements.append(([loc.X(), loc.Y(), loc.Z()], d_vec))

            elif p.get("face_ref"):
                f_origin, f_normal, _, _ = self._resolve_plane_frame(p["face_ref"], bodies, work_planes)
                placements.append((f_origin, [-f_normal[0], -f_normal[1], -f_normal[2]]))

            if not placements:
                raise ValueError("Hole Wizard needs at least one Sketch Point, Concentric Edge, or Planar Face")

            combined_drills: Optional[TopoDS_Shape] = None
            for orig, ddir in placements:
                drill = _build_hole_tool_solid(
                    orig, ddir, hole_type, diameter, depth, cbore_dia, cbore_depth, csk_dia, csk_angle, drill_point
                )
                if combined_drills is None:
                    combined_drills = drill
                else:
                    fu = BRepAlgoAPI_Fuse(combined_drills, drill)
                    fu.Build()
                    if fu.IsDone():
                        combined_drills = fu.Shape()

            assert combined_drills is not None
            cut = BRepAlgoAPI_Cut(shape, combined_drills)
            cut.Build()
            if not cut.IsDone():
                raise ValueError("Hole Wizard boolean cut failed")
            bodies[bid] = (bname, _fix_shape(cut.Shape()))
            feature_tools[feat.id] = (combined_drills, "cut")
            tag = f"{preset_name} " if preset_name and preset_name != "Custom" else ""
            feat.summary = f"{len(placements)}× {tag}Ø{diameter:.1f} {hole_type.upper()} ({'THRU' if depth_mode == 'through_all' else f'{depth:.1f} mm'})"
            return combined_drills

        # 12. RECTANGULAR (LINEAR) PATTERN
        if ftype == "pattern_linear":
            target_kind = p.get("target_kind", "feature")
            target_id = p.get("target_id")
            count1 = max(1, int(round(_eval_num(p.get("count_1"), param_map, 2))))
            spacing1 = _eval_num(p.get("spacing_1"), param_map, 20.0)
            count2 = max(1, int(round(_eval_num(p.get("count_2"), param_map, 1))))
            spacing2 = _eval_num(p.get("spacing_2"), param_map, 20.0)

            _, dir1 = self._resolve_axis_frame(p.get("dir1_ref") or {"kind": "origin", "entity_id": "AXIS_X"}, bodies, work_axes, sketches)
            _, dir2 = self._resolve_axis_frame(p.get("dir2_ref") or {"kind": "origin", "entity_id": "AXIS_Y"}, bodies, work_axes, sketches)

            if target_kind == "feature" and target_id in feature_tools:
                base_tool, tool_op = feature_tools[target_id]
            else:
                bid = target_id if (target_id and target_id in bodies) else next(iter(bodies.keys()), None)
                if not bid:
                    raise ValueError("No target body or feature found for Linear Pattern")
                base_tool = bodies[bid][1]
                tool_op = "join" if p.get("join_result", False) else "new_solid"

            pattern_compound: Optional[TopoDS_Shape] = None
            instances = 0
            for i in range(count1):
                for j in range(count2):
                    if i == 0 and j == 0:
                        continue
                    tx = dir1[0] * (i * spacing1) + dir2[0] * (j * spacing2)
                    ty = dir1[1] * (i * spacing1) + dir2[1] * (j * spacing2)
                    tz = dir1[2] * (i * spacing1) + dir2[2] * (j * spacing2)
                    trsf = gp_Trsf()
                    trsf.SetTranslation(gp_Vec(tx, ty, tz))
                    moved = BRepBuilderAPI_Transform(base_tool, trsf, True).Shape()
                    instances += 1
                    if tool_op == "new_solid":
                        _boolean_apply(bodies, moved, "new_solid", None, f"{feat.name}_{instances}")
                    else:
                        _boolean_apply(bodies, moved, tool_op, p.get("target_body_id"))
                    if pattern_compound is None:
                        pattern_compound = moved
                    else:
                        fu = BRepAlgoAPI_Fuse(pattern_compound, moved)
                        fu.Build()
                        if fu.IsDone():
                            pattern_compound = fu.Shape()

            feat.summary = f"Linear {count1}×{count2} ({spacing1:.1f} mm)"
            return pattern_compound

        # 13. CIRCULAR PATTERN
        if ftype == "pattern_circular":
            target_kind = p.get("target_kind", "feature")
            target_id = p.get("target_id")
            count = max(2, int(round(_eval_num(p.get("count"), param_map, 4))))
            angle_deg = _eval_num(p.get("angle_deg"), param_map, 360.0)
            equal_spacing = bool(p.get("equal_spacing", True))
            ax_origin, ax_dir = self._resolve_axis_frame(p.get("axis_ref") or {"kind": "origin", "entity_id": "AXIS_Z"}, bodies, work_axes, sketches)

            if target_kind == "feature" and target_id in feature_tools:
                base_tool, tool_op = feature_tools[target_id]
            else:
                bid = target_id if (target_id and target_id in bodies) else next(iter(bodies.keys()), None)
                if not bid:
                    raise ValueError("No target body or feature found for Circular Pattern")
                base_tool = bodies[bid][1]
                tool_op = "join" if p.get("join_result", False) else "new_solid"

            step_deg = (angle_deg / count) if (equal_spacing and abs(angle_deg - 360.0) < 1e-3) else (angle_deg / max(1, count - 1)) if equal_spacing else angle_deg
            ax1 = gp_Ax1(gp_Pnt(*ax_origin), gp_Dir(*ax_dir))

            pattern_compound: Optional[TopoDS_Shape] = None
            for i in range(1, count):
                trsf = gp_Trsf()
                trsf.SetRotation(ax1, math.radians(step_deg * i))
                moved = BRepBuilderAPI_Transform(base_tool, trsf, True).Shape()
                if tool_op == "new_solid":
                    _boolean_apply(bodies, moved, "new_solid", None, f"{feat.name}_{i}")
                else:
                    _boolean_apply(bodies, moved, tool_op, p.get("target_body_id"))
                if pattern_compound is None:
                    pattern_compound = moved
                else:
                    fu = BRepAlgoAPI_Fuse(pattern_compound, moved)
                    fu.Build()
                    if fu.IsDone():
                        pattern_compound = fu.Shape()

            feat.summary = f"Circular {count}× ({angle_deg:.0f}°)"
            return pattern_compound

        # 14. MIRROR 3D
        if ftype == "mirror_3d":
            target_kind = p.get("target_kind", "body")
            target_id = p.get("target_id")
            join_result = bool(p.get("join_result", True))
            pl_origin, pl_normal, _, _ = self._resolve_plane_frame(p.get("plane_ref"), bodies, work_planes)

            if target_kind == "feature" and target_id in feature_tools:
                base_tool, tool_op = feature_tools[target_id]
            else:
                bid = target_id if (target_id and target_id in bodies) else next(iter(bodies.keys()), None)
                if not bid:
                    raise ValueError("No target body or feature found for Mirror")
                base_tool = bodies[bid][1]
                tool_op = "join" if join_result else "new_solid"

            trsf = gp_Trsf()
            trsf.SetMirror(gp_Ax2(gp_Pnt(*pl_origin), gp_Dir(*pl_normal)))
            mirrored = _fix_shape(BRepBuilderAPI_Transform(base_tool, trsf, True).Shape())
            _boolean_apply(bodies, mirrored, tool_op, p.get("target_body_id"), f"{feat.name}_Mirrored")
            feat.summary = f"Mirror ({'Join' if tool_op == 'join' else tool_op})"
            return mirrored

        # 15. BOOLEAN COMBINE
        if ftype == "combine":
            op = p.get("operation", "join")
            base_id = p.get("base_body_id")
            tool_ids: list[str] = p.get("tool_body_ids") or []
            keep_tools = bool(p.get("keep_tools", False))
            if not base_id or base_id not in bodies:
                raise ValueError("Select a Base Body for Boolean Combine")
            valid_tools = [tid for tid in tool_ids if tid in bodies and tid != base_id]
            if not valid_tools:
                raise ValueError("Select at least one distinct Tool Body for Combine")
            for tid in valid_tools:
                _boolean_apply(bodies, bodies[tid][1], op, base_id)
                if not keep_tools:
                    bodies.pop(tid, None)
            feat.summary = f"Combine {op.title()} ({len(valid_tools)} tool{'s' if len(valid_tools) != 1 else ''})"
            return bodies[base_id][1]

        # 16. WORK PLANE
        if ftype == "work_plane":
            mode = p.get("mode", "offset")
            wp_id = f"WP_{feat.id}"
            if mode == "offset":
                origin, normal, u, v = self._resolve_plane_frame(p.get("base_ref"), bodies, work_planes)
                off = _eval_num(p.get("offset"), param_map, 20.0)
                new_origin = [origin[0] + normal[0] * off, origin[1] + normal[1] * off, origin[2] + normal[2] * off]
                work_planes.append(WorkPlaneData(id=wp_id, name=feat.name, feature_id=feat.id, origin=new_origin, normal=normal, u_axis=u, v_axis=v))
                feat.summary = f"Offset {off:.1f} mm"
            elif mode == "angle":
                origin, normal, _, _ = self._resolve_plane_frame(p.get("base_ref"), bodies, work_planes)
                ax_orig, ax_dir = self._resolve_axis_frame(p.get("axis_ref"), bodies, work_axes, sketches)
                ang = _eval_num(p.get("angle_deg"), param_map, 45.0)
                trsf = gp_Trsf()
                trsf.SetRotation(gp_Ax1(gp_Pnt(*ax_orig), gp_Dir(*ax_dir)), math.radians(ang))
                n_vec = gp_Vec(*normal).Transformed(trsf)
                u, v, nn = _orthonormal_basis([n_vec.X(), n_vec.Y(), n_vec.Z()])
                work_planes.append(WorkPlaneData(id=wp_id, name=feat.name, feature_id=feat.id, origin=ax_orig, normal=nn, u_axis=u, v_axis=v))
                feat.summary = f"Angle {ang:.1f}°"
            elif mode == "midplane":
                o1, n1, u1, v1 = self._resolve_plane_frame(p.get("base_ref"), bodies, work_planes)
                o2, _, _, _ = self._resolve_plane_frame(p.get("second_face_ref"), bodies, work_planes)
                mid = [(o1[0] + o2[0]) * 0.5, (o1[1] + o2[1]) * 0.5, (o1[2] + o2[2]) * 0.5]
                work_planes.append(WorkPlaneData(id=wp_id, name=feat.name, feature_id=feat.id, origin=mid, normal=n1, u_axis=u1, v_axis=v1))
                feat.summary = "Midplane"
            elif mode == "three_points":
                pt_refs = p.get("point_refs") or []
                if len(pt_refs) < 3:
                    raise ValueError("3-Point Work Plane requires 3 points/vertices")
                p1 = self._resolve_point(pt_refs[0], bodies, work_points)
                p2 = self._resolve_point(pt_refs[1], bodies, work_points)
                p3 = self._resolve_point(pt_refs[2], bodies, work_points)
                e1 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]
                e2 = [p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]]
                n = _norm3(_cross3(e1, e2))
                u, v, nn = _orthonormal_basis(n)
                work_planes.append(WorkPlaneData(id=wp_id, name=feat.name, feature_id=feat.id, origin=p1, normal=nn, u_axis=u, v_axis=v))
                feat.summary = "3-Point Plane"
            return None

        # 17. WORK AXIS
        if ftype == "work_axis":
            mode = p.get("mode", "cylinder_face")
            wa_id = f"WA_{feat.id}"
            if mode == "cylinder_face":
                orig, d = self._resolve_axis_frame(p.get("face_ref"), bodies, work_axes, sketches)
                work_axes.append(WorkAxisData(id=wa_id, name=feat.name, feature_id=feat.id, origin=orig, direction=d))
                feat.summary = "Through Cylinder"
            elif mode == "two_planes":
                o1, n1, _, _ = self._resolve_plane_frame(p.get("plane1_ref"), bodies, work_planes)
                o2, n2, _, _ = self._resolve_plane_frame(p.get("plane2_ref"), bodies, work_planes)
                d = _cross3(n1, n2)
                if math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) < 1e-6:
                    raise ValueError("Planes are parallel — no intersection axis")
                d = _norm3(d)
                # Solve point on intersection line closest to origin
                d1 = _dot3(n1, o1)
                d2 = _dot3(n2, o2)
                n1dn2 = _dot3(n1, n2)
                denom = 1.0 - n1dn2 * n1dn2
                c1 = (d1 - d2 * n1dn2) / denom
                c2 = (d2 - d1 * n1dn2) / denom
                pt = [c1 * n1[0] + c2 * n2[0], c1 * n1[1] + c2 * n2[1], c1 * n1[2] + c2 * n2[2]]
                work_axes.append(WorkAxisData(id=wa_id, name=feat.name, feature_id=feat.id, origin=pt, direction=d))
                feat.summary = "2-Plane Intersection"
            elif mode == "two_points":
                p1 = self._resolve_point(p.get("point1_ref"), bodies, work_points)
                p2 = self._resolve_point(p.get("point2_ref"), bodies, work_points)
                d = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]
                if math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) < 1e-5:
                    raise ValueError("Two points must be distinct for Work Axis")
                work_axes.append(WorkAxisData(id=wa_id, name=feat.name, feature_id=feat.id, origin=p1, direction=_norm3(d)))
                feat.summary = "Through 2 Points"
            return None

        # 18. WORK POINT
        if ftype == "work_point":
            mode = p.get("mode", "center")
            wpt_id = f"WPT_{feat.id}"
            if mode == "coordinates" and p.get("coords"):
                pos = [float(v) for v in p["coords"][:3]]
            else:
                pos = self._resolve_point(p.get("ref"), bodies, work_points)
            work_points.append(WorkPointData(id=wpt_id, name=feat.name, feature_id=feat.id, position=pos))
            feat.summary = f"({pos[0]:.1f}, {pos[1]:.1f}, {pos[2]:.1f})"
            return None

        # 19. IMPORTED B-REP BASE FEATURE (STEP / IGES)
        if ftype == "base_feature":
            from OCP.BRep import BRep_Builder
            from OCP.BRepTools import BRepTools
            import os, tempfile

            brep_data = p.get("brep_data", "")
            if not brep_data:
                raise ValueError("BaseFeature is missing B-Rep geometry payload.")
            shp = TopoDS_Shape()
            builder = BRep_Builder()
            with tempfile.TemporaryDirectory() as td:
                bp = os.path.join(td, "base.brep")
                with open(bp, "w", encoding="utf-8") as f:
                    f.write(brep_data)
                ok = BRepTools.Read_s(shp, bp, builder)
            if not ok or shp.IsNull():
                raise ValueError("Failed to deserialize imported OpenCASCADE B-Rep solid.")
            scale = float(p.get("scale", 1.0))
            if abs(scale - 1.0) > 1e-6:
                trsf = gp_Trsf()
                trsf.SetScale(gp_Pnt(0.0, 0.0, 0.0), scale)
                shp = BRepBuilderAPI_Transform(shp, trsf, True).Shape()
            bid = p.get("body_id") or f"body_{feat.id}"
            bname = p.get("body_name") or feat.name
            bodies[bid] = (bname, shp)
            feat.summary = f"{p.get('source_format', 'STEP')} B-Rep Solid"
            return shp

        raise ValueError(f"Unknown feature type: {ftype}")

    # ------------------------------------------------------------------
    # Full Top-Down Regeneration & Stateless Preview
    # ------------------------------------------------------------------

    def regenerate(self) -> PartResponse:
        param_map = self.get_all_parameter_values()
        bodies: dict[str, tuple[str, TopoDS_Shape]] = {}
        sketches: dict[str, SketchDocument] = {}
        work_planes: list[WorkPlaneData] = []
        work_axes: list[WorkAxisData] = []
        work_points: list[WorkPointData] = []
        feature_tools: dict[str, tuple[TopoDS_Shape, str]] = {}

        active_limit = max(0, min(self.rollback_index, len(self.features)))

        for idx, feat in enumerate(self.features):
            if idx >= active_limit or feat.suppressed:
                feat.status = "ok"
                feat.error_message = ""
                continue
            try:
                self._execute_feature(
                    feat,
                    param_map,
                    bodies,
                    sketches,
                    work_planes,
                    work_axes,
                    work_points,
                    feature_tools,
                )
                feat.status = "ok"
                feat.error_message = ""
            except Exception as exc:
                feat.status = "error"
                feat.error_message = str(exc)

        self._bodies_occ = bodies
        self._sketches_resolved = sketches
        self._work_planes = work_planes
        self._work_axes = work_axes
        self._work_points = work_points

        part_mat = material_library.get(self.part_material_id)
        self.material = part_mat.name
        self.density = part_mat.density_g_cm3

        tess_bodies: list[TessellatedBody] = []
        phys_inputs: list[tuple[str, str, TopoDS_Shape, Any]] = []

        for bid, (bname, occ_shape) in bodies.items():
            b_mat_id = self.body_materials.get(bid, self.part_material_id)
            b_mat = material_library.get(b_mat_id)
            phys_inputs.append((bid, bname, occ_shape, b_mat))

            tb = tessellate_shape(
                occ_shape,
                body_id=bid,
                name=bname,
                material=b_mat.name,
                density_g_cm3=b_mat.density_g_cm3,
                linear_deflection=0.1,
                angular_deflection=0.24,
            )
            tb.material_id = b_mat.id
            if bid in self.body_appearances:
                tb.appearance = self.body_appearances[bid].model_copy(deep=True)
                tb.has_appearance_override = True
            else:
                tb.appearance = b_mat.appearance.model_copy(deep=True)
                tb.has_appearance_override = False

            for face in tb.faces:
                fkey = f"{bid}:{face.face_id}"
                if fkey in self.face_appearances:
                    face.appearance = self.face_appearances[fkey].model_copy(deep=True)
            tess_bodies.append(tb)

        phys_report = compute_physical_properties(phys_inputs)

        feature_nodes = [
            PartFeatureNode(
                id=f.id,
                name=f.name,
                feature_type=f.feature_type,
                suppressed=f.suppressed,
                status=f.status,
                error_message=f.error_message,
                summary=f.summary,
                face_ids=f.face_ids,
                params=f.params if f.feature_type != "sketch" else {},
            )
            for f in self.features
        ]

        self._cached_response = PartResponse(
            part_id=self.part_id,
            name=self.name,
            units="mm",
            material=part_mat.name,
            material_id=part_mat.id,
            bodies=tess_bodies,
            features=feature_nodes,
            parameters=[p.model_copy(deep=True) for p in self.parameters],
            user_parameters=[p.model_copy(deep=True) for p in self.user_parameters],
            sketches=list(sketches.values()),
            work_planes=work_planes,
            work_axes=work_axes,
            work_points=work_points,
            physical_properties=phys_report,
            rollback_index=self.rollback_index,
            can_undo=len(self._undo_stack) > 0,
            can_redo=len(self._redo_stack) > 0,
        )
        return self._cached_response

    def preview_feature(self, req: FeaturePreviewRequest) -> FeaturePreviewResponse:
        """Compute a real OpenCASCADE preview of a tentative or edited feature without mutating history."""
        param_map = self.get_all_parameter_values()
        bodies: dict[str, tuple[str, TopoDS_Shape]] = {}
        sketches: dict[str, SketchDocument] = {}
        work_planes: list[WorkPlaneData] = []
        work_axes: list[WorkAxisData] = []
        work_points: list[WorkPointData] = []
        feature_tools: dict[str, tuple[TopoDS_Shape, str]] = {}

        # Replay up to target feature (if editing) or rollback_index (if adding)
        stop_idx = self.rollback_index
        if req.feature_id:
            found = next((i for i, f in enumerate(self.features) if f.id == req.feature_id), None)
            if found is not None:
                stop_idx = found

        for idx in range(min(stop_idx, len(self.features))):
            feat = self.features[idx]
            if feat.suppressed:
                continue
            try:
                self._execute_feature(
                    feat.model_copy(deep=True),
                    param_map,
                    bodies,
                    sketches,
                    work_planes,
                    work_axes,
                    work_points,
                    feature_tools,
                )
            except Exception:
                pass

        before_wp = len(work_planes)
        before_wa = len(work_axes)
        before_wpt = len(work_points)

        tentative = FeatureRecord(
            id=req.feature_id or "preview_tmp",
            name="Preview",
            feature_type=req.feature_type,
            params=copy.deepcopy(req.params),
        )
        try:
            preview_shape = self._execute_feature(
                tentative,
                param_map,
                bodies,
                sketches,
                work_planes,
                work_axes,
                work_points,
                feature_tools,
            )
            tess: list[TessellatedBody] = []
            if preview_shape is not None and not preview_shape.IsNull():
                tess.append(
                    tessellate_shape(
                        preview_shape,
                        body_id="PREVIEW",
                        name="Preview",
                        material=self.material,
                        density_g_cm3=self.density,
                        linear_deflection=0.22,
                        angular_deflection=0.35,
                    )
                )
            return FeaturePreviewResponse(
                bodies=tess,
                work_planes=work_planes[before_wp:],
                work_axes=work_axes[before_wa:],
                work_points=work_points[before_wpt:],
                operation=str(req.params.get("operation", "cut" if req.feature_type == "hole" else "join")),
                valid=True,
            )
        except Exception as exc:
            return FeaturePreviewResponse(
                bodies=[],
                operation=str(req.params.get("operation", "join")),
                valid=False,
                error_message=str(exc),
            )


# Singleton active Part engine instance
part_engine = ParametricPartEngine()
