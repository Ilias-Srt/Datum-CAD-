"""OpenCASCADE B-Rep tessellation and analytical topology extraction.

All geometry, triangulation, normals, edge polylines, bounding boxes, and exact
analytical surface/curve properties are computed directly from OpenCASCADE
TopoDS_Shape entities via OCP bindings.
"""

from __future__ import annotations

import math
from typing import Optional

from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp, BRepGProp_Face
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.GCPnts import GCPnts_TangentialDeflection, GCPnts_UniformDeflection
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
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Edge, TopoDS_Face, TopoDS_Shape
from OCP.TopTools import TopTools_IndexedMapOfShape

from models.geometry import (
    BoundingBox,
    CurveType,
    EdgeMetadata,
    FaceMetadata,
    MassProperties,
    SurfaceType,
    TessellatedBody,
    TessellatedEdge,
    TessellatedFace,
    VertexData,
)


def _round_vec(x: float, y: float, z: float, digits: int = 5) -> list[float]:
    return [round(float(x), digits), round(float(y), digits), round(float(z), digits)]


def _normalize(x: float, y: float, z: float) -> list[float]:
    mag = math.sqrt(x * x + y * y + z * z)
    if mag < 1e-12:
        return [0.0, 0.0, 1.0]
    return [x / mag, y / mag, z / mag]


def _extract_face_metadata(face: TopoDS_Face, face_id: str) -> FaceMetadata:
    adaptor = BRepAdaptor_Surface(face, True)
    surf_type = adaptor.GetType()
    is_reversed = face.Orientation() == TopAbs_REVERSED
    sign = -1.0 if is_reversed else 1.0

    # Exact area and center of mass on the surface
    sprops = GProp_GProps()
    BRepGProp.SurfaceProperties_s(face, sprops)
    area = float(sprops.Mass())
    com = sprops.CentreOfMass()
    center = _round_vec(com.X(), com.Y(), com.Z())

    # Evaluate outward normal at mid-UV as a reliable analytical direction
    u_mid = 0.5 * (adaptor.FirstUParameter() + adaptor.LastUParameter())
    v_mid = 0.5 * (adaptor.FirstVParameter() + adaptor.LastVParameter())
    prop_face = BRepGProp_Face(face)
    p_mid = gp_Pnt()
    n_vec = gp_Vec()
    prop_face.Normal(u_mid, v_mid, p_mid, n_vec)
    if n_vec.Magnitude() > 1e-12:
        n_vec.Normalize()
        mid_normal = _round_vec(n_vec.X(), n_vec.Y(), n_vec.Z())
    else:
        mid_normal = None

    surface_kind: SurfaceType = "bspline"
    origin: Optional[list[float]] = None
    normal: Optional[list[float]] = mid_normal
    axis: Optional[list[float]] = None
    radius: Optional[float] = None
    minor_radius: Optional[float] = None
    semi_angle_deg: Optional[float] = None

    if surf_type == GeomAbs_Plane:
        surface_kind = "plane"
        pln = adaptor.Plane()
        loc = pln.Location()
        d = pln.Axis().Direction()
        nx, ny, nz = d.X() * sign, d.Y() * sign, d.Z() * sign
        origin = _round_vec(loc.X(), loc.Y(), loc.Z())
        normal = _round_vec(nx, ny, nz)
        axis = normal

    elif surf_type == GeomAbs_Cylinder:
        surface_kind = "cylinder"
        cyl = adaptor.Cylinder()
        ax = cyl.Axis()
        loc = ax.Location()
        d = ax.Direction()
        origin = _round_vec(loc.X(), loc.Y(), loc.Z())
        axis = _round_vec(d.X(), d.Y(), d.Z())
        radius = round(float(cyl.Radius()), 5)

    elif surf_type == GeomAbs_Cone:
        surface_kind = "cone"
        cone = adaptor.Cone()
        ax = cone.Axis()
        loc = ax.Location()
        d = ax.Direction()
        origin = _round_vec(loc.X(), loc.Y(), loc.Z())
        axis = _round_vec(d.X(), d.Y(), d.Z())
        radius = round(float(cone.RefRadius()), 5)
        semi_angle_deg = round(math.degrees(abs(float(cone.SemiAngle()))), 4)

    elif surf_type == GeomAbs_Sphere:
        surface_kind = "sphere"
        sph = adaptor.Sphere()
        loc = sph.Location()
        origin = _round_vec(loc.X(), loc.Y(), loc.Z())
        radius = round(float(sph.Radius()), 5)

    elif surf_type == GeomAbs_Torus:
        surface_kind = "torus"
        tor = adaptor.Torus()
        ax = tor.Axis()
        loc = ax.Location()
        d = ax.Direction()
        origin = _round_vec(loc.X(), loc.Y(), loc.Z())
        axis = _round_vec(d.X(), d.Y(), d.Z())
        radius = round(float(tor.MajorRadius()), 5)
        minor_radius = round(float(tor.MinorRadius()), 5)

    else:
        surface_kind = "bspline"
        origin = center

    return FaceMetadata(
        face_id=face_id,
        surface_type=surface_kind,
        origin=origin,
        normal=normal,
        axis=axis,
        radius=radius,
        minor_radius=minor_radius,
        semi_angle_deg=semi_angle_deg,
        area=round(area, 5),
        center=center,
    )


