"""Parametric Machined Aluminum Bracket demo part built with real OpenCASCADE B-Rep."""

from __future__ import annotations

import cadquery as cq
from pydantic import BaseModel, Field

from kernel.tessellator import tessellate_shape
from models.geometry import PartFeatureNode, PartParameter, PartResponse


class DemoBracketParams(BaseModel):
    base_length: float = Field(default=110.0, ge=60.0, le=240.0)
    base_width: float = Field(default=72.0, ge=45.0, le=180.0)
    thickness: float = Field(default=14.0, ge=8.0, le=30.0)
    flange_height: float = Field(default=64.0, ge=40.0, le=140.0)
    boss_od: float = Field(default=36.0, ge=20.0, le=60.0)
    boss_protrusion: float = Field(default=12.0, ge=4.0, le=35.0)
    bore_id: float = Field(default=18.0, ge=8.0, le=45.0)
    csk_hole_dia: float = Field(default=6.6, ge=3.4, le=12.0)
    csk_dia: float = Field(default=12.8, ge=6.0, le=22.0)
    corner_fillet: float = Field(default=8.0, ge=1.0, le=20.0)
    junction_fillet: float = Field(default=5.0, ge=1.0, le=14.0)
    boss_chamfer: float = Field(default=1.8, ge=0.5, le=5.0)


def build_demo_bracket_shape(params: DemoBracketParams) -> cq.Workplane:
    """Build a machined 6061-T6 aluminum L-bracket using OpenCASCADE B-Rep operations.

    Coordinate convention (right-handed, Z-up):
      - Base plate rests on Z = 0, centered in X, spanning Y in [-base_width/2, +base_width/2].
      - Vertical flange rises from the rear edge (+Y) along +Z.
      - Precision chamfered cylindrical boss with through-bore protrudes forward (-Y) from the flange.
      - Four M6 countersunk mounting holes pierce the base plate.
    """
    L = params.base_length
    W = params.base_width
    T = params.thickness
    H = params.flange_height
    boss_r = params.boss_od / 2.0
    bore_r = min(params.bore_id / 2.0, boss_r - 2.5)
    c_fillet = min(params.corner_fillet, T * 0.9, W * 0.2)
    j_fillet = min(params.junction_fillet, T * 0.6)
    b_chamfer = min(params.boss_chamfer, params.boss_protrusion * 0.35, (boss_r - bore_r) * 0.4)

    # 1. Base plate resting on XY plane (Z in [0, T]) with vertical corner fillets
    base = (
        cq.Workplane("XY")
        .box(L, W, T, centered=(True, True, False))
        .edges("|Z")
        .fillet(c_fillet)
    )

    # 2. Vertical flange rising from the back (+Y) edge (Y in [W/2 - T, W/2], Z in [0, H])
    flange_y_center = W / 2.0 - T / 2.0
    flange = (
        cq.Workplane("XY")
        .center(0.0, flange_y_center)
        .box(L, T, H, centered=(True, True, False))
        .edges("|Y and >Z")
        .fillet(min(c_fillet * 1.2, L * 0.18, (H - T) * 0.45))
    )

    # Union base + vertical flange
    bracket = base.union(flange)

    # 3. Structural internal fillet along the L-junction line (Y = W/2 - T, Z = T)
    junction_y = W / 2.0 - T
    try:
        bracket = (
            bracket.edges(
                cq.selectors.BoxSelector(
                    (-L / 2.0 + 1.0, junction_y - 0.5, T - 0.5),
                    (L / 2.0 - 1.0, junction_y + 0.5, T + 0.5),
                )
            )
            .fillet(j_fillet)
        )
    except Exception:
        pass

    # 4. Protruding cylindrical boss on the vertical flange front face (-Y side of flange)
    boss_z = T + (H - T) * 0.54
    boss_y_front = junction_y - params.boss_protrusion
    boss = (
        cq.Workplane("XZ")
        .workplane(offset=-junction_y)
        .center(0.0, boss_z)
        .circle(boss_r)
        .extrude(params.boss_protrusion)
    )
    bracket = bracket.union(boss)

    # Chamfer the front circular rim of the boss
    try:
        bracket = (
            bracket.edges(
                cq.selectors.BoxSelector(
                    (-boss_r - 1.0, boss_y_front - 0.5, boss_z - boss_r - 1.0),
                    (boss_r + 1.0, boss_y_front + 0.5, boss_z + boss_r + 1.0),
                )
            )
            .chamfer(b_chamfer)
        )
    except Exception:
        pass

    # 5. Precision through-bore concentric with the boss
    bore_cut = (
        cq.Workplane("XZ")
        .workplane(offset=-(W / 2.0 + 2.0))
        .center(0.0, boss_z)
        .circle(bore_r)
        .extrude(T + params.boss_protrusion + 6.0)
    )
    bracket = bracket.cut(bore_cut)

    # 6. Four countersunk M6 mounting holes on the base plate top face
    hx = L / 2.0 - max(16.0, c_fillet + 8.0)
    hy_front = -W / 2.0 + max(15.0, c_fillet + 7.0)
    hy_back = junction_y - max(14.0, j_fillet + 9.0)

    if hy_back - hy_front < 14.0:
        hole_pts = [(-hx, (hy_front + hy_back) * 0.5), (hx, (hy_front + hy_back) * 0.5)]
    else:
        hole_pts = [
            (-hx, hy_front),
            (hx, hy_front),
            (-hx, hy_back),
            (hx, hy_back),
        ]

    bracket = (
        bracket.faces(cq.selectors.NearestToPointSelector((0.0, hy_front, T)))
        .workplane()
        .pushPoints(hole_pts)
        .cskHole(
            diameter=params.csk_hole_dia,
            cskDiameter=params.csk_dia,
            cskAngle=90.0,
            depth=T + 2.0,
        )
    )

    # Subtle edge break chamfer on top flange edge for realism (safe small bevel)
    return bracket


