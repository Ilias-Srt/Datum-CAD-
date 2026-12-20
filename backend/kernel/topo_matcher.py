"""Topological Naming Resilience and OpenCASCADE Tangent Edge Chain resolution.

Resolves stored TopologyRefs against regenerated OpenCASCADE TopoDS_Shapes by
matching exact ID + geometric signature first, then falling back to nearest
geometric signature (surface/curve type, centroid, normal/axis, area/length, radius).
"""

from __future__ import annotations

import math
from typing import Optional

from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepGProp import BRepGProp
from OCP.GeomAbs import (
    GeomAbs_Circle,
    GeomAbs_Cone,
    GeomAbs_Cylinder,
    GeomAbs_Ellipse,
    GeomAbs_Line,
    GeomAbs_Plane,
    GeomAbs_Sphere,
    GeomAbs_Torus,
)
from OCP.gp import gp_Pnt, gp_Vec
from OCP.GProp import GProp_GProps
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_VERTEX
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Edge, TopoDS_Face, TopoDS_Shape, TopoDS_Vertex
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape, TopTools_IndexedMapOfShape

from models.part_features import TopologyRef, TopologySignature


def _vec_dist(a: list[float], b: list[float]) -> float:
    return math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def _abs_dot(a: list[float], b: list[float]) -> float:
    ma = math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2)
    mb = math.sqrt(b[0] ** 2 + b[1] ** 2 + b[2] ** 2)
    if ma < 1e-9 or mb < 1e-9:
        return 0.0
    return abs((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (ma * mb))


def face_signature(face: TopoDS_Face) -> TopologySignature:
    adaptor = BRepAdaptor_Surface(face, True)
    st = adaptor.GetType()
    sign = -1.0 if face.Orientation() == TopAbs_REVERSED else 1.0

    props = GProp_GProps()
    BRepGProp.SurfaceProperties_s(face, props)
    area = float(props.Mass())
    c = props.CentreOfMass()
    centroid = [round(c.X(), 4), round(c.Y(), 4), round(c.Z(), 4)]

    geom_type = "bspline"
    normal: Optional[list[float]] = None
    axis: Optional[list[float]] = None
    radius: Optional[float] = None

    if st == GeomAbs_Plane:
        geom_type = "plane"
        d = adaptor.Plane().Axis().Direction()
        normal = [round(d.X() * sign, 5), round(d.Y() * sign, 5), round(d.Z() * sign, 5)]
        axis = normal
    elif st == GeomAbs_Cylinder:
        geom_type = "cylinder"
        cyl = adaptor.Cylinder()
        d = cyl.Axis().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
        radius = round(float(cyl.Radius()), 4)
    elif st == GeomAbs_Cone:
        geom_type = "cone"
        cone = adaptor.Cone()
        d = cone.Axis().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
        radius = round(float(cone.RefRadius()), 4)
    elif st == GeomAbs_Sphere:
        geom_type = "sphere"
        radius = round(float(adaptor.Sphere().Radius()), 4)
    elif st == GeomAbs_Torus:
        geom_type = "torus"
        tor = adaptor.Torus()
        d = tor.Axis().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
        radius = round(float(tor.MajorRadius()), 4)

    return TopologySignature(
        geom_type=geom_type,
        centroid=centroid,
        normal=normal,
        axis=axis,
        area_or_length=round(area, 4),
        radius=radius,
    )


def edge_signature(edge: TopoDS_Edge) -> TopologySignature:
    adaptor = BRepAdaptor_Curve(edge)
    ct = adaptor.GetType()
    first = adaptor.FirstParameter()
    last = adaptor.LastParameter()

    props = GProp_GProps()
    BRepGProp.LinearProperties_s(edge, props)
    length = float(props.Mass())
    c = props.CentreOfMass()
    centroid = [round(c.X(), 4), round(c.Y(), 4), round(c.Z(), 4)]

    geom_type = "bspline"
    axis: Optional[list[float]] = None
    radius: Optional[float] = None

    if ct == GeomAbs_Line:
        geom_type = "line"
        d = adaptor.Line().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
    elif ct == GeomAbs_Circle:
        circ = adaptor.Circle()
        d = circ.Axis().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
        radius = round(float(circ.Radius()), 4)
        geom_type = "circle" if abs(abs(last - first) - 2.0 * math.pi) < 1e-3 else "arc"
    elif ct == GeomAbs_Ellipse:
        geom_type = "ellipse"
        el = adaptor.Ellipse()
        d = el.Axis().Direction()
        axis = [round(d.X(), 5), round(d.Y(), 5), round(d.Z(), 5)]
        radius = round(float(el.MajorRadius()), 4)

    return TopologySignature(
        geom_type=geom_type,
        centroid=centroid,
        axis=axis,
        area_or_length=round(length, 4),
        radius=radius,
    )


def _signature_cost(cand: TopologySignature, target: TopologySignature) -> float:
    cost = 0.0
    if target.geom_type and cand.geom_type != target.geom_type:
        # Allow arc <-> circle minor mismatch less harshly than plane <-> cylinder
        if {cand.geom_type, target.geom_type} == {"circle", "arc"}:
            cost += 12.0
        else:
            cost += 200.0
    if target.centroid and cand.centroid:
        cost += _vec_dist(cand.centroid, target.centroid) * 1.2
    if target.normal and cand.normal:
        dot = (
            target.normal[0] * cand.normal[0]
            + target.normal[1] * cand.normal[1]
            + target.normal[2] * cand.normal[2]
        )
        cost += (1.0 - max(-1.0, min(1.0, dot))) * 45.0
    elif target.axis and cand.axis:
        cost += (1.0 - _abs_dot(cand.axis, target.axis)) * 35.0
    if target.radius is not None and cand.radius is not None:
        cost += abs(cand.radius - target.radius) * 3.0
    if target.area_or_length is not None and cand.area_or_length is not None:
        denom = max(abs(target.area_or_length), 1.0)
        cost += (abs(cand.area_or_length - target.area_or_length) / denom) * 10.0
    return cost


def get_indexed_faces(shape: TopoDS_Shape) -> list[tuple[str, TopoDS_Face]]:
    fmap = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_FACE, fmap)
    return [(f"F{i - 1}", TopoDS.Face_s(fmap.FindKey(i))) for i in range(1, fmap.Extent() + 1)]