def _tessellate_face(face: TopoDS_Face, face_id: str) -> Optional[TessellatedFace]:
    loc = TopLoc_Location()
    tri = BRep_Tool.Triangulation_s(face, loc)
    if tri is None or tri.NbNodes() == 0 or tri.NbTriangles() == 0:
        return None

    trsf = loc.Transformation()
    is_identity = loc.IsIdentity()
    is_reversed = face.Orientation() == TopAbs_REVERSED
    nb_nodes = tri.NbNodes()
    nb_tris = tri.NbTriangles()

    positions: list[float] = []
    normals: list[float] = []

    has_uv = tri.HasUVNodes()
    prop_face = BRepGProp_Face(face) if has_uv else None
    p_tmp = gp_Pnt()
    n_tmp = gp_Vec()

    for i in range(1, nb_nodes + 1):
        pt = tri.Node(i)
        if not is_identity:
            pt = pt.Transformed(trsf)
        positions.extend([round(pt.X(), 5), round(pt.Y(), 5), round(pt.Z(), 5)])

        if prop_face is not None:
            uv = tri.UVNode(i)
            prop_face.Normal(uv.X(), uv.Y(), p_tmp, n_tmp)
            if n_tmp.Magnitude() > 1e-12:
                n_tmp.Normalize()
                normals.extend([round(n_tmp.X(), 5), round(n_tmp.Y(), 5), round(n_tmp.Z(), 5)])
            else:
                normals.extend([0.0, 0.0, 0.0])
        else:
            normals.extend([0.0, 0.0, 0.0])

    indices: list[int] = []
    # Also accumulate triangle normals for any vertex whose analytical UV normal was degenerate
    accum_normals = [0.0] * (nb_nodes * 3)

    for i in range(1, nb_tris + 1):
        n1, n2, n3 = tri.Triangle(i).Get()
        i0, i1, i2 = n1 - 1, n2 - 1, n3 - 1
        if is_reversed:
            i1, i2 = i2, i1
        indices.extend([i0, i1, i2])

        # Geometric triangle normal fallback
        ax, ay, az = positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]
        bx, by, bz = positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]
        cx, cy, cz = positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]
        ux, uy, uz = bx - ax, by - ay, bz - az
        vx, vy, vz = cx - ax, cy - ay, cz - az
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        for idx in (i0, i1, i2):
            accum_normals[idx * 3] += nx
            accum_normals[idx * 3 + 1] += ny
            accum_normals[idx * 3 + 2] += nz

    # Fill any zero normals from triangle normal accumulation
    for idx in range(nb_nodes):
        base = idx * 3
        nx, ny, nz = normals[base], normals[base + 1], normals[base + 2]
        if nx * nx + ny * ny + nz * nz < 1e-9:
            fnx, fny, fnz = _normalize(
                accum_normals[base], accum_normals[base + 1], accum_normals[base + 2]
            )
            normals[base] = round(fnx, 5)
            normals[base + 1] = round(fny, 5)
            normals[base + 2] = round(fnz, 5)

    metadata = _extract_face_metadata(face, face_id)
    return TessellatedFace(
        face_id=face_id,
        positions=positions,
        normals=normals,
        indices=indices,
        metadata=metadata,
    )


