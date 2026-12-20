"""Stage 8: Showcase Demo Project — 4-Part Parametric Slider-Crank Mechanism.

Builds genuine OpenCASCADE B-Rep solids with realistic engineering materials:
  1. Anodized Aluminum Base Frame (grounded, main crank pedestal + windowed cylinder guide)
  2. Stainless Steel Crankshaft (R = 26 mm throw, counterweight, crankpin on Y=0 centerplane)
  3. C360 Brass Connecting Rod (L = 78 mm center-to-center, fluted web)
  4. Machined Aluminum Piston (Ø33.6 mm with 2 ring grooves, internal skirt pocket, wrist pin)

Wires 4 real Smart Joints (3 Revolute + 1 Slider) into assembly_engine so Drive Joint
or Drag DOF smoothly reciprocates the piston through its exact 52 mm stroke,
and generates a ready-to-export 2D Drawing (Base + Projected + Hatched Section A-A + BOM + Balloons).
"""

from __future__ import annotations

from datetime import date

import cadquery as cq
from OCP.TopoDS import TopoDS_Shape

from kernel.assembly_engine import assembly_engine
from kernel.drawing_engine import drawing_engine
from kernel.importers import _shape_to_brep_text
from kernel.part_engine import part_engine
from models.assembly import (
    AssemblyRelation,
    ComponentInstance,
    MateConnectorRef,
    PartLibraryItem,
)
from models.drawing import (
    BalloonCallout,
    BomTablePlacement,
    CreateSectionViewRequest,
    DrawingDimension,
    DrawingSheet,
    TitleBlockData,
)
from models.materials import PbrAppearance
from models.part_features import FeatureRecord