def get_indexed_edges(shape: TopoDS_Shape) -> list[tuple[str, TopoDS_Edge]]:
    emap = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_EDGE, emap)
    result: list[tuple[str, TopoDS_Edge]] = []
    idx = 0
    for i in range(1, emap.Extent() + 1):
        e = TopoDS.Edge_s(emap.FindKey(i))
        if BRep_Tool.Degenerated_s(e):
            continue
        result.append((f"E{idx}", e))
        idx += 1
    return result


def get_indexed_vertices(shape: TopoDS_Shape) -> list[tuple[str, TopoDS_Vertex]]:
    vmap = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_VERTEX, vmap)
    return [(f"V{i - 1}", TopoDS.Vertex_s(vmap.FindKey(i))) for i in range(1, vmap.Extent() + 1)]


def resolve_face_ref(shape: TopoDS_Shape, ref: TopologyRef) -> tuple[str, TopoDS_Face] | None:
    faces = get_indexed_faces(shape)
    if not faces:
        return None
    by_id = {fid: f for fid, f in faces}

    # 1. Exact ID match if no signature or signature is consistent
    if ref.entity_id in by_id:
        f = by_id[ref.entity_id]
        if ref.signature is None:
            return (ref.entity_id, f)
        sig = face_signature(f)
        if _signature_cost(sig, ref.signature) < 15.0:
            return (ref.entity_id, f)

    # 2. Geometric signature fallback (Topological Naming Resilience!)
    if ref.signature is not None:
        best: tuple[float, str, TopoDS_Face] | None = None
        for fid, f in faces:
            cost = _signature_cost(face_signature(f), ref.signature)
            if best is None or cost < best[0]:
                best = (cost, fid, f)
        if best is not None and best[0] < 180.0:
            return (best[1], best[2])

    # 3. Last resort exact ID
    if ref.entity_id in by_id:
        return (ref.entity_id, by_id[ref.entity_id])
    return None


