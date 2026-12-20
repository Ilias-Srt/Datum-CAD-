"""Planar closed 2D profile loop detection (outer profiles & inner islands/holes).

Finds watertight closed loops formed by non-construction sketch entities using
planar half-edge minimal face traversal plus standalone circle loops, then
classifies containment so valid profiles can be shaded and extruded cleanly.
"""

from __future__ import annotations

import math
from typing import NamedTuple

from models.sketch import ClosedProfile, SketchEntity

VERTEX_MERGE_TOL = 0.05  # mm


class _Segment(NamedTuple):
    entity_id: str
    u: int
    v: int
    pts: list[tuple[float, float]]  # from u to v inclusive
    out_angle_u: float
    out_angle_v: float


def _sample_entity_points(ent: SketchEntity) -> list[tuple[float, float]]:
    if ent.type == "line":
        return [(ent.x1 or 0.0, ent.y1 or 0.0), (ent.x2 or 0.0, ent.y2 or 0.0)]
    if ent.type == "circle":
        cx, cy, r = ent.cx or 0.0, ent.cy or 0.0, abs(ent.r or 1.0)
        n = 48
        return [
            (cx + r * math.cos(2.0 * math.pi * i / n), cy + r * math.sin(2.0 * math.pi * i / n))
            for i in range(n)
        ]
    if ent.type == "arc":
        cx, cy, r = ent.cx or 0.0, ent.cy or 0.0, abs(ent.r or 1.0)
        a1 = ent.start_angle or 0.0
        a2 = ent.end_angle if ent.end_angle is not None else math.pi * 0.5
        sweep = a2 - a1
        while sweep <= 0.0:
            sweep += 2.0 * math.pi
        if sweep > 2.0 * math.pi + 1e-5:
            sweep = sweep % (2.0 * math.pi)
        steps = max(8, int(math.ceil(sweep / (math.pi / 18.0))))
        return [
            (cx + r * math.cos(a1 + sweep * i / steps), cy + r * math.sin(a1 + sweep * i / steps))
            for i in range(steps + 1)
        ]
    if ent.type == "spline" and ent.points and len(ent.points) >= 2:
        # Catmull-Rom smooth sampling through control points
        ctrl = [(float(p[0]), float(p[1])) for p in ent.points]
        if len(ctrl) == 2:
            return ctrl
        out: list[tuple[float, float]] = []
        subdiv = 8
        for i in range(len(ctrl) - 1):
            p0 = ctrl[max(0, i - 1)]
            p1 = ctrl[i]
            p2 = ctrl[i + 1]
            p3 = ctrl[min(len(ctrl) - 1, i + 2)]
            for s in range(subdiv):
                t = s / subdiv
                t2 = t * t
                t3 = t2 * t
                x = 0.5 * (
                    (2 * p1[0])
                    + (-p0[0] + p2[0]) * t
                    + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                    + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
                )
                y = 0.5 * (
                    (2 * p1[1])
                    + (-p0[1] + p2[1]) * t
                    + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                    + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
                )
                out.append((x, y))
        out.append(ctrl[-1])
        return out
    return []


def _signed_area(poly: list[tuple[float, float]]) -> float:
    n = len(poly)
    if n < 3:
        return 0.0
    acc = 0.0
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        acc += x1 * y2 - x2 * y1
    return 0.5 * acc


