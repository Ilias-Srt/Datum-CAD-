"""Stage 8: Parametric Standard Parts Generator (Content Center).

Generates genuine OpenCASCADE B-Rep solids on the fly for:
- ISO Metric Fasteners: DIN 933 Hex Bolt, DIN 912 SHCS, DIN 934 Hex Nut, DIN 125 Flat Washer (M3..M20)
- Deep-Groove Ball Bearings: 608, 6000, 6001, 6200, 6201, 6202, 6204 + custom ID/OD/Width
- Involute Spur Gears: true mathematical involute tooth profiles (m, z, alpha, width, bore)
- T-Slot Aluminum Extrusions: 2020, 2040, 3030, 4040 profiles with custom length
"""

from __future__ import annotations

import math
from typing import Literal, Optional

import cadquery as cq
from OCP.TopoDS import TopoDS_Shape

# ISO Metric Fastener Dimensions (mm): (d, hex_af, hex_head_h, shcs_head_d, shcs_head_h, shcs_hex_s, nut_h, washer_od, washer_id, washer_t)
ISO_FASTENER_TABLE: dict[str, tuple[float, float, float, float, float, float, float, float, float, float]] = {
    "M3":  (3.0,  5.5,  2.0,  5.5,  3.0,  2.5,  2.4,  7.0,  3.2, 0.5),
    "M4":  (4.0,  7.0,  2.8,  7.0,  4.0,  3.0,  3.2,  9.0,  4.3, 0.8),
    "M5":  (5.0,  8.0,  3.5,  8.5,  5.0,  4.0,  4.0, 10.0,  5.3, 1.0),
    "M6":  (6.0, 10.0,  4.0, 10.0,  6.0,  5.0,  5.0, 12.0,  6.4, 1.6),
    "M8":  (8.0, 13.0,  5.3, 13.0,  8.0,  6.0,  6.5, 16.0,  8.4, 1.6),
    "M10": (10.0, 17.0, 6.4, 16.0, 10.0,  8.0,  8.0, 20.0, 10.5, 2.0),
    "M12": (12.0, 19.0, 7.5, 18.0, 12.0, 10.0, 10.0, 24.0, 13.0, 2.5),
    "M16": (16.0, 24.0, 10.0, 24.0, 16.0, 14.0, 13.0, 30.0, 17.0, 3.0),
    "M20": (20.0, 30.0, 12.5, 30.0, 20.0, 17.0, 16.0, 37.0, 21.0, 3.0),
}

# Standard Deep-Groove Ball Bearings (mm): (ID, OD, Width)
BEARING_TABLE: dict[str, tuple[float, float, float]] = {
    "608":  (8.0,  22.0,  7.0),
    "6000": (10.0, 26.0,  8.0),
    "6001": (12.0, 28.0,  8.0),
    "6200": (10.0, 30.0,  9.0),
    "6201": (12.0, 32.0, 10.0),
    "6202": (15.0, 35.0, 11.0),
    "6204": (20.0, 47.0, 14.0),
}


