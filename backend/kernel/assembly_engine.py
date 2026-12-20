"""OpenCASCADE Multi-Part Assembly Engine: Component Management, STEP Import,
3D Kinematic Solving, Interference Detection, Exploded View, Steiner iProperties & BOM.
"""

from __future__ import annotations

import csv
import io
import math
import os
import tempfile
import uuid
from typing import Optional

import cadquery as cq
import numpy as np
from OCP.Bnd import Bnd_Box
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.BRepGProp import BRepGProp
from OCP.gp import gp_Quaternion, gp_Trsf, gp_Vec
from OCP.GProp import GProp_GProps
from OCP.TopoDS import TopoDS_Shape

from kernel.assembly_solver import quat_to_rotmat, rotmat_to_quat, solve_assembly
from kernel.materials import material_library
from kernel.part_engine import part_engine
from kernel.physical_props import compute_physical_properties
from kernel.tessellator import tessellate_shape
from models.assembly import (
    AssemblyRelation,
    AssemblyResponse,
    BomRow,
    ComponentInstance,
    ComponentPatternRequest,
    CreateRelationRequest,
    InterferencePair,
    MateConnectorRef,
    PartLibraryItem,
    PlaceComponentRequest,
    UpdateComponentRequest,
    UpdateRelationRequest,
)
from models.geometry import TessellatedBody
from models.materials import PbrAppearance


def _transform_occ_shape(shape: TopoDS_Shape, position: list[float], quaternion: list[float]) -> TopoDS_Shape:
    qx, qy, qz, qw = quaternion
    trsf = gp_Trsf()
    trsf.SetTransformation(gp_Quaternion(qx, qy, qz, qw), gp_Vec(position[0], position[1], position[2]))
    return BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def _build_standard_library_shapes() -> dict[str, tuple[PartLibraryItem, TopoDS_Shape, Optional[PbrAppearance]]]:
    """Generate real OpenCASCADE B-Rep standard mechanical components for assemblies."""
    lib: dict[str, tuple[PartLibraryItem, TopoDS_Shape, Optional[PbrAppearance]]] = {}

    # 1. Precision Pivot Shaft Ø17.8 mm (ISO H7/g6 slip fit inside Ø18 bore)
    # Note: cq.Workplane("XZ") normal is -Y, so workplane(offset=d) is at Y = -d, extrude(+L) goes toward -Y.
    # Main journal spans Y in [-12, +46] (offset=-46 -> Y=+46, extrude 58 -> Y=-12)
    # Front thrust collar spans Y in [+2, +9.9] (just clear of boss front at Y=+10)
    shaft_wp = (
        cq.Workplane("XZ")
        .workplane(offset=-46.0)
        .circle(8.85)
        .extrude(58.0)
        .union(
            cq.Workplane("XZ")
            .workplane(offset=-9.4)
            .circle(13.0)
            .extrude(7.2)
        )
    )
    try:
        shaft_wp = shaft_wp.edges().chamfer(0.6)
    except Exception:
        pass
    lib["steel_shaft_18"] = (
        PartLibraryItem(
            part_id="steel_shaft_18",
            name="Pivot Shaft Ø18",
            category="Motion",
            material_id="stainless_304",
            material_name="Stainless Steel 304",
            description="Precision Ø18 mm stepped pivot shaft with thrust shoulder",
        ),
        shaft_wp.val().wrapped,
        None,
    )

    # 2. Machined Crank Arm (Aluminum 7075, Anodized Blue)
    # Hub spans Y in [-10, 0] (offset=0, extrude 10 -> Y=-10) with Ø18.0 bore clearing Ø17.7 shaft
    # Drive pin protrudes forward from Y=-10 to Y=-24
    hub = cq.Workplane("XZ").circle(16.0).extrude(10.0)
    tip = cq.Workplane("XZ").center(0.0, 52.0).circle(10.5).extrude(10.0)
    web = cq.Workplane("XZ").center(0.0, 26.0).rect(21.0, 52.0).extrude(10.0)
    pin = cq.Workplane("XZ").workplane(offset=10.0).center(0.0, 52.0).circle(5.0).extrude(14.0)
    bore = cq.Workplane("XZ").workplane(offset=-2.0).circle(8.98).extrude(15.0)
    crank_wp = hub.union(tip).union(web).union(pin).cut(bore)
    lib["crank_arm"] = (
        PartLibraryItem(
            part_id="crank_arm",
            name="Crank Lever Arm",
            category="Motion",
            material_id="al_7075",
            material_name="Aluminum 7075",
            description="52 mm offset crank arm with Ø18 hub and Ø10 drive pin",
        ),
        crank_wp.val().wrapped,
        PbrAppearance(color="#2563eb", metalness=0.72, roughness=0.28, opacity=1.0),
    )

    # 3. Flanged Brass Bushing (C360 Brass) — spans Y in [0, +10] with Ø18.0 bore clearing shaft
    bush_wp = (
        cq.Workplane("XZ")
        .workplane(offset=-4.0)
        .circle(15.5)
        .extrude(4.0)
        .union(cq.Workplane("XZ").workplane(offset=-10.0).circle(12.0).extrude(6.0))
        .cut(cq.Workplane("XZ").workplane(offset=-12.0).circle(8.98).extrude(16.0))
    )
    lib["brass_bushing"] = (
        PartLibraryItem(
            part_id="brass_bushing",
            name="Flanged Bushing Ø18",
            category="Bearings",
            material_id="brass",
            material_name="Brass",
            description="Self-lubricating C360 brass flanged sleeve bushing",
        ),
        bush_wp.val().wrapped,
        None,
    )

    # 4. ISO 4762 M6 x 20 Socket Head Cap Screw (Carbon Steel, head underside at Z=+0.05)
    head = cq.Workplane("XY").workplane(offset=0.05).circle(4.9).extrude(6.0)
    hex_socket = cq.Workplane("XY").workplane(offset=2.6).polygon(6, 5.6).extrude(4.0)
    shank = cq.Workplane("XY").workplane(offset=0.05).circle(2.9).extrude(-18.0)
    bolt_wp = head.union(shank).cut(hex_socket)
    lib["m6_shcs_bolt"] = (
        PartLibraryItem(
            part_id="m6_shcs_bolt",
            name="ISO 4762 M6×20 Bolt",
            category="Fasteners",
            material_id="carbon_steel",
            material_name="Carbon Steel",
            description="M6 socket head cap screw (shared instance geometry)",
        ),
        bolt_wp.val().wrapped,
        PbrAppearance(color="#3d4654", metalness=0.72, roughness=0.38, opacity=1.0),
    )

    return lib


