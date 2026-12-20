"""Numeric 2D geometric constraint solver powered by scipy.optimize.least_squares.

Computes:
  - Solved parametric entity geometry satisfying geometric & dimensional constraints
  - Exact degrees of freedom (DOF) via SVD Jacobian rank analysis
  - Exact per-entity constraint status via Jacobian null-space projection
  - Conflicting / over-constrained constraint identification
  - Closed 2D profile detection for Extrude / Revolve / Loft readiness
"""

from __future__ import annotations

import math
from typing import Mapping

import numpy as np
from scipy.optimize import least_squares

from kernel.expression_eval import evaluate_expression
from kernel.profile_detector import detect_closed_profiles
from models.sketch import (
    EntityConstraintStatus,
    PointRef,
    SketchConstraint,
    SketchEntity,
    SketchSolveResult,
    SolveStatus,
)


def _entity_vars_count(ent: SketchEntity) -> int:
    if ent.projected or ent.fixed:
        return 0
    if ent.type == "line":
        return 4
    if ent.type == "circle":
        return 3
    if ent.type == "arc":
        return 5
    if ent.type == "point":
        return 2
    if ent.type == "spline":
        return 2 * len(ent.points or [])
    return 0


def _pack_entity(ent: SketchEntity) -> list[float]:
    if ent.type == "line":
        return [ent.x1 or 0.0, ent.y1 or 0.0, ent.x2 or 0.0, ent.y2 or 0.0]
    if ent.type == "circle":
        return [ent.cx or 0.0, ent.cy or 0.0, max(ent.r or 1.0, 0.05)]
    if ent.type == "arc":
        return [
            ent.cx or 0.0,
            ent.cy or 0.0,
            max(ent.r or 1.0, 0.05),
            ent.start_angle or 0.0,
            ent.end_angle if ent.end_angle is not None else math.pi * 0.5,
        ]
    if ent.type == "point":
        return [ent.x or 0.0, ent.y or 0.0]
    if ent.type == "spline":
        out: list[float] = []
        for p in ent.points or []:
            out.extend([float(p[0]), float(p[1])])
        return out
    return []


def _unpack_entity(ent: SketchEntity, vals: np.ndarray) -> SketchEntity:
    copy = ent.model_copy(deep=True)
    if copy.type == "line":
        copy.x1 = round(float(vals[0]), 6)
        copy.y1 = round(float(vals[1]), 6)
        copy.x2 = round(float(vals[2]), 6)
        copy.y2 = round(float(vals[3]), 6)
    elif copy.type == "circle":
        copy.cx = round(float(vals[0]), 6)
        copy.cy = round(float(vals[1]), 6)
        copy.r = round(max(abs(float(vals[2])), 0.05), 6)
    elif copy.type == "arc":
        copy.cx = round(float(vals[0]), 6)
        copy.cy = round(float(vals[1]), 6)
        copy.r = round(max(abs(float(vals[2])), 0.05), 6)
        copy.start_angle = round(float(vals[3]), 6)
        copy.end_angle = round(float(vals[4]), 6)
    elif copy.type == "point":
        copy.x = round(float(vals[0]), 6)
        copy.y = round(float(vals[1]), 6)
    elif copy.type == "spline" and copy.points:
        pts: list[list[float]] = []
        for i in range(len(copy.points)):
            pts.append([round(float(vals[2 * i]), 6), round(float(vals[2 * i + 1]), 6)])
        copy.points = pts
    return copy


def _get_vals(
    entity_id: str,
    entities_by_id: dict[str, SketchEntity],
    offsets: dict[str, tuple[int, int]],
    x: np.ndarray,
) -> list[float]:
    ent = entities_by_id[entity_id]
    if entity_id in offsets:
        start, length = offsets[entity_id]
        return [float(x[start + i]) for i in range(length)]
    return _pack_entity(ent)