def generate_iso_fastener(
    kind: Literal["hex_bolt", "shcs", "hex_nut", "flat_washer"],
    size: str = "M8",
    length: float = 25.0,
) -> tuple[TopoDS_Shape, str, str]:
    """Generate genuine OpenCASCADE B-Rep ISO metric fastener. Returns (shape, display_name, material_id)."""
    size = size.upper()
    if size not in ISO_FASTENER_TABLE:
        size = "M8"
    d, hex_af, hex_h, shcs_d, shcs_h, shcs_s, nut_h, w_od, w_id, w_t = ISO_FASTENER_TABLE[size]
    L = max(d * 1.5, min(300.0, float(length)))

    if kind == "hex_bolt":
        # Circumscribed diameter for regular hexagon from across-flats: D = AF / cos(30°)
        circ_d = hex_af / math.cos(math.radians(30.0))
        head = cq.Workplane("XY").polygon(6, circ_d).extrude(hex_h)
        shank = cq.Workplane("XY").circle(d / 2.0).extrude(-L)
        wp = head.union(shank)
        try:
            wp = wp.faces("<Z").edges().chamfer(min(d * 0.12, 1.0))
        except Exception:
            pass
        return wp.val().wrapped, f"DIN 933 Hex Bolt {size}x{int(round(L))}", "stainless_304"

    if kind == "shcs":
        head = cq.Workplane("XY").circle(shcs_d / 2.0).extrude(shcs_h)
        shank = cq.Workplane("XY").circle(d / 2.0).extrude(-L)
        wp = head.union(shank)
        socket_circ_d = shcs_s / math.cos(math.radians(30.0))
        socket = cq.Workplane("XY").workplane(offset=shcs_h).polygon(6, socket_circ_d).extrude(-shcs_h * 0.62)
        wp = wp.cut(socket)
        try:
            wp = wp.faces("<Z").edges().chamfer(min(d * 0.12, 0.9))
        except Exception:
            pass
        return wp.val().wrapped, f"DIN 912 SHCS {size}x{int(round(L))}", "carbon_steel"

    if kind == "hex_nut":
        circ_d = hex_af / math.cos(math.radians(30.0))
        body = cq.Workplane("XY").polygon(6, circ_d).extrude(nut_h)
        bore = cq.Workplane("XY").workplane(offset=-1.0).circle(d * 0.45).extrude(nut_h + 2.0)
        wp = body.cut(bore)
        return wp.val().wrapped, f"DIN 934 Hex Nut {size}", "stainless_304"

    # flat_washer
    outer = cq.Workplane("XY").circle(w_od / 2.0).extrude(w_t)
    inner = cq.Workplane("XY").workplane(offset=-1.0).circle(w_id / 2.0).extrude(w_t + 2.0)
    wp = outer.cut(inner)
    return wp.val().wrapped, f"DIN 125 Flat Washer {size}", "stainless_304"


def generate_ball_bearing(
    series: str = "608",
    custom_id: Optional[float] = None,
    custom_od: Optional[float] = None,
    custom_width: Optional[float] = None,
) -> tuple[TopoDS_Shape, str, str]:
    """Generate a deep-groove metric ball bearing B-Rep solid (inner race, outer race, recessed shield)."""
    if series in BEARING_TABLE and custom_id is None:
        id_d, od_d, w = BEARING_TABLE[series]
        label = f"Bearing {series} ({int(id_d)}x{int(od_d)}x{int(w)})"
    else:
        id_d = max(3.0, float(custom_id or 10.0))
        od_d = max(id_d + 6.0, float(custom_od or 26.0))
        w = max(3.0, float(custom_width or 8.0))
        label = f"Bearing Custom ({id_d:.0f}x{od_d:.0f}x{w:.0f})"

    r_in = id_d / 2.0
    r_out = od_d / 2.0
    radial = r_out - r_in
    r_ir_out = r_in + radial * 0.30
    r_or_in = r_out - radial * 0.30

    # Inner & outer rings full width + recessed dust shield connecting races cleanly into one solid
    outer_ring = cq.Workplane("XY").circle(r_out).circle(r_or_in).extrude(w)
    inner_ring = cq.Workplane("XY").circle(r_ir_out).circle(r_in).extrude(w)
    shield_inset = max(0.5, w * 0.16)
    shield = (
        cq.Workplane("XY")
        .workplane(offset=shield_inset)
        .circle(r_or_in + 0.3)
        .circle(r_ir_out - 0.3)
        .extrude(w - 2.0 * shield_inset)
    )
    wp = outer_ring.union(inner_ring).union(shield)
    try:
        ch = min(0.4, radial * 0.06, w * 0.08)
        wp = wp.edges().chamfer(ch)
    except Exception:
        pass
    return wp.val().wrapped, label, "stainless_304"


