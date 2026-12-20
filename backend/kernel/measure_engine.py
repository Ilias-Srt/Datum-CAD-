"""Stage 8: Precision OpenCASCADE B-Rep Measure Engine using BRepExtrema_DistShapeShape."""

from __future__ import annotations

import math
from typing import Any, Optional

from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakeVertex
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.BRepGProp import BRepGProp
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Cylinder, GeomAbs_Line, GeomAbs_Plane
from OCP.gp import gp_Dir, gp_Pln, gp_Pnt
from OCP.GProp import GProp_GProps
from OCP.TopoDS import TopoDS_Shape

from kernel.part_engine import part_engine
from kernel.topo_matcher import get_indexed_edges, get_indexed_faces, get_indexed_vertices


def _resolve_measure_entity(ent: dict[str, Any]) -> tuple[TopoDS_Shape, dict[str, Any]]:
    """Resolve a frontend SelectedEntity dict to an exact OpenCASCADE TopoDS_Shape + analytical metadata."""
    kind = ent.get("kind")
    eid = ent.get("id", "")
    bid = ent.get("bodyId", "B0")

    if kind == "origin":
        if eid == "PLANE_XY":
            f = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), -200, 200, -200, 200).Face()
            return f, {"label": "XY Origin Plane", "normal": [0, 0, 1], "type": "plane"}
        if eid == "PLANE_XZ":
            f = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), -200, 200, -200, 200).Face()
            return f, {"label": "XZ Origin Plane", "normal": [0, 1, 0], "type": "plane"}
        if eid == "PLANE_YZ":
            f = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), -200, 200, -200, 200).Face()
            return f, {"label": "YZ Origin Plane", "normal": [1, 0, 0], "type": "plane"}
        if eid == "AXIS_X":
            e = BRepBuilderAPI_MakeEdge(gp_Pnt(-200, 0, 0), gp_Pnt(200, 0, 0)).Edge()
            return e, {"label": "X Axis", "axis": [1, 0, 0], "type": "line"}
        if eid == "AXIS_Y":
            e = BRepBuilderAPI_MakeEdge(gp_Pnt(0, -200, 0), gp_Pnt(0, 200, 0)).Edge()
            return e, {"label": "Y Axis", "axis": [0, 1, 0], "type": "line"}
        if eid == "AXIS_Z":
            e = BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, -200), gp_Pnt(0, 0, 200)).Edge()
            return e, {"label": "Z Axis", "axis": [0, 0, 1], "type": "line"}
        v = BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 0)).Vertex()
        return v, {"label": "Origin (0,0,0)", "center": [0, 0, 0], "type": "vertex"}

    shp = part_engine.get_active_occ_shape(bid)
    if kind == "face":
        faces = dict(get_indexed_faces(shp))
        if eid not in faces:
            raise KeyError(f"Face {eid} not found.")
        f = faces[eid]
        surf = BRepAdaptor_Surface(f, True)
        props = GProp_GProps()
        BRepGProp.SurfaceProperties_s(f, props)
        area = float(props.Mass())
        c = props.CentreOfMass()
        meta: dict[str, Any] = {"label": f"Face {eid}", "area_mm2": round(area, 4), "center": [c.X(), c.Y(), c.Z()]}
        if surf.GetType() == GeomAbs_Plane:
            d = surf.Plane().Axis().Direction()
            meta["type"] = "plane"
            meta["normal"] = [d.X(), d.Y(), d.Z()]
        elif surf.GetType() == GeomAbs_Cylinder:
            cyl = surf.Cylinder()
            d = cyl.Axis().Direction()
            loc = cyl.Location()
            meta["type"] = "cylinder"
            meta["radius_mm"] = round(float(cyl.Radius()), 4)
            meta["diameter_mm"] = round(float(cyl.Radius()) * 2.0, 4)
            meta["axis"] = [d.X(), d.Y(), d.Z()]
            meta["center"] = [loc.X(), loc.Y(), loc.Z()]
        return f, meta

    if kind == "edge":
        edges = dict(get_indexed_edges(shp))
        if eid not in edges:
            raise KeyError(f"Edge {eid} not found.")
        e = edges[eid]
        adaptor = BRepAdaptor_Curve(e)
        props = GProp_GProps()
        BRepGProp.LinearProperties_s(e, props)
        length = float(props.Mass())
        meta = {"label": f"Edge {eid}", "length_mm": round(length, 4)}
        if adaptor.GetType() == GeomAbs_Line:
            d = adaptor.Line().Direction()
            meta["type"] = "line"
            meta["axis"] = [d.X(), d.Y(), d.Z()]
        elif adaptor.GetType() == GeomAbs_Circle:
            circ = adaptor.Circle()
            loc = circ.Location()
            d = circ.Axis().Direction()
            meta["type"] = "circle"
            meta["radius_mm"] = round(float(circ.Radius()), 4)
            meta["diameter_mm"] = round(float(circ.Radius()) * 2.0, 4)
            meta["center"] = [loc.X(), loc.Y(), loc.Z()]
            meta["axis"] = [d.X(), d.Y(), d.Z()]
        return e, meta

    if kind == "vertex":
        verts = dict(get_indexed_vertices(shp))
        if eid not in verts:
            raise KeyError(f"Vertex {eid} not found.")
        v = verts[eid]
        from OCP.BRep import BRep_Tool
        p = BRep_Tool.Pnt_s(v)
        return v, {"label": f"Vertex {eid}", "type": "vertex", "center": [p.X(), p.Y(), p.Z()]}

    return shp, {"label": f"Body {bid}", "type": "body"}