def _get_point(
    pref: PointRef,
    entities_by_id: dict[str, SketchEntity],
    offsets: dict[str, tuple[int, int]],
    x: np.ndarray,
) -> tuple[float, float] | None:
    if pref.point_type == "origin" or pref.entity_id == "ORIGIN":
        return (0.0, 0.0)
    ent = entities_by_id.get(pref.entity_id)
    if ent is None:
        return None
    v = _get_vals(pref.entity_id, entities_by_id, offsets, x)
    if ent.type == "line":
        x1, y1, x2, y2 = v
        if pref.point_type == "start":
            return (x1, y1)
        if pref.point_type == "end":
            return (x2, y2)
        if pref.point_type == "mid":
            return (0.5 * (x1 + x2), 0.5 * (y1 + y2))
        return (x1, y1)
    if ent.type == "circle":
        cx, cy, r = v
        if pref.point_type == "start":
            return (cx + r, cy)
        return (cx, cy)
    if ent.type == "arc":
        cx, cy, r, a1, a2 = v
        r_abs = abs(r)
        if pref.point_type == "start":
            return (cx + r_abs * math.cos(a1), cy + r_abs * math.sin(a1))
        if pref.point_type == "end":
            return (cx + r_abs * math.cos(a2), cy + r_abs * math.sin(a2))
        if pref.point_type == "mid":
            am = 0.5 * (a1 + a2)
            return (cx + r_abs * math.cos(am), cy + r_abs * math.sin(am))
        return (cx, cy)
    if ent.type == "point":
        return (v[0], v[1])
    if ent.type == "spline" and len(v) >= 2:
        if pref.point_type == "end":
            return (v[-2], v[-1])
        return (v[0], v[1])
    return None