def generate_involute_spur_gear(
    module: float = 2.0,
    teeth: int = 18,
    pressure_angle_deg: float = 20.0,
    face_width: float = 12.0,
    bore_diameter: float = 10.0,
) -> tuple[TopoDS_Shape, str, str]:
    """Generate a genuine mathematical Involute Spur Gear B-Rep solid in OpenCASCADE."""
    m = max(0.5, min(20.0, float(module)))
    z = max(6, min(120, int(teeth)))
    alpha = math.radians(max(12.0, min(30.0, float(pressure_angle_deg))))
    fw = max(2.0, min(200.0, float(face_width)))

    r_pitch = 0.5 * m * z
    r_base = r_pitch * math.cos(alpha)
    r_add = r_pitch + m
    r_ded = max(1.5, r_pitch - 1.25 * m)

    # Half tooth thickness angle at pitch circle + involute angle at pitch circle
    inv_alpha = math.tan(alpha) - alpha
    half_tooth_pitch = math.pi / (2.0 * z)
    half_tooth_base = half_tooth_pitch + inv_alpha

    # Parameter t_max where involute reaches addendum circle r_add
    t_max = math.sqrt(max(0.01, (r_add / r_base) ** 2 - 1.0))
    t_min = math.sqrt(max(0.0, (max(r_ded, r_base) / r_base) ** 2 - 1.0))

    n_inv = 7
    pts: list[tuple[float, float]] = []
    pitch_step = 2.0 * math.pi / z

    for k in range(z):
        center_ang = k * pitch_step
        # 1. Root flank entry point
        ang_root_r = center_ang - half_tooth_base
        if r_ded < r_base:
            pts.append((r_ded * math.cos(ang_root_r), r_ded * math.sin(ang_root_r)))

        # 2. Right involute flank (root -> tip)
        for i in range(n_inv + 1):
            t = t_min + (t_max - t_min) * (i / n_inv)
            r = r_base * math.sqrt(1.0 + t * t)
            phi = t - math.atan(t)
            ang = center_ang - half_tooth_base + phi
            pts.append((r * math.cos(ang), r * math.sin(ang)))

        # 3. Left involute flank (tip -> root)
        for i in range(n_inv, -1, -1):
            t = t_min + (t_max - t_min) * (i / n_inv)
            r = r_base * math.sqrt(1.0 + t * t)
            phi = t - math.atan(t)
            ang = center_ang + half_tooth_base - phi
            pts.append((r * math.cos(ang), r * math.sin(ang)))

        # 4. Root flank exit point
        ang_root_l = center_ang + half_tooth_base
        if r_ded < r_base:
            pts.append((r_ded * math.cos(ang_root_l), r_ded * math.sin(ang_root_l)))

    # Deduplicate consecutive close vertices to keep B-Rep wire clean
    clean_pts: list[tuple[float, float]] = []
    for p in pts:
        if not clean_pts or math.hypot(p[0] - clean_pts[-1][0], p[1] - clean_pts[-1][1]) > 1e-3:
            clean_pts.append(p)
    if len(clean_pts) > 2 and math.hypot(clean_pts[0][0] - clean_pts[-1][0], clean_pts[0][1] - clean_pts[-1][1]) < 1e-3:
        clean_pts.pop()

    wp = cq.Workplane("XY").polyline(clean_pts).close().extrude(fw)
    bore_d = max(0.0, min(r_ded * 1.6, float(bore_diameter)))
    if bore_d > 0.5:
        bore = cq.Workplane("XY").workplane(offset=-1.0).circle(bore_d / 2.0).extrude(fw + 2.0)
        wp = wp.cut(bore)
    return wp.val().wrapped, f"Spur Gear m{m:g} z{z} (Ø{2 * r_pitch:.1f})", "brass"