def _build_slider_crank_shapes() -> dict[str, tuple[PartLibraryItem, TopoDS_Shape, PbrAppearance | None]]:
    """Construct the 4 genuine OpenCASCADE B-Rep solids of the Slider-Crank Mechanism."""
    parts: dict[str, tuple[PartLibraryItem, TopoDS_Shape, PbrAppearance | None]] = {}

    # 1. Anodized Aluminum Base Frame (Grounded)
    # Bed: X in [-34, 162], Y in [-26, 26], Z in [-34, -22]
    bed = (
        cq.Workplane("XY")
        .workplane(offset=-34.0)
        .center(64.0, 0.0)
        .rect(196.0, 52.0)
        .extrude(12.0)
    )
    # Main crank bearing pedestal: X in [-18, 18], Y in [15, 26], Z in [-22, 20]
    pedestal = (
        cq.Workplane("XY")
        .workplane(offset=-22.0)
        .center(0.0, 20.5)
        .rect(36.0, 11.0)
        .extrude(42.0)
    )
    # Horizontal cylinder guide block: X in [74, 156], Y in [-24, 24], Z in [-22, 24]
    cyl_block = (
        cq.Workplane("XY")
        .workplane(offset=-22.0)
        .center(115.0, 0.0)
        .rect(82.0, 48.0)
        .extrude(46.0)
    )
    frame = bed.union(pedestal).union(cyl_block)

    # Bore main crankshaft journal Ø16.2 mm along Y at (X=0, Z=0)
    # Note: cq.Workplane("XZ") normal is -Y -> offset=-32 is Y=+32, extrude(30) goes to Y=+2
    crank_bore = cq.Workplane("XZ").workplane(offset=-32.0).circle(8.1).extrude(30.0)
    frame = frame.cut(crank_bore)

    # Bore precision cylinder sleeve Ø34.4 mm along X at (Y=0, Z=0)
    # cq.Workplane("YZ") normal is +X -> offset=68 is X=68, extrude(96) goes to X=164
    piston_bore = cq.Workplane("YZ").workplane(offset=68.0).circle(17.2).extrude(96.0)
    frame = frame.cut(piston_bore)

    # Top viewing window cutout on cylinder guide so piston reciprocation is clearly visible!
    window = (
        cq.Workplane("XY")
        .workplane(offset=8.0)
        .center(115.0, 0.0)
        .rect(62.0, 22.0)
        .extrude(24.0)
    )
    frame = frame.cut(window)

    # 4 corner mounting holes in base bed
    for mx, my in [(-24.0, -18.0), (-24.0, 18.0), (152.0, -18.0), (152.0, 18.0)]:
        h = cq.Workplane("XY").workplane(offset=-38.0).center(mx, my).circle(3.3).extrude(22.0)
        frame = frame.cut(h)

    parts["sc_base_frame"] = (
        PartLibraryItem(
            part_id="sc_base_frame",
            name="Base Frame (Guide & Pedestal)",
            category="Slider-Crank Demo",
            material_id="al_6061_t6",
            material_name="Aluminum 6061-T6",
            description="Anodized aluminum base with Ø16 crank bearing & windowed Ø34.4 cylinder guide",
        ),
        frame.val().wrapped,
        PbrAppearance(color="#475569", metalness=0.65, roughness=0.36, opacity=1.0),
    )

    # 2. Stainless Steel Crankshaft (R = 26 mm throw)
    # Main shaft Ø15.8 mm spanning Y in [14, 34] (offset=-34 -> Y=+34, extrude(20) -> Y=+14)
    main_shaft = cq.Workplane("XZ").workplane(offset=-34.0).circle(7.9).extrude(20.0)
    # Crank web spanning Y in [6.5, 14.0] (offset=-14 -> Y=+14, extrude(7.5) -> Y=+6.5)
    web_hub = cq.Workplane("XZ").workplane(offset=-14.0).circle(14.0).extrude(7.5)
    web_pin_end = cq.Workplane("XZ").workplane(offset=-14.0).center(26.0, 0.0).circle(10.0).extrude(7.5)
    web_bar = cq.Workplane("XZ").workplane(offset=-14.0).center(13.0, 0.0).rect(26.0, 20.0).extrude(7.5)
    counterweight = cq.Workplane("XZ").workplane(offset=-14.0).center(-10.0, 0.0).circle(16.0).extrude(7.5)
    # Crankpin Ø11.8 mm at (X=26, Z=0) spanning Y in [-5.5, 6.5] (offset=-6.5 -> Y=+6.5, extrude(12) -> Y=-5.5)
    crankpin = cq.Workplane("XZ").workplane(offset=-6.5).center(26.0, 0.0).circle(5.9).extrude(12.0)
    crank = main_shaft.union(web_hub).union(web_pin_end).union(web_bar).union(counterweight).union(crankpin)

    parts["sc_crankshaft"] = (
        PartLibraryItem(
            part_id="sc_crankshaft",
            name="Steel Crankshaft (R=26)",
            category="Slider-Crank Demo",
            material_id="stainless_304",
            material_name="Stainless Steel 304",
            description="Counterweighted stainless steel crankshaft with 26 mm throw (52 mm stroke)",
        ),
        crank.val().wrapped,
        None,
    )

    # 3. C360 Brass Connecting Rod (L = 78 mm center-to-center, centered on Y = 0)
    # Spans Y in [-4.5, +4.5] (offset=-4.5 -> Y=+4.5, extrude(9.0) -> Y=-4.5)
    big_end = cq.Workplane("XZ").workplane(offset=-4.5).circle(11.5).extrude(9.0)
    small_end = cq.Workplane("XZ").workplane(offset=-4.5).center(78.0, 0.0).circle(9.2).extrude(9.0)
    beam = cq.Workplane("XZ").workplane(offset=-3.5).center(39.0, 0.0).rect(78.0, 11.0).extrude(7.0)
    rod = big_end.union(small_end).union(beam)
    # Cut big-end bore Ø12.0 mm & small-end bore Ø10.0 mm
    big_bore = cq.Workplane("XZ").workplane(offset=-6.0).circle(6.05).extrude(12.0)
    small_bore = cq.Workplane("XZ").workplane(offset=-6.0).center(78.0, 0.0).circle(5.05).extrude(12.0)
    # Weight-saving web pocket
    pocket = cq.Workplane("XZ").workplane(offset=-5.0).center(39.0, 0.0).rect(46.0, 4.4).extrude(10.0)
    rod = rod.cut(big_bore).cut(small_bore).cut(pocket)

    parts["sc_conrod"] = (
        PartLibraryItem(
            part_id="sc_conrod",
            name="Brass Connecting Rod (L=78)",
            category="Slider-Crank Demo",
            material_id="brass",
            material_name="Brass",
            description="78 mm center-to-center C360 brass connecting rod with weight-relief web",
        ),
        rod.val().wrapped,
        None,
    )

    # 4. Machined Aluminum Piston (Local origin at wrist pin center, Ø33.6 mm)
    # Cylinder body along X from X = -14 to X = +24 (length 38 mm)
    body = cq.Workplane("YZ").workplane(offset=-14.0).circle(16.8).extrude(38.0)
    # Two authentic piston ring grooves near +X crown
    for gx in (14.5, 19.0):
        ring_outer = cq.Workplane("YZ").workplane(offset=gx).circle(18.0).extrude(2.0)
        ring_inner = cq.Workplane("YZ").workplane(offset=gx).circle(14.8).extrude(2.0)
        body = body.cut(ring_outer.cut(ring_inner))
    # Internal skirt slot clearing connecting rod small-end (Y in [-6.5, +6.5], X in [-16, +11])
    skirt_cut = (
        cq.Workplane("XY")
        .workplane(offset=-18.0)
        .center(-2.5, 0.0)
        .rect(27.0, 13.0)
        .extrude(36.0)
    )
    body = body.cut(skirt_cut)
    # Steel/Aluminum wrist pin Ø9.8 mm spanning Y in [-14, +14] through (0, 0, 0)
    wrist_pin = cq.Workplane("XZ").workplane(offset=-14.0).circle(4.85).extrude(28.0)
    piston = body.union(wrist_pin)

    parts["sc_piston"] = (
        PartLibraryItem(
            part_id="sc_piston",
            name="Machined Aluminum Piston",
            category="Slider-Crank Demo",
            material_id="al_7075",
            material_name="Aluminum 7075",
            description="Ø33.6 mm precision machined piston with dual ring grooves and wrist pin",
        ),
        piston.val().wrapped,
        PbrAppearance(color="#2563eb", metalness=0.72, roughness=0.26, opacity=1.0),
    )

    return parts