def _point_in_polygon(pt: tuple[float, float], poly: list[tuple[float, float]]) -> bool:
    x, y = pt
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def detect_closed_profiles(entities: list[SketchEntity]) -> list[ClosedProfile]:
    """Detect closed 2D loops (outer profiles and inner holes) from non-construction entities."""
    raw_loops: list[tuple[list[tuple[float, float]], float, list[str]]] = []

    # 1. Standalone circles are always closed profiles
    active_entities = [e for e in entities if not e.construction and e.type != "point"]
    open_entities: list[SketchEntity] = []

    for ent in active_entities:
        if ent.type == "circle" and (ent.r or 0.0) > 0.05:
            poly = _sample_entity_points(ent)
            area = math.pi * (abs(ent.r or 1.0) ** 2)
            raw_loops.append((poly, area, [ent.id]))
        elif ent.type == "spline" and ent.points and len(ent.points) >= 3:
            p0 = ent.points[0]
            pn = ent.points[-1]
            if math.hypot(p0[0] - pn[0], p0[1] - pn[1]) < VERTEX_MERGE_TOL:
                poly = _sample_entity_points(ent)[:-1]
                a = _signed_area(poly)
                if abs(a) > 0.05:
                    if a < 0:
                        poly = list(reversed(poly))
                    raw_loops.append((poly, abs(a), [ent.id]))
            else:
                open_entities.append(ent)
        else:
            open_entities.append(ent)

    # 2. Build planar vertex-edge graph for lines, arcs, and open splines
    vertices: list[tuple[float, float]] = []

    def _get_or_add_vertex(x: float, y: float) -> int:
        for idx, (vx, vy) in enumerate(vertices):
            if math.hypot(vx - x, vy - y) <= VERTEX_MERGE_TOL:
                return idx
        vertices.append((x, y))
        return len(vertices) - 1

    segments: list[_Segment] = []
    for ent in open_entities:
        pts = _sample_entity_points(ent)
        if len(pts) < 2:
            continue
        if math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) <= VERTEX_MERGE_TOL:
            if len(pts) >= 4:
                poly = pts[:-1]
                a = _signed_area(poly)
                if abs(a) > 0.05:
                    if a < 0:
                        poly = list(reversed(poly))
                    raw_loops.append((poly, abs(a), [ent.id]))
            continue

        u = _get_or_add_vertex(pts[0][0], pts[0][1])
        v = _get_or_add_vertex(pts[-1][0], pts[-1][1])
        if u == v:
            continue
        ang_u = math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])
        ang_v = math.atan2(pts[-2][1] - pts[-1][1], pts[-2][0] - pts[-1][0])
        segments.append(_Segment(ent.id, u, v, pts, ang_u, ang_v))

    # Iteratively prune degree-1 dangling segments (dead ends cannot form closed profiles)
    active_seg_indices = set(range(len(segments)))
    changed = True
    while changed:
        changed = False
        deg: dict[int, int] = {}
        for si in active_seg_indices:
            seg = segments[si]
            deg[seg.u] = deg.get(seg.u, 0) + 1
            deg[seg.v] = deg.get(seg.v, 0) + 1
        to_remove = [si for si in active_seg_indices if deg.get(segments[si].u, 0) < 2 or deg.get(segments[si].v, 0) < 2]
        if to_remove:
            for si in to_remove:
                active_seg_indices.remove(si)
            changed = True

    # Build directed half-edges (seg_idx, forward: bool)
    # Half-edge ID: 2*si for u->v, 2*si+1 for v->u
    outgoing: dict[int, list[tuple[float, int]]] = {}
    he_info: dict[int, tuple[int, int, int, bool]] = {}  # he_id -> (src, dst, seg_idx, forward)

    for si in active_seg_indices:
        seg = segments[si]
        he_fwd = 2 * si
        he_rev = 2 * si + 1
        he_info[he_fwd] = (seg.u, seg.v, si, True)
        he_info[he_rev] = (seg.v, seg.u, si, False)
        outgoing.setdefault(seg.u, []).append((seg.out_angle_u, he_fwd))
        outgoing.setdefault(seg.v, []).append((seg.out_angle_v, he_rev))

    # Sort outgoing half-edges CCW at every vertex
    outgoing_ordered: dict[int, list[int]] = {}
    for v_idx, lst in outgoing.items():
        lst.sort(key=lambda item: item[0])
        outgoing_ordered[v_idx] = [he for _, he in lst]

    visited_he: set[int] = set()

    for start_he in list(he_info.keys()):
        if start_he in visited_he:
            continue
        cycle_hes: list[int] = []
        curr = start_he
        valid = True
        max_steps = len(he_info) + 2

        while curr not in visited_he and len(cycle_hes) < max_steps:
            visited_he.add(curr)
            cycle_hes.append(curr)
            _, dst, _, _ = he_info[curr]
            twin = curr ^ 1
            adj = outgoing_ordered.get(dst, [])
            if twin not in adj:
                valid = False
                break
            idx = adj.index(twin)
            # Minimal bounded CCW face: take previous outgoing edge in CCW order around dst
            next_he = adj[(idx - 1) % len(adj)]
            if next_he == start_he:
                break
            curr = next_he
        else:
            if curr != start_he:
                valid = False

        if not valid or len(cycle_hes) < 2:
            continue

        # Reconstruct 2D loop polygon
        poly: list[tuple[float, float]] = []
        ent_ids: list[str] = []
        for he in cycle_hes:
            _, _, si, fwd = he_info[he]
            seg = segments[si]
            ent_ids.append(seg.entity_id)
            seq = seg.pts if fwd else list(reversed(seg.pts))
            poly.extend(seq[:-1])

        area = _signed_area(poly)
        if area > 0.05:
            raw_loops.append((poly, area, list(dict.fromkeys(ent_ids))))

    if not raw_loops:
        return []

    # Sort largest area first to detect outer loops vs inner islands/holes
    raw_loops.sort(key=lambda item: item[1], reverse=True)

    profiles: list[ClosedProfile] = []
    # Keep track of immediate parent container for each loop
    parent_of: dict[int, int | None] = {i: None for i in range(len(raw_loops))}
    for i in range(len(raw_loops)):
        sample_pt = raw_loops[i][0][0]
        for j in range(i - 1, -1, -1):
            if _point_in_polygon(sample_pt, raw_loops[j][0]):
                parent_of[i] = j
                break

    # Build profiles: loops at even nesting depth (0, 2, ...) are solid regions;
    # their immediate children (depth 1, 3, ...) become holes of that region.
    # Also attach children to their parent profile cleanly.
    depth_of: dict[int, int] = {}
    for i in range(len(raw_loops)):
        d = 0
        p = parent_of[i]
        while p is not None:
            d += 1
            p = parent_of[p]
        depth_of[i] = d

    children_of: dict[int, list[int]] = {i: [] for i in range(len(raw_loops))}
    for i, p in parent_of.items():
        if p is not None:
            children_of[p].append(i)

    profile_idx = 0
    for i, (poly, area, eids) in enumerate(raw_loops):
        holes_polys: list[list[list[float]]] = []
        net_area = area
        if depth_of[i] % 2 == 0:
            for ch in children_of[i]:
                ch_poly, ch_area, _ = raw_loops[ch]
                holes_polys.append([[round(x, 4), round(y, 4)] for x, y in ch_poly])
                net_area = max(0.0, net_area - ch_area)
            profiles.append(
                ClosedProfile(
                    profile_id=f"P{profile_idx}",
                    outer=[[round(x, 4), round(y, 4)] for x, y in poly],
                    holes=holes_polys,
                    area_mm2=round(net_area, 3),
                    entity_ids=eids,
                )
            )
            profile_idx += 1

    return profiles