def resolve_edge_ref(shape: TopoDS_Shape, ref: TopologyRef) -> tuple[str, TopoDS_Edge] | None:
    edges = get_indexed_edges(shape)
    if not edges:
        return None
    by_id = {eid: e for eid, e in edges}

    if ref.entity_id in by_id:
        e = by_id[ref.entity_id]
        if ref.signature is None:
            return (ref.entity_id, e)
        sig = edge_signature(e)
        if _signature_cost(sig, ref.signature) < 12.0:
            return (ref.entity_id, e)

    if ref.signature is not None:
        best: tuple[float, str, TopoDS_Edge] | None = None
        for eid, e in edges:
            cost = _signature_cost(edge_signature(e), ref.signature)
            if best is None or cost < best[0]:
                best = (cost, eid, e)
        if best is not None and best[0] < 150.0:
            return (best[1], best[2])

    if ref.entity_id in by_id:
        return (ref.entity_id, by_id[ref.entity_id])
    return None


def resolve_vertex_ref(shape: TopoDS_Shape, ref: TopologyRef) -> tuple[str, TopoDS_Vertex] | None:
    verts = get_indexed_vertices(shape)
    if not verts:
        return None
    by_id = {vid: v for vid, v in verts}
    if ref.entity_id in by_id and ref.signature is None:
        return (ref.entity_id, by_id[ref.entity_id])
    if ref.signature and ref.signature.centroid:
        best: tuple[float, str, TopoDS_Vertex] | None = None
        for vid, v in verts:
            pt = BRep_Tool.Pnt_s(v)
            d = _vec_dist([pt.X(), pt.Y(), pt.Z()], ref.signature.centroid)
            if best is None or d < best[0]:
                best = (d, vid, v)
        if best is not None:
            return (best[1], best[2])
    if ref.entity_id in by_id:
        return (ref.entity_id, by_id[ref.entity_id])
    return None


def find_tangent_edge_loop(
    shape: TopoDS_Shape,
    seed_edge_id: str,
    angle_tolerance_deg: float = 12.0,
) -> list[str]:
    """Expand a seed edge into its smooth G1-tangent connected edge loop via OpenCASCADE."""
    indexed = get_indexed_edges(shape)
    id_by_edge: dict[int, str] = {}
    edge_by_id: dict[str, TopoDS_Edge] = {}
    for eid, e in indexed:
        edge_by_id[eid] = e
        id_by_edge[hash(e.TShape())] = eid

    if seed_edge_id not in edge_by_id:
        return []

    # Map every vertex to its incident edges via OpenCASCADE topology map
    v_to_e = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape, TopAbs_VERTEX, TopAbs_EDGE, v_to_e)

    cos_tol = math.cos(math.radians(angle_tolerance_deg))

    def _edge_end_tangents(e: TopoDS_Edge) -> list[tuple[gp_Pnt, gp_Vec]]:
        ad = BRepAdaptor_Curve(e)
        f, l = ad.FirstParameter(), ad.LastParameter()
        p1, v1 = gp_Pnt(), gp_Vec()
        p2, v2 = gp_Pnt(), gp_Vec()
        ad.D1(f, p1, v1)
        ad.D1(l, p2, v2)
        out: list[tuple[gp_Pnt, gp_Vec]] = []
        if v1.Magnitude() > 1e-9:
            v1.Normalize()
            out.append((p1, v1))
        if v2.Magnitude() > 1e-9:
            v2.Normalize()
            out.append((p2, v2))
        return out

    # Precompute endpoints + unit tangents for all indexed edges
    end_info: dict[str, list[tuple[gp_Pnt, gp_Vec]]] = {
        eid: _edge_end_tangents(e) for eid, e in indexed
    }

    visited: list[str] = [seed_edge_id]
    visited_set: set[str] = {seed_edge_id}
    queue: list[str] = [seed_edge_id]

    while queue:
        curr_id = queue.pop(0)
        curr_ends = end_info.get(curr_id, [])
        for p_cur, t_cur in curr_ends:
            for cand_id, cand_ends in end_info.items():
                if cand_id in visited_set:
                    continue
                for p_cand, t_cand in cand_ends:
                    if p_cur.Distance(p_cand) < 1e-3:
                        dot = abs(t_cur.Dot(t_cand))
                        if dot >= cos_tol:
                            visited_set.add(cand_id)
                            visited.append(cand_id)
                            queue.append(cand_id)
                            break

    return visited