def measure_entities(entity_a: dict[str, Any], entity_b: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Compute exact OpenCASCADE BRepExtrema_DistShapeShape measurements between 1 or 2 entities."""
    shp_a, meta_a = _resolve_measure_entity(entity_a)
    if entity_b is None:
        return {
            "mode": "single",
            "entity_a": meta_a,
            "summary": _single_summary(meta_a),
        }

    shp_b, meta_b = _resolve_measure_entity(entity_b)
    ext = BRepExtrema_DistShapeShape(shp_a, shp_b)
    ext.Perform()
    if not ext.IsDone() or ext.NbSolution() < 1:
        raise RuntimeError("OpenCASCADE BRepExtrema_DistShapeShape did not find a solution.")

    dist = float(ext.Value())
    pa = ext.PointOnShape1(1)
    pb = ext.PointOnShape2(1)
    p1 = [round(pa.X(), 4), round(pa.Y(), 4), round(pa.Z(), 4)]
    p2 = [round(pb.X(), 4), round(pb.Y(), 4), round(pb.Z(), 4)]
    delta = [
        round(abs(pb.X() - pa.X()), 4),
        round(abs(pb.Y() - pa.Y()), 4),
        round(abs(pb.Z() - pa.Z()), 4),
    ]

    # Center-to-center distance for cylindrical faces / circular edges
    center_dist: Optional[float] = None
    ca = meta_a.get("center")
    cb = meta_b.get("center")
    if ca and cb and meta_a.get("type") in ("cylinder", "circle") and meta_b.get("type") in ("cylinder", "circle"):
        center_dist = round(math.dist(ca, cb), 4)

    # Exact angle between normals / axes
    angle_deg: Optional[float] = None
    dir_a = meta_a.get("normal") or meta_a.get("axis")
    dir_b = meta_b.get("normal") or meta_b.get("axis")
    if dir_a and dir_b:
        ma = math.sqrt(sum(x * x for x in dir_a))
        mb = math.sqrt(sum(x * x for x in dir_b))
        if ma > 1e-9 and mb > 1e-9:
            dot = max(-1.0, min(1.0, sum(a * b for a, b in zip(dir_a, dir_b)) / (ma * mb)))
            angle_deg = round(math.degrees(math.acos(abs(dot))), 3)

    return {
        "mode": "pair",
        "entity_a": meta_a,
        "entity_b": meta_b,
        "min_distance_mm": round(dist, 4),
        "delta_mm": delta,
        "point_a": p1,
        "point_b": p2,
        "center_to_center_mm": center_dist,
        "angle_deg": angle_deg,
    }


def _single_summary(m: dict[str, Any]) -> str:
    if "diameter_mm" in m:
        return f"Ø {m['diameter_mm']:.2f} mm (R {m['radius_mm']:.2f} mm)"
    if "length_mm" in m:
        return f"Length {m['length_mm']:.2f} mm"
    if "area_mm2" in m:
        return f"Area {m['area_mm2']:.2f} mm²"
    return m.get("label", "Entity")