def generate_tslot_extrusion(
    profile: Literal["2020", "2040", "3030", "4040"] = "2020",
    length: float = 150.0,
) -> tuple[TopoDS_Shape, str, str]:
    """Generate authentic T-Slot Aluminum Extrusion (2020, 2040, 3030, 4040) B-Rep solid."""
    L = max(10.0, min(2000.0, float(length)))
    specs = {
        "2020": (20.0, 20.0, 20.0, 5.2, 6.2, 11.0, 1.8, 5.5),
        "2040": (20.0, 40.0, 20.0, 5.2, 6.2, 11.0, 1.8, 5.5),
        "3030": (30.0, 30.0, 30.0, 7.2, 8.2, 16.5, 2.5, 8.5),
        "4040": (40.0, 40.0, 40.0, 10.2, 8.2, 20.0, 3.5, 11.5),
    }
    w, h, cell, bore_d, mouth_w, cavity_w, lip_d, slot_d = specs.get(profile, specs["2020"])

    wp = cq.Workplane("XY").rect(w, h).extrude(L)
    # Corner fillets
    try:
        wp = wp.edges("|Z").fillet(min(1.5, cell * 0.06))
    except Exception:
        pass

    # Center bore(s)
    y_centers = [-cell / 2.0, cell / 2.0] if profile == "2040" else [0.0]
    for yc in y_centers:
        bore = cq.Workplane("XY").center(0.0, yc).workplane(offset=-1.0).circle(bore_d / 2.0).extrude(L + 2.0)
        wp = wp.cut(bore)

    def _cut_slot(cx: float, cy: float, nx: float, ny: float) -> None:
        nonlocal wp
        # Cut narrow mouth + wider inner T-cavity along inward normal (nx, ny)
        tx, ty = -ny, nx
        # Mouth box
        m_cx = cx + nx * (lip_d * 0.5 + 0.5)
        m_cy = cy + ny * (lip_d * 0.5 + 0.5)
        mw_x = abs(tx) * mouth_w + abs(nx) * (lip_d + 1.2)
        mw_y = abs(ty) * mouth_w + abs(ny) * (lip_d + 1.2)
        mouth = cq.Workplane("XY").center(m_cx, m_cy).workplane(offset=-1.0).rect(mw_x, mw_y).extrude(L + 2.0)
        wp = wp.cut(mouth)

        # Inner T-channel cavity
        cav_depth = slot_d - lip_d
        c_cx = cx + nx * (lip_d + cav_depth * 0.5)
        c_cy = cy + ny * (lip_d + cav_depth * 0.5)
        cw_x = abs(tx) * cavity_w + abs(nx) * cav_depth
        cw_y = abs(ty) * cavity_w + abs(ny) * cav_depth
        cav = cq.Workplane("XY").center(c_cx, c_cy).workplane(offset=-1.0).rect(cw_x, cw_y).extrude(L + 2.0)
        wp = wp.cut(cav)

    # Cut T-slots on all faces
    for yc in y_centers:
        _cut_slot(w / 2.0, yc, -1.0, 0.0)   # +X face
        _cut_slot(-w / 2.0, yc, 1.0, 0.0)   # -X face
    _cut_slot(0.0, h / 2.0, 0.0, -1.0)      # +Y face
    _cut_slot(0.0, -h / 2.0, 0.0, 1.0)      # -Y face

    return wp.val().wrapped, f"T-Slot {profile} Extrusion L={int(round(L))}", "al_6061_t6"


def list_standard_parts_catalog() -> dict:
    return {
        "fasteners": {
            "kinds": [
                {"id": "hex_bolt", "label": "Hex Bolt (DIN 933)", "has_length": True},
                {"id": "shcs", "label": "Socket Head Cap Screw (DIN 912)", "has_length": True},
                {"id": "hex_nut", "label": "Hex Nut (DIN 934)", "has_length": False},
                {"id": "flat_washer", "label": "Flat Washer (DIN 125)", "has_length": False},
            ],
            "sizes": list(ISO_FASTENER_TABLE.keys()),
        },
        "bearings": {
            "series": [
                {"id": k, "id_mm": v[0], "od_mm": v[1], "width_mm": v[2]}
                for k, v in BEARING_TABLE.items()
            ]
        },
        "gears": {
            "defaults": {"module": 2.0, "teeth": 18, "pressure_angle_deg": 20.0, "face_width": 12.0, "bore_diameter": 10.0}
        },
        "extrusions": {
            "profiles": ["2020", "2040", "3030", "4040"],
            "default_length": 150.0,
        },
    }