def _tessellate_edge(edge: TopoDS_Edge, edge_id: str, deflection: float) -> Optional[TessellatedEdge]:
    if BRep_Tool.Degenerated_s(edge):
        return None

    adaptor = BRepAdaptor_Curve(edge)
    first = adaptor.FirstParameter()
    last = adaptor.LastParameter()
    if not (math.isfinite(first) and math.isfinite(last)) or abs(last - first) < 1e-12:
        return None

    curve_enum = adaptor.GetType()
    p_start = adaptor.Value(first)
    p_end = adaptor.Value(last)
    start = _round_vec(p_start.X(), p_start.Y(), p_start.Z())
    end = _round_vec(p_end.X(), p_end.Y(), p_end.Z())

    # Exact edge length
    lprops = GProp_GProps()
    BRepGProp.LinearProperties_s(edge, lprops)
    length = round(float(lprops.Mass()), 5)

    is_closed = p_start.Distance(p_end) < 1e-4

    curve_kind: CurveType = "bspline"
    center: Optional[list[float]] = None
    axis: Optional[list[float]] = None
    radius: Optional[float] = None

    points: list[float] = []

    if curve_enum == GeomAbs_Line:
        curve_kind = "line"
        line = adaptor.Line()
        d = line.Direction()
        axis = _round_vec(d.X(), d.Y(), d.Z())
        points = start + end
    else:
        if curve_enum == GeomAbs_Circle:
            circ = adaptor.Circle()
            c_loc = circ.Location()
            c_dir = circ.Axis().Direction()
            center = _round_vec(c_loc.X(), c_loc.Y(), c_loc.Z())
            axis = _round_vec(c_dir.X(), c_dir.Y(), c_dir.Z())
            radius = round(float(circ.Radius()), 5)
            is_full_circle = abs(abs(last - first) - 2.0 * math.pi) < 1e-3
            curve_kind = "circle" if is_full_circle else "arc"
            is_closed = is_full_circle or is_closed
        elif curve_enum == GeomAbs_Ellipse:
            curve_kind = "ellipse"
            elips = adaptor.Ellipse()
            c_loc = elips.Location()
            c_dir = elips.Axis().Direction()
            center = _round_vec(c_loc.X(), c_loc.Y(), c_loc.Z())
            axis = _round_vec(c_dir.X(), c_dir.Y(), c_dir.Z())
            radius = round(float(elips.MajorRadius()), 5)
        else:
            curve_kind = "bspline"

        # Discretize curve with smooth angular & linear tolerance
        discretized = False
        try:
            algo = GCPnts_TangentialDeflection(adaptor, 0.08, max(deflection * 0.5, 0.02), 8)
            nb_pts = algo.NbPoints()
            if nb_pts >= 2:
                for idx in range(1, nb_pts + 1):
                    pt = algo.Value(idx)
                    points.extend([round(pt.X(), 5), round(pt.Y(), 5), round(pt.Z(), 5)])
                discretized = True
        except Exception:
            discretized = False

        if not discretized:
            try:
                algo2 = GCPnts_UniformDeflection(adaptor, max(deflection * 0.5, 0.02))
                if algo2.IsDone() and algo2.NbPoints() >= 2:
                    for idx in range(1, algo2.NbPoints() + 1):
                        pt = algo2.Value(idx)
                        points.extend([round(pt.X(), 5), round(pt.Y(), 5), round(pt.Z(), 5)])
                    discretized = True
            except Exception:
                discretized = False

        if not discretized:
            steps = 32
            for s in range(steps + 1):
                u = first + (last - first) * (s / steps)
                pt = adaptor.Value(u)
                points.extend([round(pt.X(), 5), round(pt.Y(), 5), round(pt.Z(), 5)])

    metadata = EdgeMetadata(
        edge_id=edge_id,
        curve_type=curve_kind,
        start=start,
        end=end,
        center=center,
        axis=axis,
        radius=radius,
        length=length,
        is_closed=is_closed,
    )
    return TessellatedEdge(edge_id=edge_id, points=points, metadata=metadata)