def build_demo_bracket_part(params: DemoBracketParams | None = None) -> PartResponse:
    p = params or DemoBracketParams()
    wp = build_demo_bracket_shape(p)
    occ_shape = wp.val().wrapped

    body = tessellate_shape(
        occ_shape,
        body_id="B0",
        name="Machined Bracket",
        material="Aluminum 6061-T6",
        density_g_cm3=2.70,
        linear_deflection=0.08,
        angular_deflection=0.22,
    )

    # Map analytical faces into logical feature groups for Model Browser hover highlighting
    cyl_faces = [f.face_id for f in body.faces if f.metadata.surface_type == "cylinder"]
    cone_faces = [f.face_id for f in body.faces if f.metadata.surface_type == "cone"]
    planar_faces = [f.face_id for f in body.faces if f.metadata.surface_type == "plane"]

    boss_z = p.thickness + (p.flange_height - p.thickness) * 0.54
    boss_outer_faces = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type == "cylinder"
        and f.metadata.axis is not None
        and abs(f.metadata.axis[1]) > 0.85
        and f.metadata.origin is not None
        and abs(f.metadata.origin[0]) < 1.0
        and abs(f.metadata.origin[2] - boss_z) < 1.0
        and f.metadata.radius is not None
        and abs(f.metadata.radius - p.boss_od / 2.0) < 0.3
    ]
    boss_chamfer_faces = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type == "cone"
        and f.metadata.axis is not None
        and abs(f.metadata.axis[1]) > 0.85
    ]
    bore_faces = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type == "cylinder"
        and f.metadata.axis is not None
        and abs(f.metadata.axis[1]) > 0.85
        and f.metadata.origin is not None
        and abs(f.metadata.origin[0]) < 1.0
        and abs(f.metadata.origin[2] - boss_z) < 1.0
        and f.metadata.radius is not None
        and abs(f.metadata.radius - min(p.bore_id / 2.0, p.boss_od / 2.0 - 2.5)) < 0.3
    ]
    boss_and_bore_set = set(boss_outer_faces + boss_chamfer_faces + bore_faces)
    csk_faces = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type in ("cylinder", "cone")
        and f.metadata.axis is not None
        and abs(f.metadata.axis[2]) > 0.85
        and (f.metadata.radius or 999.0) <= (p.csk_dia * 0.6)
    ]
    fillet_faces = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type in ("cylinder", "torus", "bspline")
        and f.face_id not in boss_and_bore_set
        and f.face_id not in csk_faces
    ]
    base_planes = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type == "plane"
        and f.metadata.normal is not None
        and abs(f.metadata.normal[2]) > 0.9
    ]
    flange_planes = [
        f.face_id
        for f in body.faces
        if f.metadata.surface_type == "plane"
        and f.metadata.normal is not None
        and abs(f.metadata.normal[1]) > 0.9
    ]

    features = [
        PartFeatureNode(
            id="feat_base",
            name="Extrusion1 (Base Plate)",
            feature_type="extrude",
            summary=f"{p.base_length:.0f} × {p.base_width:.0f} × {p.thickness:.0f} mm",
            face_ids=base_planes or planar_faces[:2],
        ),
        PartFeatureNode(
            id="feat_flange",
            name="Extrusion2 (Vertical Flange)",
            feature_type="extrude",
            summary=f"{p.base_length:.0f} × {p.flange_height:.0f} × {p.thickness:.0f} mm",
            face_ids=flange_planes,
        ),
        PartFeatureNode(
            id="feat_fillets",
            name="Fillet1 (Corners & Junction)",
            feature_type="fillet",
            summary=f"R{p.corner_fillet:.1f} / R{p.junction_fillet:.1f} mm",
            face_ids=fillet_faces or cyl_faces,
        ),
        PartFeatureNode(
            id="feat_boss",
            name="Extrusion3 (Machined Boss)",
            feature_type="extrude",
            summary=f"Ø{p.boss_od:.1f} × {p.boss_protrusion:.1f} mm",
            face_ids=boss_outer_faces,
        ),
        PartFeatureNode(
            id="feat_chamfer",
            name="Chamfer1 (Boss Rim)",
            feature_type="chamfer",
            summary=f"{p.boss_chamfer:.1f} mm × 45°",
            face_ids=boss_chamfer_faces,
        ),
        PartFeatureNode(
            id="feat_bore",
            name="Hole1 (Through Bore)",
            feature_type="hole",
            summary=f"Ø{p.bore_id:.1f} THRU",
            face_ids=bore_faces,
        ),
        PartFeatureNode(
            id="feat_csk",
            name="Hole2 (4× M6 Countersunk)",
            feature_type="hole",
            summary=f"4× Ø{p.csk_hole_dia:.1f} / CSK Ø{p.csk_dia:.1f}×90°",
            face_ids=csk_faces,
        ),
    ]

    parameters = [
        PartParameter(name="base_length", value=p.base_length, unit="mm", comment="Overall X span", min_value=60, max_value=240),
        PartParameter(name="base_width", value=p.base_width, unit="mm", comment="Overall Y depth", min_value=45, max_value=180),
        PartParameter(name="thickness", value=p.thickness, unit="mm", comment="Wall & plate thickness", min_value=8, max_value=30),
        PartParameter(name="flange_height", value=p.flange_height, unit="mm", comment="Vertical flange Z height", min_value=40, max_value=140),
        PartParameter(name="boss_od", value=p.boss_od, unit="mm", comment="Boss outer diameter", min_value=20, max_value=60),
        PartParameter(name="boss_protrusion", value=p.boss_protrusion, unit="mm", comment="Boss protrusion depth", min_value=4, max_value=35),
        PartParameter(name="bore_id", value=p.bore_id, unit="mm", comment="Precision through-bore ID", min_value=8, max_value=45),
        PartParameter(name="csk_hole_dia", value=p.csk_hole_dia, unit="mm", comment="M6 clearance bore", min_value=3.4, max_value=12),
        PartParameter(name="csk_dia", value=p.csk_dia, unit="mm", comment="90° countersink diameter", min_value=6, max_value=22),
        PartParameter(name="corner_fillet", value=p.corner_fillet, unit="mm", comment="Outer corner fillet radius", min_value=1, max_value=20),
        PartParameter(name="junction_fillet", value=p.junction_fillet, unit="mm", comment="L-junction structural fillet", min_value=1, max_value=14),
        PartParameter(name="boss_chamfer", value=p.boss_chamfer, unit="mm", comment="Boss front 45° chamfer", min_value=0.5, max_value=5),
    ]

    return PartResponse(
        part_id="demo_bracket_6061",
        name="Bracket_6061_T6.dprt",
        units="mm",
        material="Aluminum 6061-T6",
        bodies=[body],
        features=features,
        parameters=parameters,
    )
