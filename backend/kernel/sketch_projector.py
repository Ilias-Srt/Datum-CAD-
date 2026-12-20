"""OpenCASCADE 3D-to-2D Project Geometry onto an active SketchPlane.

Projects any 3D B-Rep edge or planar/curved face boundary from the active
OpenCASCADE TopoDS_Shape onto the sketch plane as locked reference geometry.
"""

from __future__ import annotations

import math

from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.GCPnts import GCPnts_TangentialDeflection
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Line
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Edge, TopoDS_Shape
from OCP.TopTools import TopTools_IndexedMapOfShape

from models.sketch import SketchEntity, SketchPlane


def _dot(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _project_point_to_uv(pt: tuple[float, float, float], plane: SketchPlane) -> tuple[float, float]:
    dx = pt[0] - plane.origin[0]
    dy = pt[1] - plane.origin[1]
    dz = pt[2] - plane.origin[2]
    u = dx * plane.u_axis[0] + dy * plane.u_axis[1] + dz * plane.u_axis[2]
    v = dx * plane.v_axis[0] + dy * plane.v_axis[1] + dz * plane.v_axis[2]
    return (round(u, 5), round(v, 5))


def _project_occ_edge(
    edge: TopoDS_Edge,
    plane: SketchPlane,
    id_prefix: str,
) -> SketchEntity | None:
    if BRep_Tool.Degenerated_s(edge):
        return None

    adaptor = BRepAdaptor_Curve(edge)
    first = adaptor.FirstParameter()
    last = adaptor.LastParameter()
    if not (math.isfinite(first) and math.isfinite(last)) or abs(last - first) < 1e-9:
        return None

    ctype = adaptor.GetType()

    # 1. Exact straight line projection
    if ctype == GeomAbs_Line:
        p1 = adaptor.Value(first)
        p2 = adaptor.Value(last)
        u1, v1 = _project_point_to_uv((p1.X(), p1.Y(), p1.Z()), plane)
        u2, v2 = _project_point_to_uv((p2.X(), p2.Y(), p2.Z()), plane)
        if math.hypot(u2 - u1, v2 - v1) < 1e-3:
            return SketchEntity(
                id=id_prefix,
                type="point",
                projected=True,
                fixed=True,
                x=u1,
                y=v1,
            )
        return SketchEntity(
            id=id_prefix,
            type="line",
            projected=True,
            fixed=True,
            x1=u1,
            y1=v1,
            x2=u2,
            y2=v2,
        )

    # 2. Exact circle / arc projection when parallel to sketch plane
    if ctype == GeomAbs_Circle:
        circ = adaptor.Circle()
        c_dir = circ.Axis().Direction()
        axis = [c_dir.X(), c_dir.Y(), c_dir.Z()]
        alignment = abs(_dot(axis, plane.normal))
        if alignment > 0.998:
            loc = circ.Location()
            cu, cv = _project_point_to_uv((loc.X(), loc.Y(), loc.Z()), plane)
            r = round(float(circ.Radius()), 5)
            is_full = abs(abs(last - first) - 2.0 * math.pi) < 1e-3
            if is_full:
                return SketchEntity(
                    id=id_prefix,
                    type="circle",
                    projected=True,
                    fixed=True,
                    cx=cu,
                    cy=cv,
                    r=r,
                )
            p_start = adaptor.Value(first)
            p_mid = adaptor.Value(0.5 * (first + last))
            p_end = adaptor.Value(last)
            su, sv = _project_point_to_uv((p_start.X(), p_start.Y(), p_start.Z()), plane)
            mu, mv = _project_point_to_uv((p_mid.X(), p_mid.Y(), p_mid.Z()), plane)
            eu, ev = _project_point_to_uv((p_end.X(), p_end.Y(), p_end.Z()), plane)

            a_start = math.atan2(sv - cv, su - cu)
            a_mid = math.atan2(mv - cv, mu - cu)
            a_end = math.atan2(ev - cv, eu - cu)

            # Determine CCW orientation in sketch plane so midpoint lies inside [a1, a2]
            def _ccw_delta(a: float, b: float) -> float:
                d = (b - a) % (2.0 * math.pi)
                return d

            if _ccw_delta(a_start, a_mid) <= _ccw_delta(a_start, a_end) + 1e-4:
                a1, a2 = a_start, a_start + _ccw_delta(a_start, a_end)
            else:
                a1, a2 = a_end, a_end + _ccw_delta(a_end, a_start)

            return SketchEntity(
                id=id_prefix,
                type="arc",
                projected=True,
                fixed=True,
                cx=cu,
                cy=cv,
                r=r,
                start_angle=round(a1, 6),
                end_angle=round(a2, 6),
            )

    # 3. General curve or oblique circle projected via smooth sampling -> spline
    pts_uv: list[list[float]] = []
    try:
        algo = GCPnts_TangentialDeflection(adaptor, 0.12, 0.08, 6)
        n = algo.NbPoints()
        for i in range(1, n + 1):
            p = algo.Value(i)
            u, v = _project_point_to_uv((p.X(), p.Y(), p.Z()), plane)
            pts_uv.append([u, v])
    except Exception:
        steps = 20
        for s in range(steps + 1):
            p = adaptor.Value(first + (last - first) * (s / steps))
            u, v = _project_point_to_uv((p.X(), p.Y(), p.Z()), plane)
            pts_uv.append([u, v])

    if len(pts_uv) < 2:
        return None

    # Deduplicate consecutive near-identical points
    cleaned: list[list[float]] = [pts_uv[0]]
    for pt in pts_uv[1:]:
        if math.hypot(pt[0] - cleaned[-1][0], pt[1] - cleaned[-1][1]) > 1e-3:
            cleaned.append(pt)
    if len(cleaned) < 2:
        return None
    if len(cleaned) == 2:
        return SketchEntity(
            id=id_prefix,
            type="line",
            projected=True,
            fixed=True,
            x1=cleaned[0][0],
            y1=cleaned[0][1],
            x2=cleaned[1][0],
            y2=cleaned[1][1],
        )

    return SketchEntity(
        id=id_prefix,
        type="spline",
        projected=True,
        fixed=True,
        points=cleaned,
    )


def project_brep_target_to_sketch(
    shape: TopoDS_Shape,
    plane: SketchPlane,
    target_kind: str,
    target_id: str,
    start_index: int = 1,
) -> tuple[list[SketchEntity], str]:
    """Project a B-Rep edge (E#) or face boundary (F#) from an OpenCASCADE shape onto plane."""
    projected: list[SketchEntity] = []
    counter = start_index

    if target_kind == "edge":
        edge_map = TopTools_IndexedMapOfShape()
        TopExp.MapShapes_s(shape, TopAbs_EDGE, edge_map)
        # Match exact non-degenerate E0..En indexing from tessellator.py
        idx_non_degen = 0
        target_idx = int(target_id.lstrip("E"))
        for i in range(1, edge_map.Extent() + 1):
            occ_edge = TopoDS.Edge_s(edge_map.FindKey(i))
            if BRep_Tool.Degenerated_s(occ_edge):
                continue
            if idx_non_degen == target_idx:
                ent = _project_occ_edge(occ_edge, plane, f"proj_{target_id}_{counter}")
                if ent is not None:
                    projected.append(ent)
                return projected, f"Edge {target_id}"
            idx_non_degen += 1
        raise ValueError(f"Edge '{target_id}' not found on active solid")

    if target_kind == "face":
        face_map = TopTools_IndexedMapOfShape()
        TopExp.MapShapes_s(shape, TopAbs_FACE, face_map)
        target_idx = int(target_id.lstrip("F"))
        if target_idx < 0 or target_idx >= face_map.Extent():
            raise ValueError(f"Face '{target_id}' not found on active solid")
        occ_face = TopoDS.Face_s(face_map.FindKey(target_idx + 1))

        # Extract unique boundary edges of this face
        seen = TopTools_IndexedMapOfShape()
        exp = TopExp_Explorer(occ_face, TopAbs_EDGE)
        while exp.More():
            e = TopoDS.Edge_s(exp.Current())
            if not seen.Contains(e):
                seen.Add(e)
                ent = _project_occ_edge(e, plane, f"proj_{target_id}_{counter}")
                if ent is not None:
                    projected.append(ent)
                    counter += 1
            exp.Next()
        return projected, f"Face {target_id} ({len(projected)} curves)"

    raise ValueError(f"Unsupported projection target kind: {target_kind}")