def _point_to_line_signed_dist(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    if length < 1e-8:
        return math.hypot(px - x1, py - y1)
    return (dy * (px - x1) - dx * (py - y1)) / length


def solve_sketch(
    entities: list[SketchEntity],
    constraints: list[SketchConstraint],
    parameters: Mapping[str, float] | None = None,
) -> SketchSolveResult:
    """Solve 2D sketch constraints with SciPy and return solved geometry, DOF, and profiles."""
    param_map = dict(parameters or {})
    entities_copy = [e.model_copy(deep=True) for e in entities]
    constraints_copy = [c.model_copy(deep=True) for c in constraints]

    # 1. Evaluate driving expressions against global parameters
    expr_errors: list[str] = []
    for c in constraints_copy:
        if c.expression and c.expression.strip():
            try:
                c.value = round(evaluate_expression(c.expression, param_map), 6)
            except ValueError as exc:
                expr_errors.append(f"{c.id}: {exc}")

    entities_by_id = {e.id: e for e in entities_copy}

    # 2. Pack all free scalar variables into vector x0
    offsets: dict[str, tuple[int, int]] = {}
    x0_list: list[float] = []
    for ent in entities_copy:
        nvars = _entity_vars_count(ent)
        if nvars > 0:
            offsets[ent.id] = (len(x0_list), nvars)
            x0_list.extend(_pack_entity(ent))

    x0 = np.array(x0_list, dtype=np.float64)
    num_vars = len(x0)

    # Pre-capture initial signs/targets for orientation-preserving constraints
    initial_signs: dict[str, float] = {}
    initial_fix_anchors: dict[str, list[float]] = {}
    initial_tangent_mode: dict[str, str] = {}

    for c in constraints_copy:
        if not c.driving:
            continue
        if c.type == "fix":
            if c.point_refs:
                pt = _get_point(c.point_refs[0], entities_by_id, offsets, x0)
                if pt is not None:
                    initial_fix_anchors[c.id] = [pt[0], pt[1]]
            elif c.entity_ids and c.entity_ids[0] in entities_by_id:
                initial_fix_anchors[c.id] = _pack_entity(entities_by_id[c.entity_ids[0]])

        elif c.type == "horizontal_distance":
            if len(c.point_refs) == 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x0)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x0)
                if pa and pb:
                    initial_signs[c.id] = -1.0 if (pb[0] - pa[0]) < 0 else 1.0
            elif len(c.entity_ids) == 1 and c.entity_ids[0] in entities_by_id:
                v = _get_vals(c.entity_ids[0], entities_by_id, offsets, x0)
                if len(v) >= 4:
                    initial_signs[c.id] = -1.0 if (v[2] - v[0]) < 0 else 1.0

        elif c.type == "vertical_distance":
            if len(c.point_refs) == 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x0)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x0)
                if pa and pb:
                    initial_signs[c.id] = -1.0 if (pb[1] - pa[1]) < 0 else 1.0
            elif len(c.entity_ids) == 1 and c.entity_ids[0] in entities_by_id:
                v = _get_vals(c.entity_ids[0], entities_by_id, offsets, x0)
                if len(v) >= 4:
                    initial_signs[c.id] = -1.0 if (v[3] - v[1]) < 0 else 1.0

        elif c.type == "distance":
            if len(c.point_refs) == 1 and len(c.entity_ids) == 1:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x0)
                ent = entities_by_id.get(c.entity_ids[0])
                if pa and ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x0)
                    sd = _point_to_line_signed_dist(pa[0], pa[1], v[0], v[1], v[2], v[3])
                    initial_signs[c.id] = -1.0 if sd < 0 else 1.0
            elif len(c.entity_ids) == 2:
                e1 = entities_by_id.get(c.entity_ids[0])
                e2 = entities_by_id.get(c.entity_ids[1])
                if e1 and e2 and e1.type == "line" and e2.type == "line":
                    v1 = _get_vals(e1.id, entities_by_id, offsets, x0)
                    v2 = _get_vals(e2.id, entities_by_id, offsets, x0)
                    sd = _point_to_line_signed_dist(
                        0.5 * (v1[0] + v1[2]), 0.5 * (v1[1] + v1[3]), v2[0], v2[1], v2[2], v2[3]
                    )
                    initial_signs[c.id] = -1.0 if sd < 0 else 1.0

        elif c.type == "tangent" and len(c.entity_ids) == 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2:
                if e1.type == "line" and e2.type in ("circle", "arc"):
                    vl = _get_vals(e1.id, entities_by_id, offsets, x0)
                    vc = _get_vals(e2.id, entities_by_id, offsets, x0)
                    sd = _point_to_line_signed_dist(vc[0], vc[1], vl[0], vl[1], vl[2], vl[3])
                    initial_signs[c.id] = -1.0 if sd < 0 else 1.0
                elif e2.type == "line" and e1.type in ("circle", "arc"):
                    vl = _get_vals(e2.id, entities_by_id, offsets, x0)
                    vc = _get_vals(e1.id, entities_by_id, offsets, x0)
                    sd = _point_to_line_signed_dist(vc[0], vc[1], vl[0], vl[1], vl[2], vl[3])
                    initial_signs[c.id] = -1.0 if sd < 0 else 1.0
                elif e1.type in ("circle", "arc") and e2.type in ("circle", "arc"):
                    v1 = _get_vals(e1.id, entities_by_id, offsets, x0)
                    v2 = _get_vals(e2.id, entities_by_id, offsets, x0)
                    dist = math.hypot(v1[0] - v2[0], v1[1] - v2[1])
                    ext_err = abs(dist - (abs(v1[2]) + abs(v2[2])))
                    int_err = abs(dist - abs(abs(v1[2]) - abs(v2[2])))
                    initial_tangent_mode[c.id] = "internal" if int_err < ext_err else "external"

        elif c.type == "angle" and len(c.entity_ids) == 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2 and e1.type == "line" and e2.type == "line":
                v1 = _get_vals(e1.id, entities_by_id, offsets, x0)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x0)
                cross = (v1[2] - v1[0]) * (v2[3] - v2[1]) - (v1[3] - v1[1]) * (v2[2] - v2[0])
                initial_signs[c.id] = -1.0 if cross < 0 else 1.0

    def _eval_constraint_residuals(c: SketchConstraint, x: np.ndarray) -> list[float]:
        if not c.driving:
            return []

        ctype = c.type

        if ctype == "coincident":
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [pa[0] - pb[0], pa[1] - pb[1]]
            elif len(c.point_refs) == 1 and len(c.entity_ids) >= 1:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                ent = entities_by_id.get(c.entity_ids[0])
                if pa and ent:
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    if ent.type == "line":
                        return [_point_to_line_signed_dist(pa[0], pa[1], v[0], v[1], v[2], v[3])]
                    if ent.type in ("circle", "arc"):
                        return [math.hypot(pa[0] - v[0], pa[1] - v[1]) - abs(v[2])]

        elif ctype == "horizontal":
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [pb[1] - pa[1]]
            elif len(c.entity_ids) >= 1:
                ent = entities_by_id.get(c.entity_ids[0])
                if ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    return [v[3] - v[1]]

        elif ctype == "vertical":
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [pb[0] - pa[0]]
            elif len(c.entity_ids) >= 1:
                ent = entities_by_id.get(c.entity_ids[0])
                if ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    return [v[2] - v[0]]

        elif ctype == "parallel" and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2 and e1.type == "line" and e2.type == "line":
                v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                dx1, dy1 = v1[2] - v1[0], v1[3] - v1[1]
                dx2, dy2 = v2[2] - v2[0], v2[3] - v2[1]
                denom = max(math.hypot(dx1, dy1) * math.hypot(dx2, dy2), 1e-4)
                return [20.0 * (dx1 * dy2 - dy1 * dx2) / denom]

        elif ctype == "perpendicular" and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2 and e1.type == "line" and e2.type == "line":
                v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                dx1, dy1 = v1[2] - v1[0], v1[3] - v1[1]
                dx2, dy2 = v2[2] - v2[0], v2[3] - v2[1]
                denom = max(math.hypot(dx1, dy1) * math.hypot(dx2, dy2), 1e-4)
                return [20.0 * (dx1 * dx2 + dy1 * dy2) / denom]

        elif ctype == "tangent" and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2:
                if e1.type == "line" and e2.type in ("circle", "arc"):
                    vl = _get_vals(e1.id, entities_by_id, offsets, x)
                    vc = _get_vals(e2.id, entities_by_id, offsets, x)
                    sgn = initial_signs.get(c.id, 1.0)
                    sd = _point_to_line_signed_dist(vc[0], vc[1], vl[0], vl[1], vl[2], vl[3])
                    return [sd - sgn * abs(vc[2])]
                if e2.type == "line" and e1.type in ("circle", "arc"):
                    vl = _get_vals(e2.id, entities_by_id, offsets, x)
                    vc = _get_vals(e1.id, entities_by_id, offsets, x)
                    sgn = initial_signs.get(c.id, 1.0)
                    sd = _point_to_line_signed_dist(vc[0], vc[1], vl[0], vl[1], vl[2], vl[3])
                    return [sd - sgn * abs(vc[2])]
                if e1.type in ("circle", "arc") and e2.type in ("circle", "arc"):
                    v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                    v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                    dist = math.hypot(v1[0] - v2[0], v1[1] - v2[1])
                    if initial_tangent_mode.get(c.id) == "internal":
                        return [dist - abs(abs(v1[2]) - abs(v2[2]))]
                    return [dist - (abs(v1[2]) + abs(v2[2]))]

        elif ctype == "concentric" and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2 and e1.type in ("circle", "arc") and e2.type in ("circle", "arc"):
                v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                return [v1[0] - v2[0], v1[1] - v2[1]]

        elif ctype == "equal" and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2:
                v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                if e1.type == "line" and e2.type == "line":
                    return [math.hypot(v1[2] - v1[0], v1[3] - v1[1]) - math.hypot(v2[2] - v2[0], v2[3] - v2[1])]
                if e1.type in ("circle", "arc") and e2.type in ("circle", "arc"):
                    return [abs(v1[2]) - abs(v2[2])]

        elif ctype == "midpoint" and len(c.point_refs) >= 1 and len(c.entity_ids) >= 1:
            pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
            ent = entities_by_id.get(c.entity_ids[0])
            if pa and ent and ent.type == "line":
                v = _get_vals(ent.id, entities_by_id, offsets, x)
                return [pa[0] - 0.5 * (v[0] + v[2]), pa[1] - 0.5 * (v[1] + v[3])]

        elif ctype == "symmetric" and len(c.point_refs) >= 2 and len(c.entity_ids) >= 1:
            pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
            pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
            axis_ent = entities_by_id.get(c.entity_ids[0])
            if pa and pb and axis_ent and axis_ent.type == "line":
                va = _get_vals(axis_ent.id, entities_by_id, offsets, x)
                mx, my = 0.5 * (pa[0] + pb[0]), 0.5 * (pa[1] + pb[1])
                r_mid = _point_to_line_signed_dist(mx, my, va[0], va[1], va[2], va[3])
                adx, ady = va[2] - va[0], va[3] - va[1]
                alen = max(math.hypot(adx, ady), 1e-6)
                r_perp = ((pb[0] - pa[0]) * adx + (pb[1] - pa[1]) * ady) / alen
                return [r_mid, r_perp]

        elif ctype == "fix":
            anchor = initial_fix_anchors.get(c.id)
            if anchor is not None:
                if c.point_refs:
                    pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                    if pa:
                        return [pa[0] - anchor[0], pa[1] - anchor[1]]
                elif c.entity_ids and c.entity_ids[0] in entities_by_id:
                    curr = _get_vals(c.entity_ids[0], entities_by_id, offsets, x)
                    return [curr[i] - anchor[i] for i in range(min(len(curr), len(anchor)))]

        elif ctype == "distance" and c.value is not None:
            target = float(c.value)
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [math.hypot(pb[0] - pa[0], pb[1] - pa[1]) - target]
            elif len(c.point_refs) == 1 and len(c.entity_ids) >= 1:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                ent = entities_by_id.get(c.entity_ids[0])
                if pa and ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    sgn = initial_signs.get(c.id, 1.0)
                    return [_point_to_line_signed_dist(pa[0], pa[1], v[0], v[1], v[2], v[3]) - sgn * target]
            elif len(c.entity_ids) == 1:
                ent = entities_by_id.get(c.entity_ids[0])
                if ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    return [math.hypot(v[2] - v[0], v[3] - v[1]) - target]
            elif len(c.entity_ids) >= 2:
                e1 = entities_by_id.get(c.entity_ids[0])
                e2 = entities_by_id.get(c.entity_ids[1])
                if e1 and e2 and e1.type == "line" and e2.type == "line":
                    v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                    v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                    sgn = initial_signs.get(c.id, 1.0)
                    mx, my = 0.5 * (v1[0] + v1[2]), 0.5 * (v1[1] + v1[3])
                    return [_point_to_line_signed_dist(mx, my, v2[0], v2[1], v2[2], v2[3]) - sgn * target]

        elif ctype == "horizontal_distance" and c.value is not None:
            target = float(c.value)
            sgn = initial_signs.get(c.id, 1.0)
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [(pb[0] - pa[0]) - sgn * target]
            elif len(c.entity_ids) >= 1:
                ent = entities_by_id.get(c.entity_ids[0])
                if ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    return [(v[2] - v[0]) - sgn * target]

        elif ctype == "vertical_distance" and c.value is not None:
            target = float(c.value)
            sgn = initial_signs.get(c.id, 1.0)
            if len(c.point_refs) >= 2:
                pa = _get_point(c.point_refs[0], entities_by_id, offsets, x)
                pb = _get_point(c.point_refs[1], entities_by_id, offsets, x)
                if pa and pb:
                    return [(pb[1] - pa[1]) - sgn * target]
            elif len(c.entity_ids) >= 1:
                ent = entities_by_id.get(c.entity_ids[0])
                if ent and ent.type == "line":
                    v = _get_vals(ent.id, entities_by_id, offsets, x)
                    return [(v[3] - v[1]) - sgn * target]

        elif ctype == "radius" and c.value is not None and len(c.entity_ids) >= 1:
            ent = entities_by_id.get(c.entity_ids[0])
            if ent and ent.type in ("circle", "arc"):
                v = _get_vals(ent.id, entities_by_id, offsets, x)
                return [abs(v[2]) - float(c.value)]

        elif ctype == "diameter" and c.value is not None and len(c.entity_ids) >= 1:
            ent = entities_by_id.get(c.entity_ids[0])
            if ent and ent.type in ("circle", "arc"):
                v = _get_vals(ent.id, entities_by_id, offsets, x)
                return [2.0 * abs(v[2]) - float(c.value)]

        elif ctype == "angle" and c.value is not None and len(c.entity_ids) >= 2:
            e1 = entities_by_id.get(c.entity_ids[0])
            e2 = entities_by_id.get(c.entity_ids[1])
            if e1 and e2 and e1.type == "line" and e2.type == "line":
                v1 = _get_vals(e1.id, entities_by_id, offsets, x)
                v2 = _get_vals(e2.id, entities_by_id, offsets, x)
                dx1, dy1 = v1[2] - v1[0], v1[3] - v1[1]
                dx2, dy2 = v2[2] - v2[0], v2[3] - v2[1]
                l1 = max(math.hypot(dx1, dy1), 1e-6)
                l2 = max(math.hypot(dx2, dy2), 1e-6)
                dot = max(-1.0, min(1.0, (dx1 * dx2 + dy1 * dy2) / (l1 * l2)))
                target_rad = math.radians(float(c.value))
                return [20.0 * (dot - math.cos(target_rad))]

        return []

    # Map each constraint to its equation slice for conflict attribution
    constraint_slices: list[tuple[SketchConstraint, int, int]] = []

    def _residual_vector(x: np.ndarray) -> np.ndarray:
        out: list[float] = []
        for c in constraints_copy:
            out.extend(_eval_constraint_residuals(c, x))
        return np.array(out, dtype=np.float64)

    # Probe equation layout at x0
    eq_cursor = 0
    for c in constraints_copy:
        r0 = _eval_constraint_residuals(c, x0)
        if r0:
            constraint_slices.append((c, eq_cursor, eq_cursor + len(r0)))
            eq_cursor += len(r0)

    num_eq = eq_cursor
    x_sol = x0.copy()
    residual_norm = 0.0
    jac = np.zeros((num_eq, num_vars), dtype=np.float64)

    if num_vars > 0 and num_eq > 0:
        res = least_squares(
            _residual_vector,
            x0,
            method="trf",
            ftol=1e-10,
            xtol=1e-10,
            gtol=1e-10,
            max_nfev=300,
        )
        x_sol = res.x
        final_r = _residual_vector(x_sol)
        residual_norm = float(np.linalg.norm(final_r))
        jac = res.jac
    elif num_eq > 0:
        final_r = _residual_vector(x_sol)
        residual_norm = float(np.linalg.norm(final_r))
    else:
        final_r = np.zeros(0, dtype=np.float64)

    # 3. Unpack solved coordinates into entities
    solved_entities: list[SketchEntity] = []
    for ent in entities_copy:
        if ent.id in offsets:
            start, length = offsets[ent.id]
            solved_entities.append(_unpack_entity(ent, x_sol[start : start + length]))
        else:
            solved_entities.append(ent)

    # 4. Exact DOF & per-entity constraint status via SVD null-space analysis
    conflicting_ids: list[str] = []
    redundant_ids: list[str] = []

    if num_eq > 0:
        for c, s_idx, e_idx in constraint_slices:
            c_res = float(np.linalg.norm(final_r[s_idx:e_idx]))
            if c_res > 2e-2:
                conflicting_ids.append(c.id)

    if num_vars == 0:
        rank = 0
        dof = 0
        var_constrained = np.ones(0, dtype=bool)
    elif num_eq == 0:
        rank = 0
        dof = num_vars
        var_constrained = np.zeros(num_vars, dtype=bool)
    else:
        _, svals, vh = np.linalg.svd(jac, full_matrices=True)
        tol = max(1e-5, (float(svals[0]) if len(svals) > 0 else 1.0) * 1e-6)
        rank = int(np.sum(svals > tol))
        dof = max(0, num_vars - rank)
        if rank < num_vars:
            v_null = vh[rank:, :]
            null_norms = np.linalg.norm(v_null, axis=0)
            var_constrained = null_norms < 1e-3
        else:
            var_constrained = np.ones(num_vars, dtype=bool)

        # Detect redundant equations when solver converged cleanly yet m > rank
        if num_eq > rank and not conflicting_ids:
            # Incremental row-rank check to identify redundant constraints cleanly
            kept_rows: list[np.ndarray] = []
            current_rank = 0
            for c, s_idx, e_idx in constraint_slices:
                block = jac[s_idx:e_idx, :]
                candidate = np.vstack(kept_rows + [block]) if kept_rows else block
                new_rank = int(np.linalg.matrix_rank(candidate, tol=tol))
                if new_rank == current_rank:
                    redundant_ids.append(c.id)
                else:
                    kept_rows.append(block)
                    current_rank = new_rank

    # Per-entity status mapping
    conflicting_entity_ids: set[str] = set()
    for cid in conflicting_ids:
        for c in constraints_copy:
            if c.id == cid:
                conflicting_entity_ids.update(c.entity_ids)
                for pr in c.point_refs:
                    conflicting_entity_ids.add(pr.entity_id)

    entity_status: dict[str, EntityConstraintStatus] = {}
    for ent in solved_entities:
        if ent.projected or ent.fixed:
            entity_status[ent.id] = "fixed"
        elif ent.id in conflicting_entity_ids:
            entity_status[ent.id] = "over"
        elif ent.id in offsets:
            start, length = offsets[ent.id]
            if length > 0 and bool(np.all(var_constrained[start : start + length])):
                entity_status[ent.id] = "fully"
            else:
                entity_status[ent.id] = "under"
        else:
            entity_status[ent.id] = "under"

    status: SolveStatus
    message = ""
    if expr_errors:
        status = "conflicting"
        message = f"Expression error: {expr_errors[0]}"
    elif conflicting_ids:
        status = "conflicting"
        message = f"Conflicting constraints detected ({', '.join(conflicting_ids[:4])})"
    elif redundant_ids:
        status = "over_constrained"
        message = f"Over-constrained: redundant constraint(s) ({', '.join(redundant_ids[:4])})"
        for cid in redundant_ids:
            for c in constraints_copy:
                if c.id == cid:
                    for eid in c.entity_ids:
                        if entity_status.get(eid) != "fixed":
                            entity_status[eid] = "over"
                    for pr in c.point_refs:
                        if entity_status.get(pr.entity_id) != "fixed":
                            entity_status[pr.entity_id] = "over"
    elif dof == 0 and num_vars > 0:
        status = "fully_constrained"
        message = "Fully Constrained"
    elif num_vars == 0 and len(solved_entities) > 0:
        status = "fully_constrained"
        message = "Fully Constrained"
    else:
        status = "under_constrained"
        message = f"{dof} Dimension{'s' if dof != 1 else ''} Needed"

    # 5. Detect valid closed watertight profiles
    profiles = detect_closed_profiles(solved_entities)

    return SketchSolveResult(
        entities=solved_entities,
        constraints=constraints_copy,
        dof=dof,
        status=status,
        entity_status=entity_status,
        conflicting_constraint_ids=conflicting_ids,
        redundant_constraint_ids=redundant_ids,
        profiles=profiles,
        residual_norm=round(residual_norm, 6),
        message=message,
    )