def tessellate_shape(
    shape: TopoDS_Shape,
    body_id: str = "B0",
    name: str = "Solid1",
    material: str = "Aluminum 6061-T6",
    density_g_cm3: float = 2.70,
    linear_deflection: float = 0.08,
    angular_deflection: float = 0.25,
) -> TessellatedBody:
    """Tessellate an OpenCASCADE TopoDS_Shape into analytical faces, edges, and vertices."""
    # Ensure fresh B-Rep triangulation across the entire shape
    mesher = BRepMesh_IncrementalMesh(shape, linear_deflection, False, angular_deflection, True)
    mesher.Perform()

    # Exact bounding box
    bbox = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, bbox, True, False)
    xmin, ymin, zmin, xmax, ymax, zmax = bbox.Get()
    bounding_box = BoundingBox(
        min=_round_vec(xmin, ymin, zmin),
        max=_round_vec(xmax, ymax, zmax),
    )

    # Exact volume, surface area, center of mass
    vprops = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, vprops)
    volume_mm3 = float(vprops.Mass())
    com = vprops.CentreOfMass()

    sprops = GProp_GProps()
    BRepGProp.SurfaceProperties_s(shape, sprops)
    surface_area_mm2 = float(sprops.Mass())

    mass_g = (volume_mm3 / 1000.0) * density_g_cm3
    mass_properties = MassProperties(
        volume_mm3=round(volume_mm3, 3),
        surface_area_mm2=round(surface_area_mm2, 3),
        center_of_mass=_round_vec(com.X(), com.Y(), com.Z(), 4),
        density_g_cm3=density_g_cm3,
        mass_g=round(mass_g, 3),
        material_name=material,
    )

    # Extract faces deterministically via TopTools_IndexedMapOfShape
    face_map = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_FACE, face_map)
    faces: list[TessellatedFace] = []
    for idx in range(1, face_map.Extent() + 1):
        occ_face = TopoDS.Face_s(face_map.FindKey(idx))
        face_id = f"F{idx - 1}"
        tess_face = _tessellate_face(occ_face, face_id)
        if tess_face is not None:
            faces.append(tess_face)

    # Extract edges deterministically
    edge_map = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_EDGE, edge_map)
    edges: list[TessellatedEdge] = []
    edge_counter = 0
    for idx in range(1, edge_map.Extent() + 1):
        occ_edge = TopoDS.Edge_s(edge_map.FindKey(idx))
        edge_id = f"E{edge_counter}"
        tess_edge = _tessellate_edge(occ_edge, edge_id, linear_deflection)
        if tess_edge is not None:
            edges.append(tess_edge)
            edge_counter += 1

    # Extract vertices deterministically
    vertex_map = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, TopAbs_VERTEX, vertex_map)
    vertices: list[VertexData] = []
    for idx in range(1, vertex_map.Extent() + 1):
        occ_vertex = TopoDS.Vertex_s(vertex_map.FindKey(idx))
        pt = BRep_Tool.Pnt_s(occ_vertex)
        vertices.append(
            VertexData(
                vertex_id=f"V{idx - 1}",
                position=_round_vec(pt.X(), pt.Y(), pt.Z()),
            )
        )

    return TessellatedBody(
        body_id=body_id,
        name=name,
        material=material,
        faces=faces,
        edges=edges,
        vertices=vertices,
        bounding_box=bounding_box,
        mass_properties=mass_properties,
    )