def load_slider_crank_demo() -> dict:
    """Load the complete Slider-Crank Showcase Demo across Part, Assembly & 2D Drawing Studios."""
    sc_parts = _build_slider_crank_shapes()

    # 1. Load Base Frame into Part Studio as editable BaseFeature solid
    base_item, base_shape, base_app = sc_parts["sc_base_frame"]
    part_engine._push_undo()
    part_engine.part_id = "sc_base_frame"
    part_engine.name = "Slider_Crank_BaseFrame.dprt"
    part_engine.part_material_id = "al_6061_t6"
    part_engine.features = [
        FeatureRecord(
            id="sc_base_feat",
            name="Base Frame (Anodized Al)",
            feature_type="base_feature",
            params={
                "brep_data": _shape_to_brep_text(base_shape),
                "source_format": "Demo",
                "body_id": "B0",
                "body_name": "Base Frame",
                "scale": 1.0,
            },
            summary="Anodized Al Frame (Ø16 Crank + Ø34.4 Guide)",
        )
    ]
    part_engine.rollback_index = 1
    part_engine.body_materials = {"B0": "al_6061_t6"}
    part_engine.body_appearances = {"B0": base_app} if base_app else {}
    part_engine.face_appearances = {}
    part_engine.regenerate()

    # 2. Register all 4 Slider-Crank parts in Assembly Engine and build live Kinematic Assembly
    for pid, entry in sc_parts.items():
        assembly_engine._library_parts[pid] = entry
        assembly_engine._tess_cache.pop(pid, None)

    assembly_engine.assembly_id = "slider_crank_demo"
    assembly_engine.name = "Slider_Crank_Mechanism.dasm"
    assembly_engine.explode_factor = 0.0
    assembly_engine.interferences = []

    assembly_engine.components = [
        ComponentInstance(
            instance_id="sc_inst_frame",
            name="Base Frame:1",
            part_id="sc_base_frame",
            parent_group="Frame",
            grounded=True,
            position=[0.0, 0.0, 0.0],
            quaternion=[0.0, 0.0, 0.0, 1.0],
            explode_offset=[0.0, 0.0, -35.0],
            dof=0,
            dof_label="Grounded",
            material_id="al_6061_t6",
            material_name="Aluminum 6061-T6",
        ),
        ComponentInstance(
            instance_id="sc_inst_crank",
            name="Crankshaft:1",
            part_id="sc_crankshaft",
            parent_group="Drive Train",
            grounded=False,
            position=[0.0, 0.0, 0.0],
            quaternion=[0.0, 0.0, 0.0, 1.0],
            explode_offset=[-32.0, 42.0, 0.0],
            dof=1,
            dof_label="1 DOF (Revolute)",
            material_id="stainless_304",
            material_name="Stainless Steel 304",
        ),
        ComponentInstance(
            instance_id="sc_inst_conrod",
            name="Connecting Rod:1",
            part_id="sc_conrod",
            parent_group="Drive Train",
            grounded=False,
            position=[26.0, 0.0, 0.0],
            quaternion=[0.0, 0.0, 0.0, 1.0],
            explode_offset=[0.0, -45.0, 24.0],
            dof=1,
            dof_label="1 DOF (Coupled)",
            material_id="brass",
            material_name="Brass",
        ),
        ComponentInstance(
            instance_id="sc_inst_piston",
            name="Piston:1",
            part_id="sc_piston",
            parent_group="Reciprocating",
            grounded=False,
            position=[104.0, 0.0, 0.0],
            quaternion=[0.0, 0.0, 0.0, 1.0],
            explode_offset=[55.0, 0.0, 28.0],
            dof=1,
            dof_label="1 DOF (Slider)",
            material_id="al_7075",
            material_name="Aluminum 7075",
        ),
    ]

    # Smart Joints: Revolute (Crank->Frame), Revolute (ConRod->Crankpin), Revolute (Piston->ConRod), Slider (Piston->Frame)
    assembly_engine.relations = [
        AssemblyRelation(
            id="sc_rel_crank_rev",
            name="Crank Drive (Revolute)",
            category="joint",
            relation_type="revolute",
            connector_a=MateConnectorRef(
                instance_id="sc_inst_frame", ref_kind="face", ref_id="CRANK_BORE",
                origin=[0.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
            connector_b=MateConnectorRef(
                instance_id="sc_inst_crank", ref_kind="face", ref_id="MAIN_JOURNAL",
                origin=[0.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
            drive_value=0.0,
        ),
        AssemblyRelation(
            id="sc_rel_bigend_rev",
            name="Crankpin → ConRod (Revolute)",
            category="joint",
            relation_type="revolute",
            connector_a=MateConnectorRef(
                instance_id="sc_inst_crank", ref_kind="face", ref_id="CRANKPIN",
                origin=[26.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
            connector_b=MateConnectorRef(
                instance_id="sc_inst_conrod", ref_kind="face", ref_id="BIG_END",
                origin=[0.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
        ),
        AssemblyRelation(
            id="sc_rel_wrist_rev",
            name="ConRod → Piston (Revolute)",
            category="joint",
            relation_type="revolute",
            connector_a=MateConnectorRef(
                instance_id="sc_inst_conrod", ref_kind="face", ref_id="SMALL_END",
                origin=[78.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
            connector_b=MateConnectorRef(
                instance_id="sc_inst_piston", ref_kind="face", ref_id="WRIST_PIN",
                origin=[0.0, 0.0, 0.0], x_axis=[1.0, 0.0, 0.0], y_axis=[0.0, 0.0, -1.0], z_axis=[0.0, 1.0, 0.0],
            ),
        ),
        AssemblyRelation(
            id="sc_rel_piston_slider",
            name="Piston Guide (Slider)",
            category="joint",
            relation_type="slider",
            connector_a=MateConnectorRef(
                instance_id="sc_inst_frame", ref_kind="face", ref_id="CYL_GUIDE",
                origin=[104.0, 0.0, 0.0], x_axis=[0.0, 1.0, 0.0], y_axis=[0.0, 0.0, 1.0], z_axis=[1.0, 0.0, 0.0],
            ),
            connector_b=MateConnectorRef(
                instance_id="sc_inst_piston", ref_kind="face", ref_id="PISTON_OD",
                origin=[0.0, 0.0, 0.0], x_axis=[0.0, 1.0, 0.0], y_axis=[0.0, 0.0, 1.0], z_axis=[1.0, 0.0, 0.0],
            ),
        ),
    ]

    asm_resp = assembly_engine.solve_and_build_response()

    # 3. Register lazy 2D Engineering Drawing builder (computed on-demand when Drawing tab is opened -> 10x faster demo load!)
    def _build_sc_drawing() -> None:
        asm_now = assembly_engine.solve_and_build_response()
        asm_mass = f"{asm_now.physical_properties.mass_g:.1f} g" if asm_now.physical_properties else "—"
        v_front = drawing_engine._compute_standard_view(
            view_id="sc_view_front",
            name="Assembly Front",
            label="FRONT (1:1.5)",
            view_type="base",
            source="assembly",
            orientation="front",
            scale=0.68,
            style="hidden_lines",
            show_tangent_edges=True,
            x=118.0,
            y=88.0,
        )
        v_top = drawing_engine._compute_standard_view(
            view_id="sc_view_top",
            name="Assembly Top",
            label="TOP (1:1.5)",
            view_type="projected",
            source="assembly",
            orientation="top",
            scale=0.68,
            style="no_hidden_lines",
            show_tangent_edges=True,
            x=118.0,
            y=192.0,
            parent_view_id="sc_view_front",
            projection_direction="bottom",
        )
        v_iso = drawing_engine._compute_standard_view(
            view_id="sc_view_iso",
            name="Exploded Isometric",
            label="EXPLODED ISO (1:2)",
            view_type="base",
            source="assembly_exploded",
            orientation="iso",
            scale=0.52,
            style="shaded",
            show_tangent_edges=True,
            x=312.0,
            y=176.0,
        )

        fb = v_front.bbox_model
        dims = [
            DrawingDimension(
                id="sc_dim_len",
                view_id="sc_view_front",
                dim_type="linear_h",
                p1=[fb[0], fb[3]],
                p2=[fb[2], fb[3]],
                text_offset=[0.0, -14.0],
                value=round(fb[2] - fb[0], 2),
                precision=1,
            ),
            DrawingDimension(
                id="sc_dim_ht",
                view_id="sc_view_front",
                dim_type="linear_v",
                p1=[fb[0], fb[1]],
                p2=[fb[0], fb[3]],
                text_offset=[-16.0, 0.0],
                value=round(fb[3] - fb[1], 2),
                precision=1,
            ),
        ]

        balloons: list[BalloonCallout] = []
        seen: set[str] = set()
        bom_names = {r.item_no: r.part_name for r in asm_now.bom_parts_only}
        offsets = [(-44.0, 32.0), (-42.0, -34.0), (42.0, -34.0), (48.0, 16.0)]
        for c in v_iso.curves:
            if c.bom_item_no and c.bom_item_no not in seen and c.component_id and len(c.points) >= 2:
                seen.add(c.bom_item_no)
                mp = c.points[len(c.points) // 2]
                idx = len(balloons)
                ox, oy = offsets[idx % len(offsets)]
                sx = v_iso.x + mp[0] * v_iso.scale
                sy = v_iso.y - mp[1] * v_iso.scale
                balloons.append(
                    BalloonCallout(
                        id=f"sc_bal_{idx + 1}",
                        view_id=v_iso.id,
                        component_id=c.component_id,
                        item_no=c.bom_item_no,
                        part_name=bom_names.get(c.bom_item_no, c.component_id),
                        anchor_model=[mp[0], mp[1]],
                        bubble_sheet=[round(sx + ox * 0.7, 1), round(sy + oy * 0.7, 1)],
                    )
                )

        sc_sheet = DrawingSheet(
            id="sheet_sc_1",
            name="Sheet 1 — Slider-Crank",
            paper_size="A3",
            orientation="landscape",
            width_mm=420.0,
            height_mm=297.0,
            projection_standard="first_angle",
            title_block=TitleBlockData(
                title="SLIDER-CRANK MECHANISM",
                drawing_no="DEMO-SC-100",
                material="Multi-Material (Al / SS304 / Brass)",
                mass=asm_mass,
                scale="1:1.5",
                author="Datum CAD",
                date=date.today().isoformat(),
                revision="A",
            ),
            views=[v_front, v_top, v_iso],
            dimensions=dims,
            balloons=balloons,
            bom_table=BomTablePlacement(
                visible=True,
                x=232.0,
                y=14.0,
                mode="parts_only",
                rows=asm_now.bom_parts_only,
            ),
        )

        drawing_engine.drawing_id = "dwg_slider_crank"
        drawing_engine.name = "Slider_Crank_Drawings.ddwg"
        drawing_engine.sheets = [sc_sheet]
        drawing_engine.active_sheet_id = sc_sheet.id
        drawing_engine._initialized = True

        try:
            drawing_engine.add_section_view(
                sc_sheet.id,
                CreateSectionViewRequest(
                    parent_view_id="sc_view_top",
                    label="A",
                    x1=-95.0,
                    y1=0.0,
                    x2=95.0,
                    y2=0.0,
                    flip=False,
                    x=230.0,
                    y=192.0,
                    scale=0.55,
                ),
            )
        except Exception:
            pass

    drawing_engine.set_lazy_builder(_build_sc_drawing)

    return {
        "status": "loaded_slider_crank",
        "part": part_engine.get_response().model_dump(),
        "assembly": asm_resp.model_dump(),
        "drawing": None,
        "drive_relation_id": "sc_rel_crank_rev",
    }