class AssemblyEngine:
    """Manages the active multi-part Assembly document, STEP imports, solving, interference & BOM."""

    def __init__(self) -> None:
        self.assembly_id = "demo_pivot_assembly"
        self.name = "Bracket_Pivot_Assembly.dasm"
        self.explode_factor: float = 0.0
        self.components: list[ComponentInstance] = []
        self.relations: list[AssemblyRelation] = []
        self.interferences: list[InterferencePair] = []
        self.solver_status: str = "ok"
        self.solver_message: str = ""

        # Reusable OpenCASCADE part shapes & cached tessellations
        self._library_parts = _build_standard_library_shapes()
        self._tess_cache: dict[str, TessellatedBody] = {}

        self.reset_demo_assembly()

    def _get_part_shape_and_meta(self, part_id: str) -> tuple[TopoDS_Shape, PartLibraryItem, Optional[PbrAppearance]]:
        if part_id == "machined_bracket":
            p_resp = part_engine.get_response()
            shape = part_engine.get_active_occ_shape("B0")
            item = PartLibraryItem(
                part_id="machined_bracket",
                name=p_resp.name.replace(".dprt", ""),
                category="Project Parts",
                material_id=p_resp.material_id,
                material_name=p_resp.material,
                description="Active parametric bracket from Part Studio",
            )
            app = p_resp.bodies[0].appearance if p_resp.bodies else None
            return shape, item, app
        if part_id in self._library_parts:
            item, shape, app = self._library_parts[part_id]
            return shape, item, app
        raise ValueError(f"Unknown part_id '{part_id}' in assembly library")

    def _get_part_tessellation(self, part_id: str) -> TessellatedBody:
        if part_id == "machined_bracket":
            resp = part_engine.get_response()
            if resp.bodies:
                return resp.bodies[0]
        if part_id in self._tess_cache:
            return self._tess_cache[part_id]
        shape, item, custom_app = self._get_part_shape_and_meta(part_id)
        mat = material_library.get(item.material_id)
        tb = tessellate_shape(
            shape,
            body_id=part_id,
            name=item.name,
            material=mat.name,
            density_g_cm3=mat.density_g_cm3,
            linear_deflection=0.12,
            angular_deflection=0.25,
        )
        tb.material_id = mat.id
        tb.appearance = custom_app.model_copy(deep=True) if custom_app else mat.appearance.model_copy(deep=True)
        self._tess_cache[part_id] = tb
        return tb

    def list_part_library(self) -> list[PartLibraryItem]:
        _, active_item, _ = self._get_part_shape_and_meta("machined_bracket")
        return [active_item] + [item for item, _, _ in self._library_parts.values()]

    def reset_demo_assembly(self) -> AssemblyResponse:
        self.explode_factor = 0.0
        self.interferences = []

        # Default bracket boss axis is at (0, Y, 41) along Y!
        # Flange rear is Y = +36, Boss front is Y = +10. Base top is Z = +14.
        self.components = [
            ComponentInstance(
                instance_id="inst_bracket",
                name="Machined Bracket:1",
                part_id="machined_bracket",
                parent_group="Main Assembly",
                grounded=True,
                position=[0.0, 0.0, 0.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 0.0, 0.0],
                material_id="al_6061_t6",
                material_name="Aluminum 6061-T6",
            ),
            ComponentInstance(
                instance_id="inst_shaft",
                name="Pivot Shaft Ø18:1",
                part_id="steel_shaft_18",
                parent_group="Drive Mechanism",
                grounded=False,
                position=[0.0, 0.0, 41.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, -55.0, 0.0],
                material_id="stainless_304",
                material_name="Stainless Steel 304",
            ),
            ComponentInstance(
                instance_id="inst_crank",
                name="Crank Lever Arm:1",
                part_id="crank_arm",
                parent_group="Drive Mechanism",
                grounded=False,
                position=[0.0, 0.0, 41.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, -105.0, 0.0],
                material_id="al_7075",
                material_name="Aluminum 7075",
            ),
            ComponentInstance(
                instance_id="inst_bushing",
                name="Flanged Bushing Ø18:1",
                part_id="brass_bushing",
                parent_group="Drive Mechanism",
                grounded=False,
                position=[0.0, 36.08, 41.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 52.0, 0.0],
                material_id="brass",
                material_name="Brass",
            ),
            # 4 identical M6 Bolts sharing 1 OpenCASCADE geometry cleanly!
            ComponentInstance(
                instance_id="inst_bolt_1",
                name="M6×20 Bolt:1",
                part_id="m6_shcs_bolt",
                parent_group="Fasteners",
                grounded=False,
                position=[-39.0, -21.0, 14.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 0.0, 42.0],
                material_id="carbon_steel",
                material_name="Carbon Steel",
            ),
            ComponentInstance(
                instance_id="inst_bolt_2",
                name="M6×20 Bolt:2",
                part_id="m6_shcs_bolt",
                parent_group="Fasteners",
                grounded=False,
                position=[39.0, -21.0, 14.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 0.0, 42.0],
                material_id="carbon_steel",
                material_name="Carbon Steel",
            ),
            ComponentInstance(
                instance_id="inst_bolt_3",
                name="M6×20 Bolt:3",
                part_id="m6_shcs_bolt",
                parent_group="Fasteners",
                grounded=False,
                position=[-39.0, 6.0, 14.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 0.0, 42.0],
                material_id="carbon_steel",
                material_name="Carbon Steel",
            ),
            ComponentInstance(
                instance_id="inst_bolt_4",
                name="M6×20 Bolt:4",
                part_id="m6_shcs_bolt",
                parent_group="Fasteners",
                grounded=False,
                position=[39.0, 6.0, 14.0],
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[0.0, 0.0, 42.0],
                material_id="carbon_steel",
                material_name="Carbon Steel",
            ),
        ]

        # Real Smart Joints + Classic Inventor Insert Constraints!
        self.relations = [
            AssemblyRelation(
                id="rel_rev_shaft",
                name="Revolute1 (Shaft in Boss)",
                category="joint",
                relation_type="revolute",
                connector_a=MateConnectorRef(
                    instance_id="inst_bracket",
                    ref_kind="face",
                    ref_id="BOSS_BORE",
                    origin=[0.0, 10.0, 41.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, -1.0, 0.0],
                ),
                connector_b=MateConnectorRef(
                    instance_id="inst_shaft",
                    ref_kind="face",
                    ref_id="SHAFT_SHOULDER",
                    origin=[0.0, 10.0, 0.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, -1.0, 0.0],
                ),
                offset=0.0,
            ),
            AssemblyRelation(
                id="rel_rigid_crank",
                name="Rigid1 (Crank on Shaft)",
                category="joint",
                relation_type="rigid",
                connector_a=MateConnectorRef(
                    instance_id="inst_shaft",
                    ref_kind="face",
                    ref_id="SHAFT_FRONT",
                    origin=[0.0, 0.0, 0.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, -1.0, 0.0],
                ),
                connector_b=MateConnectorRef(
                    instance_id="inst_crank",
                    ref_kind="face",
                    ref_id="CRANK_HUB",
                    origin=[0.0, 0.0, 0.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, -1.0, 0.0],
                ),
                offset=0.0,
            ),
            AssemblyRelation(
                id="rel_insert_bush",
                name="Insert1 (Rear Brass Bushing)",
                category="constraint",
                relation_type="insert",
                connector_a=MateConnectorRef(
                    instance_id="inst_bracket",
                    ref_kind="edge",
                    ref_id="FLANGE_REAR_BORE",
                    origin=[0.0, 36.08, 41.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, 1.0, 0.0],
                ),
                connector_b=MateConnectorRef(
                    instance_id="inst_bushing",
                    ref_kind="edge",
                    ref_id="BUSH_FLANGE",
                    origin=[0.0, 0.0, 0.0],
                    x_axis=[1.0, 0.0, 0.0],
                    y_axis=[0.0, 0.0, 1.0],
                    z_axis=[0.0, -1.0, 0.0],
                ),
                offset=0.0,
            ),
        ]

        # 4× Classic Inventor Insert Constraints for the 4 M6 mounting bolts
        bolt_holes = [
            ("inst_bolt_1", -39.0, -21.0, 1),
            ("inst_bolt_2", 39.0, -21.0, 2),
            ("inst_bolt_3", -39.0, 6.0, 3),
            ("inst_bolt_4", 39.0, 6.0, 4),
        ]
        for bid, hx, hy, num in bolt_holes:
            self.relations.append(
                AssemblyRelation(
                    id=f"rel_insert_bolt_{num}",
                    name=f"Insert{num + 1} (M6 Bolt {num})",
                    category="constraint",
                    relation_type="insert",
                    connector_a=MateConnectorRef(
                        instance_id="inst_bracket",
                        ref_kind="edge",
                        ref_id=f"CSK_HOLE_{num}",
                        origin=[hx, hy, 14.0],
                        x_axis=[1.0, 0.0, 0.0],
                        y_axis=[0.0, 1.0, 0.0],
                        z_axis=[0.0, 0.0, 1.0],
                    ),
                    connector_b=MateConnectorRef(
                        instance_id=bid,
                        ref_kind="edge",
                        ref_id="BOLT_UNDERHEAD",
                        origin=[0.0, 0.0, 0.0],
                        x_axis=[1.0, 0.0, 0.0],
                        y_axis=[0.0, 1.0, 0.0],
                        z_axis=[0.0, 0.0, -1.0],
                    ),
                    offset=0.0,
                )
            )

        return self.solve_and_build_response()

    # ------------------------------------------------------------------
    # Component Management & STEP Import
    # ------------------------------------------------------------------

    def place_component(self, req: PlaceComponentRequest) -> AssemblyResponse:
        _, item, _ = self._get_part_shape_and_meta(req.part_id)
        count = sum(1 for c in self.components if c.part_id == req.part_id) + 1
        iid = f"inst_{uuid.uuid4().hex[:6]}"
        is_first = len(self.components) == 0
        grounded = req.grounded if req.grounded is not None else is_first
        pos = req.position if req.position is not None else [60.0 + count * 12.0, -45.0, 20.0]

        self.components.append(
            ComponentInstance(
                instance_id=iid,
                name=req.name or f"{item.name}:{count}",
                part_id=req.part_id,
                parent_group=req.parent_group,
                grounded=grounded,
                position=pos,
                quaternion=[0.0, 0.0, 0.0, 1.0],
                explode_offset=[pos[0] * 0.5, pos[1] * 0.5, 30.0],
                material_id=item.material_id,
                material_name=item.material_name,
            )
        )
        return self.solve_and_build_response()

    def import_step_component(self, filename: str, step_content: str, material_id: str = "al_6061_t6") -> AssemblyResponse:
        """Import an external STEP file directly into OpenCASCADE and place it in the Assembly."""
        clean_name = os.path.splitext(os.path.basename(filename))[0] or "Imported_STEP"
        part_id = f"step_{uuid.uuid4().hex[:6]}"
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", suffix=".step", delete=False, encoding="utf-8") as tmp:
                tmp.write(step_content)
                tmp_path = tmp.name
            imported_wp = cq.importers.importStep(tmp_path)
            occ_shape = imported_wp.val().wrapped
            if occ_shape.IsNull():
                raise ValueError("STEP file contained no valid B-Rep solid")
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.remove(tmp_path)

        mat = material_library.get(material_id)
        item = PartLibraryItem(
            part_id=part_id,
            name=clean_name,
            category="Imported STEP",
            material_id=mat.id,
            material_name=mat.name,
            description=f"Imported from {filename}",
        )
        self._library_parts[part_id] = (item, occ_shape, None)
        self._tess_cache.pop(part_id, None)
        return self.place_component(PlaceComponentRequest(part_id=part_id, name=f"{clean_name}:1", parent_group="Imported"))

    def update_component(self, instance_id: str, req: UpdateComponentRequest) -> AssemblyResponse:
        comp = next((c for c in self.components if c.instance_id == instance_id), None)
        if not comp:
            raise ValueError(f"Component '{instance_id}' not found")
        if req.name is not None:
            comp.name = req.name
        if req.grounded is not None:
            comp.grounded = req.grounded
        if req.visible is not None:
            comp.visible = req.visible
        if req.transparent is not None:
            comp.transparent = req.transparent
        if req.suppressed is not None:
            comp.suppressed = req.suppressed
        if req.position is not None:
            comp.position = list(req.position[:3])
        if req.quaternion is not None:
            comp.quaternion = list(req.quaternion[:4])
        if req.explode_offset is not None:
            comp.explode_offset = list(req.explode_offset[:3])
        return self.solve_and_build_response()

    def duplicate_component(self, instance_id: str) -> AssemblyResponse:
        src = next((c for c in self.components if c.instance_id == instance_id), None)
        if not src:
            raise ValueError(f"Component '{instance_id}' not found")
        return self.place_component(
            PlaceComponentRequest(
                part_id=src.part_id,
                parent_group=src.parent_group,
                position=[src.position[0] + 28.0, src.position[1] - 20.0, src.position[2]],
                grounded=False,
            )
        )

    def delete_component(self, instance_id: str) -> AssemblyResponse:
        self.components = [c for c in self.components if c.instance_id != instance_id]
        self.relations = [
            r
            for r in self.relations
            if r.connector_a.instance_id != instance_id and r.connector_b.instance_id != instance_id
        ]
        self.interferences = []
        return self.solve_and_build_response()

    def pattern_component(self, req: ComponentPatternRequest) -> AssemblyResponse:
        src = next((c for c in self.components if c.instance_id == req.source_instance_id), None)
        if not src:
            raise ValueError(f"Source component '{req.source_instance_id}' not found")
        ax = np.array(req.axis, dtype=np.float64)
        ax_n = np.linalg.norm(ax)
        ax = ax / ax_n if ax_n > 1e-8 else np.array([1.0, 0.0, 0.0])

        base_p = np.array(src.position, dtype=np.float64)
        base_R = quat_to_rotmat(src.quaternion)
        center = np.array(req.center, dtype=np.float64)

        for i in range(1, req.count):
            iid = f"inst_{uuid.uuid4().hex[:6]}"
            if req.mode == "linear":
                new_p = base_p + ax * (req.spacing * i)
                new_q = list(src.quaternion)
            else:
                step = (req.angle_deg / req.count) if abs(req.angle_deg - 360.0) < 1e-3 else (req.angle_deg / max(1, req.count - 1))
                theta = math.radians(step * i)
                kx, ky, kz = float(ax[0]), float(ax[1]), float(ax[2])
                K = np.array([[0.0, -kz, ky], [kz, 0.0, -kx], [-ky, kx, 0.0]], dtype=np.float64)
                R_rot = np.eye(3) + math.sin(theta) * K + (1.0 - math.cos(theta)) * (K @ K)
                new_p = center + R_rot @ (base_p - center)
                new_q = rotmat_to_quat(R_rot @ base_R)

            self.components.append(
                ComponentInstance(
                    instance_id=iid,
                    name=f"{src.name.split(':')[0]}:Pat{i + 1}",
                    part_id=src.part_id,
                    parent_group=src.parent_group,
                    grounded=False,
                    position=[round(float(new_p[0]), 4), round(float(new_p[1]), 4), round(float(new_p[2]), 4)],
                    quaternion=new_q,
                    explode_offset=[src.explode_offset[0], src.explode_offset[1], src.explode_offset[2] + 10.0 * i],
                    material_id=src.material_id,
                    material_name=src.material_name,
                )
            )
        return self.solve_and_build_response()

    # ------------------------------------------------------------------
    # Relations (Smart Joints + Classic Constraints), Drag & Drive
    # ------------------------------------------------------------------

    def add_relation(self, req: CreateRelationRequest) -> AssemblyResponse:
        count = sum(1 for r in self.relations if r.relation_type == req.relation_type) + 1
        title = req.relation_type.replace("_", " ").title()
        rel = AssemblyRelation(
            id=f"rel_{uuid.uuid4().hex[:6]}",
            name=req.name or f"{title}{count}",
            category=req.category,
            relation_type=req.relation_type,
            connector_a=req.connector_a,
            connector_b=req.connector_b,
            flip=req.flip,
            offset=req.offset,
            angle_deg=req.angle_deg,
            limit_min=req.limit_min,
            limit_max=req.limit_max,
            ratio=req.ratio,
            coupled_relation_ids=req.coupled_relation_ids,
        )
        # Test solve before accepting to avoid exploding positions if severely conflicting
        saved_comps = [c.model_copy(deep=True) for c in self.components]
        self.relations.append(rel)
        solved_comps, solved_rels, status, msg = solve_assembly(self.components, self.relations)
        if status == "conflicting":
            # Keep previous component poses intact & mark the newly added relation as conflicting!
            self.components = saved_comps
            self.relations = solved_rels
            self.solver_status = status
            self.solver_message = msg
            return self._build_response()
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return self._build_response()

    def update_relation(self, relation_id: str, req: UpdateRelationRequest) -> AssemblyResponse:
        rel = next((r for r in self.relations if r.id == relation_id), None)
        if not rel:
            raise ValueError(f"Relation '{relation_id}' not found")
        if req.name is not None:
            rel.name = req.name
        if req.flip is not None:
            rel.flip = req.flip
        if req.offset is not None:
            rel.offset = req.offset
        if req.angle_deg is not None:
            rel.angle_deg = req.angle_deg
        if req.limit_min is not None:
            rel.limit_min = req.limit_min
        if req.limit_max is not None:
            rel.limit_max = req.limit_max
        if req.drive_value is not None:
            rel.drive_value = req.drive_value
        if req.ratio is not None:
            rel.ratio = req.ratio
        if req.suppressed is not None:
            rel.suppressed = req.suppressed
        return self.solve_and_build_response()

    def delete_relation(self, relation_id: str) -> AssemblyResponse:
        self.relations = [r for r in self.relations if r.id != relation_id]
        return self.solve_and_build_response()

    def drag_component(
        self,
        instance_id: str,
        target_pos: list[float],
        target_quat: Optional[list[float]] = None,
    ) -> AssemblyResponse:
        solved_comps, solved_rels, status, msg = solve_assembly(
            self.components,
            self.relations,
            drag_target=(instance_id, target_pos, target_quat),
        )
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return self._build_response(include_physics=False)

    def drive_relation_trajectory(
        self, relation_id: str, start: float, end: float, steps: int = 72
    ) -> dict:
        """Warm-started batch kinematic solve for locked 60 FPS client playback."""
        rel = next((r for r in self.relations if r.id == relation_id), None)
        if not rel:
            raise ValueError(f"Relation '{relation_id}' not found")
        n = max(6, min(180, int(steps)))
        prev_drive = rel.drive_value
        frames: list[dict] = []
        cur_comps = [c.model_copy(deep=True) for c in self.components]
        cur_rels = [r.model_copy(deep=True) for r in self.relations]
        target_rel = next(r for r in cur_rels if r.id == relation_id)

        for i in range(n + 1):
            val = start + (end - start) * (i / n)
            target_rel.drive_value = val
            cur_comps, cur_rels, _st, _msg = solve_assembly(
                cur_comps, cur_rels, compute_dof=False
            )
            target_rel = next(r for r in cur_rels if r.id == relation_id)
            frames.append(
                {
                    "value": round(val, 3),
                    "poses": [
                        {
                            "instance_id": c.instance_id,
                            "position": c.position,
                            "quaternion": c.quaternion,
                        }
                        for c in cur_comps
                    ],
                }
            )

        rel.drive_value = prev_drive
        return {"relation_id": relation_id, "frames": frames}

    def drive_relation_poses(self, relation_id: str, value: float) -> dict:
        """Ultra-fast pose-only solve for smooth 60 FPS Drive animation (zero geometry re-serialization)."""
        rel = next((r for r in self.relations if r.id == relation_id), None)
        if not rel:
            raise ValueError(f"Relation '{relation_id}' not found")
        prev_drive = rel.drive_value
        rel.drive_value = value
        solved_comps, solved_rels, status, msg = solve_assembly(
            self.components, self.relations, compute_dof=False
        )
        for sr in solved_rels:
            if sr.id == relation_id:
                sr.drive_value = prev_drive
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return {
            "poses": [
                {"instance_id": c.instance_id, "position": c.position, "quaternion": c.quaternion}
                for c in self.components
            ],
            "solver_status": status,
            "solver_message": msg,
        }

    def drag_component_poses(
        self,
        instance_id: str,
        target_pos: list[float],
        target_quat: Optional[list[float]] = None,
    ) -> dict:
        """Ultra-fast pose-only solve for smooth real-time Drag DOF interaction."""
        solved_comps, solved_rels, status, msg = solve_assembly(
            self.components,
            self.relations,
            drag_target=(instance_id, target_pos, target_quat),
            compute_dof=False,
        )
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return {
            "poses": [
                {"instance_id": c.instance_id, "position": c.position, "quaternion": c.quaternion}
                for c in self.components
            ],
            "solver_status": status,
            "solver_message": msg,
        }

    def drive_relation(self, relation_id: str, value: float) -> AssemblyResponse:
        rel = next((r for r in self.relations if r.id == relation_id), None)
        if not rel:
            raise ValueError(f"Relation '{relation_id}' not found")
        prev_drive = rel.drive_value
        rel.drive_value = value
        solved_comps, solved_rels, status, msg = solve_assembly(self.components, self.relations)
        # Clear temporary drive lock after updating poses so DOF badge remains truthful
        for sr in solved_rels:
            if sr.id == relation_id:
                sr.drive_value = prev_drive
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return self._build_response(include_physics=False)

    def set_explode(self, factor: float) -> AssemblyResponse:
        self.explode_factor = max(0.0, min(1.5, float(factor)))
        return self._build_response(include_physics=False)

    # ------------------------------------------------------------------
    # OpenCASCADE Interference Check, Physical Properties & BOM
    # ------------------------------------------------------------------

    def check_interferences(self) -> AssemblyResponse:
        """Run exact OpenCASCADE BRepAlgoAPI_Common interference check on overlapping pairs."""
        active = [c for c in self.components if not c.suppressed and c.visible]
        transformed: list[tuple[ComponentInstance, TopoDS_Shape, Bnd_Box]] = []

        for c in active:
            base_shape, _, _ = self._get_part_shape_and_meta(c.part_id)
            world_shape = _transform_occ_shape(base_shape, c.position, c.quaternion)
            bb = Bnd_Box()
            BRepBndLib.AddOptimal_s(world_shape, bb, True, False)
            transformed.append((c, world_shape, bb))

        found: list[InterferencePair] = []
        for i in range(len(transformed)):
            ci, si, bi = transformed[i]
            for j in range(i + 1, len(transformed)):
                cj, sj, bj = transformed[j]
                if bi.IsOut(bj):
                    continue
                try:
                    common = BRepAlgoAPI_Common(si, sj)
                    common.Build()
                    if not common.IsDone():
                        continue
                    inter_shape = common.Shape()
                    if inter_shape.IsNull():
                        continue
                    vp = GProp_GProps()
                    BRepGProp.VolumeProperties_s(inter_shape, vp)
                    vol = float(vp.Mass())
                    if vol > 0.15:
                        mesh = tessellate_shape(
                            inter_shape,
                            body_id=f"INT_{ci.instance_id}_{cj.instance_id}",
                            name=f"Collision: {ci.name} ∩ {cj.name}",
                            material="Interference",
                            density_g_cm3=1.0,
                            linear_deflection=0.25,
                            angular_deflection=0.35,
                        )
                        found.append(
                            InterferencePair(
                                instance_a=ci.instance_id,
                                instance_b=cj.instance_id,
                                name_a=ci.name,
                                name_b=cj.name,
                                volume_mm3=round(vol, 3),
                                mesh=mesh,
                            )
                        )
                except Exception:
                    continue

        self.interferences = found
        return self._build_response()

    def _compute_boms_and_physics(self):
        active = [c for c in self.components if not c.suppressed]
        phys_inputs = []
        unit_mass_by_part: dict[str, float] = {}

        for c in active:
            shape, item, _ = self._get_part_shape_and_meta(c.part_id)
            mat = material_library.get(c.material_id or item.material_id)
            world_shape = _transform_occ_shape(shape, c.position, c.quaternion)
            phys_inputs.append((c.instance_id, c.name, world_shape, mat))

            if c.part_id not in unit_mass_by_part:
                tb = self._get_part_tessellation(c.part_id)
                unit_mass_by_part[c.part_id] = tb.mass_properties.mass_g

        phys_report = compute_physical_properties(phys_inputs)

        # Parts-Only BOM (rolled up by part_id)
        by_part: dict[str, tuple[str, str, int]] = {}
        for c in active:
            _, item, _ = self._get_part_shape_and_meta(c.part_id)
            if c.part_id in by_part:
                pname, mname, qty = by_part[c.part_id]
                by_part[c.part_id] = (pname, mname, qty + 1)
            else:
                by_part[c.part_id] = (item.name, c.material_name, 1)

        bom_parts_only: list[BomRow] = []
        for idx, (pid, (pname, mname, qty)) in enumerate(by_part.items(), start=1):
            um = round(unit_mass_by_part.get(pid, 0.0), 3)
            bom_parts_only.append(
                BomRow(
                    item_no=str(idx),
                    part_id=pid,
                    part_name=pname,
                    group="All",
                    qty=qty,
                    material=mname,
                    unit_mass_g=um,
                    total_mass_g=round(um * qty, 3),
                    level=0,
                )
            )

        # Structured BOM (grouped by sub-assembly / parent_group)
        groups: dict[str, dict[str, tuple[str, str, int]]] = {}
        for c in active:
            _, item, _ = self._get_part_shape_and_meta(c.part_id)
            g = c.parent_group or "Main Assembly"
            groups.setdefault(g, {})
            if c.part_id in groups[g]:
                pn, mn, q = groups[g][c.part_id]
                groups[g][c.part_id] = (pn, mn, q + 1)
            else:
                groups[g][c.part_id] = (item.name, c.material_name, 1)

        bom_structured: list[BomRow] = []
        for g_idx, (gname, items) in enumerate(groups.items(), start=1):
            g_mass = sum(unit_mass_by_part.get(pid, 0.0) * qty for pid, (_, _, qty) in items.items())
            bom_structured.append(
                BomRow(
                    item_no=str(g_idx),
                    part_id=f"GRP_{g_idx}",
                    part_name=gname,
                    group=gname,
                    qty=1,
                    material="Sub-Assembly",
                    unit_mass_g=round(g_mass, 3),
                    total_mass_g=round(g_mass, 3),
                    level=0,
                )
            )
            for c_idx, (pid, (pn, mn, qty)) in enumerate(items.items(), start=1):
                um = round(unit_mass_by_part.get(pid, 0.0), 3)
                bom_structured.append(
                    BomRow(
                        item_no=f"{g_idx}.{c_idx}",
                        part_id=pid,
                        part_name=pn,
                        group=gname,
                        qty=qty,
                        material=mn,
                        unit_mass_g=um,
                        total_mass_g=round(um * qty, 3),
                        level=1,
                    )
                )

        return phys_report, bom_structured, bom_parts_only

    def export_bom_csv(self, mode: str = "parts_only") -> str:
        _, structured, parts_only = self._compute_boms_and_physics()
        rows = structured if mode == "structured" else parts_only
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Item #", "Part Name", "Sub-Assembly", "Qty", "Material", "Unit Mass (g)", "Total Mass (g)"])
        for r in rows:
            writer.writerow([r.item_no, r.part_name, r.group, r.qty, r.material, f"{r.unit_mass_g:.3f}", f"{r.total_mass_g:.3f}"])
        return buf.getvalue()

    def solve_and_build_response(self) -> AssemblyResponse:
        solved_comps, solved_rels, status, msg = solve_assembly(self.components, self.relations)
        self.components = solved_comps
        self.relations = solved_rels
        self.solver_status = status
        self.solver_message = msg
        return self._build_response()

    def _build_response(self, include_physics: bool = True) -> AssemblyResponse:
        unique_pids = sorted({c.part_id for c in self.components})
        part_geoms = {pid: self._get_part_tessellation(pid) for pid in unique_pids}

        phys_report, bom_structured, bom_parts_only = self._compute_boms_and_physics() if include_physics else (None, [], [])

        return AssemblyResponse(
            assembly_id=self.assembly_id,
            name=self.name,
            components=self.components,
            part_geometries=part_geoms,
            relations=self.relations,
            physical_properties=phys_report,
            explode_factor=self.explode_factor,
            interferences=self.interferences,
            bom_structured=bom_structured,
            bom_parts_only=bom_parts_only,
            part_library=self.list_part_library(),
            solver_status=self.solver_status,  # type: ignore[arg-type]
            solver_message=self.solver_message,
        )


assembly_engine = AssemblyEngine()
