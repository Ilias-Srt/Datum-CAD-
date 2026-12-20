"""3D Rigid-Body Kinematic Assembly Solver using SciPy least_squares + SVD DOF analysis.

Each non-grounded, non-suppressed component is parameterized by 6 minimal rigid-body
twist coordinates (dx, dy, dz, wx, wy, wz) around its current pose via the SO(3)
Rodrigues exponential map — guaranteeing singularity-free 3D rotations and exact
6-DOF-per-body Jacobian rank analysis.
"""

from __future__ import annotations

import math
from typing import Optional

import numpy as np
from scipy.optimize import least_squares

from models.assembly import AssemblyRelation, ComponentInstance, MateConnectorRef


def quat_to_rotmat(q: list[float]) -> np.ndarray:
    """Convert unit quaternion [x, y, z, w] to 3x3 rotation matrix."""
    x, y, z, w = q
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n < 1e-12:
        return np.eye(3, dtype=np.float64)
    x, y, z, w = x / n, y / n, z / n, w / n
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )


def rotmat_to_quat(R: np.ndarray) -> list[float]:
    """Convert 3x3 rotation matrix to unit quaternion [x, y, z, w]."""
    tr = float(R[0, 0] + R[1, 1] + R[2, 2])
    if tr > 0.0:
        s = math.sqrt(tr + 1.0) * 2.0
        w = 0.25 * s
        x = (R[2, 1] - R[1, 2]) / s
        y = (R[0, 2] - R[2, 0]) / s
        z = (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(max(1.0 + R[0, 0] - R[1, 1] - R[2, 2], 1e-12)) * 2.0
        w = (R[2, 1] - R[1, 2]) / s
        x = 0.25 * s
        y = (R[0, 1] + R[1, 0]) / s
        z = (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(max(1.0 + R[1, 1] - R[0, 0] - R[2, 2], 1e-12)) * 2.0
        w = (R[0, 2] - R[2, 0]) / s
        x = (R[0, 1] + R[1, 0]) / s
        y = 0.25 * s
        z = (R[1, 2] + R[2, 1]) / s
    else:
        s = math.sqrt(max(1.0 + R[2, 2] - R[0, 0] - R[1, 1], 1e-12)) * 2.0
        w = (R[1, 0] - R[0, 1]) / s
        x = (R[0, 2] + R[2, 0]) / s
        y = (R[1, 2] + R[2, 1]) / s
        z = 0.25 * s
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n < 1e-12:
        return [0.0, 0.0, 0.0, 1.0]
    return [round(float(x / n), 7), round(float(y / n), 7), round(float(z / n), 7), round(float(w / n), 7)]


def rodrigues_exp(w: np.ndarray) -> np.ndarray:
    """SO(3) exponential map exp([w]_x) for small or large rotation vector w (radians)."""
    theta = float(np.linalg.norm(w))
    if theta < 1e-8:
        wx, wy, wz = float(w[0]), float(w[1]), float(w[2])
        return np.array(
            [
                [1.0, -wz, wy],
                [wz, 1.0, -wx],
                [-wy, wx, 1.0],
            ],
            dtype=np.float64,
        )
    k = w / theta
    kx, ky, kz = float(k[0]), float(k[1]), float(k[2])
    K = np.array([[0.0, -kz, ky], [kz, 0.0, -kx], [-ky, kx, 0.0]], dtype=np.float64)
    return np.eye(3, dtype=np.float64) + math.sin(theta) * K + (1.0 - math.cos(theta)) * (K @ K)


def _connector_world_frame(
    conn: MateConnectorRef,
    poses: dict[str, tuple[np.ndarray, np.ndarray]],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    p_inst, R_inst = poses[conn.instance_id]
    o_local = np.array(conn.origin, dtype=np.float64)
    x_local = np.array(conn.x_axis, dtype=np.float64)
    y_local = np.array(conn.y_axis, dtype=np.float64)
    z_local = np.array(conn.z_axis, dtype=np.float64)

    # Orthonormalize defensively
    zn = np.linalg.norm(z_local)
    z_local = z_local / zn if zn > 1e-9 else np.array([0.0, 0.0, 1.0])
    x_local = x_local - np.dot(x_local, z_local) * z_local
    xn = np.linalg.norm(x_local)
    if xn < 1e-6:
        ref = np.array([1.0, 0.0, 0.0]) if abs(z_local[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
        x_local = ref - np.dot(ref, z_local) * z_local
        xn = np.linalg.norm(x_local)
    x_local = x_local / xn
    y_local = np.cross(z_local, x_local)

    return (
        p_inst + R_inst @ o_local,
        R_inst @ x_local,
        R_inst @ y_local,
        R_inst @ z_local,
    )


def _rel_angle_rad(xA: np.ndarray, yA: np.ndarray, xB: np.ndarray) -> float:
    return math.atan2(float(np.dot(xB, yA)), float(np.dot(xB, xA)))


def _dof_human_label(comp: ComponentInstance, dof: int, relations: list[AssemblyRelation]) -> str:
    if comp.suppressed:
        return "Suppressed"
    if comp.grounded:
        return "Grounded"
    if dof == 0:
        return "0 DOF (Fully Constrained)"
    # Look for a descriptive joint type attached to this component
    attached = [
        r.relation_type
        for r in relations
        if not r.suppressed
        and (r.connector_a.instance_id == comp.instance_id or r.connector_b.instance_id == comp.instance_id)
    ]
    if dof == 1:
        if "revolute" in attached or "insert" in attached:
            return "1 DOF (Revolute)"
        if "slider" in attached:
            return "1 DOF (Slider)"
        return "1 DOF"
    if dof == 2 and "cylindrical" in attached:
        return "2 DOF (Cylindrical)"
    if dof == 3:
        if "planar" in attached:
            return "3 DOF (Planar)"
        if "ball" in attached:
            return "3 DOF (Ball)"
    if dof == 6:
        return "6 DOF (Free)"
    return f"{dof} DOF"


def solve_assembly(
    components: list[ComponentInstance],
    relations: list[AssemblyRelation],
    drag_target: Optional[tuple[str, list[float], Optional[list[float]]]] = None,
    compute_dof: bool = True,
) -> tuple[list[ComponentInstance], list[AssemblyRelation], str, str]:
    """Solve all active 3D assembly joints & constraints and compute per-component DOFs.

    Returns (updated_components, updated_relations, solver_status, solver_message).
    """
    comps = [c.model_copy(deep=True) for c in components]
    rels = [r.model_copy(deep=True) for r in relations]
    comp_map = {c.instance_id: c for c in comps}

    # Base poses for all active components
    base_poses: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    free_ids: list[str] = []
    for c in comps:
        base_poses[c.instance_id] = (
            np.array(c.position, dtype=np.float64),
            quat_to_rotmat(c.quaternion),
        )
        if not c.grounded and not c.suppressed:
            free_ids.append(c.instance_id)

    free_index = {cid: idx for idx, cid in enumerate(free_ids)}
    num_vars = len(free_ids) * 6

    active_rels = [
        r
        for r in rels
        if not r.suppressed
        and r.connector_a.instance_id in comp_map
        and r.connector_b.instance_id in comp_map
        and not comp_map[r.connector_a.instance_id].suppressed
        and not comp_map[r.connector_b.instance_id].suppressed
    ]

    rel_by_id = {r.id: r for r in active_rels}

    # Pre-capture initial angles/travels for gear_ratio coupling
    init_joint_measures: dict[str, float] = {}
    for r in active_rels:
        if r.relation_type in ("revolute", "cylindrical", "insert", "slider"):
            oA, xA, yA, zA = _connector_world_frame(r.connector_a, base_poses)
            oB, xB, _, _ = _connector_world_frame(r.connector_b, base_poses)
            if r.relation_type == "slider":
                init_joint_measures[r.id] = float(np.dot(oB - oA, zA))
            else:
                init_joint_measures[r.id] = _rel_angle_rad(xA, yA, xB)

    def _poses_from_x(x: np.ndarray) -> dict[str, tuple[np.ndarray, np.ndarray]]:
        out = dict(base_poses)
        for idx, cid in enumerate(free_ids):
            p0, R0 = base_poses[cid]
            sl = x[6 * idx : 6 * idx + 6]
            p = p0 + sl[:3]
            R = rodrigues_exp(sl[3:6]) @ R0
            out[cid] = (p, R)
        return out

    ROT_W = 28.0  # Balance dimensionless unit-vector residuals with millimeter linear residuals

    def _eval_relation(r: AssemblyRelation, poses: dict[str, tuple[np.ndarray, np.ndarray]]) -> list[float]:
        rtype = r.relation_type

        # Gear / Rack ratio coupling between two existing joints
        if rtype == "gear_ratio":
            if len(r.coupled_relation_ids) < 2:
                return []
            ra = rel_by_id.get(r.coupled_relation_ids[0])
            rb = rel_by_id.get(r.coupled_relation_ids[1])
            if not ra or not rb:
                return []
            oA1, xA1, yA1, zA1 = _connector_world_frame(ra.connector_a, poses)
            oB1, xB1, _, _ = _connector_world_frame(ra.connector_b, poses)
            m1 = float(np.dot(oB1 - oA1, zA1)) if ra.relation_type == "slider" else _rel_angle_rad(xA1, yA1, xB1)

            oA2, xA2, yA2, zA2 = _connector_world_frame(rb.connector_a, poses)
            oB2, xB2, _, _ = _connector_world_frame(rb.connector_b, poses)
            m2 = float(np.dot(oB2 - oA2, zA2)) if rb.relation_type == "slider" else _rel_angle_rad(xA2, yA2, xB2)

            d1 = m1 - init_joint_measures.get(ra.id, 0.0)
            d2 = m2 - init_joint_measures.get(rb.id, 0.0)
            return [ROT_W * (d2 - r.ratio * d1)]

        oA, xA, yA, zA = _connector_world_frame(r.connector_a, poses)
        oB, xB, yB, zB = _connector_world_frame(r.connector_b, poses)

        # Classic Mate and Insert default to OPPOSED Z normals; Flush & Smart Joints default to ALIGNED Z
        default_opposed = rtype in ("mate", "insert")
        opposed = (not default_opposed) if r.flip else default_opposed
        if opposed:
            zB_t = -zB
            yB_t = -yB
        else:
            zB_t = zB
            yB_t = yB

        oA_eff = oA + r.offset * zA
        dp = oB - oA_eff
        res: list[float] = []

        if rtype == "rigid":
            res.extend([float(dp[0]), float(dp[1]), float(dp[2])])
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))
            ang = math.radians(r.angle_deg)
            res.append(ROT_W * float(np.dot(xA, yB_t) * math.cos(ang) - np.dot(xA, xB) * math.sin(ang)))
            # Keep zA and zB_t same hemisphere (not anti-parallel 180° flip)
            if float(np.dot(zA, zB_t)) < 0.0:
                res.append(ROT_W * (1.0 - float(np.dot(zA, zB_t))))
            else:
                res.append(0.0)

        elif rtype in ("revolute", "insert"):
            res.extend([float(dp[0]), float(dp[1]), float(dp[2])])
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))
            if float(np.dot(zA, zB_t)) < 0.0:
                res.append(ROT_W * (1.0 - float(np.dot(zA, zB_t))))
            else:
                res.append(0.0)
            if r.drive_value is not None:
                target_rad = math.radians(float(r.drive_value))
                curr_rad = _rel_angle_rad(xA, yA, xB)
                diff = math.atan2(math.sin(curr_rad - target_rad), math.cos(curr_rad - target_rad))
                res.append(ROT_W * diff)
            elif r.limit_min is not None or r.limit_max is not None:
                curr_deg = math.degrees(_rel_angle_rad(xA, yA, xB))
                if r.limit_min is not None and curr_deg < r.limit_min:
                    res.append(ROT_W * math.radians(curr_deg - r.limit_min))
                elif r.limit_max is not None and curr_deg > r.limit_max:
                    res.append(ROT_W * math.radians(curr_deg - r.limit_max))

        elif rtype == "slider":
            dp_raw = oB - oA
            res.append(float(np.dot(dp_raw, xA)))
            res.append(float(np.dot(dp_raw, yA)))
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))
            ang = math.radians(r.angle_deg)
            res.append(ROT_W * float(np.dot(xA, yB_t) * math.cos(ang) - np.dot(xA, xB) * math.sin(ang)))
            travel = float(np.dot(dp_raw, zA))
            if r.drive_value is not None:
                res.append(travel - float(r.drive_value))
            elif r.limit_min is not None and travel < r.limit_min:
                res.append(travel - r.limit_min)
            elif r.limit_max is not None and travel > r.limit_max:
                res.append(travel - r.limit_max)

        elif rtype in ("cylindrical", "concentric"):
            dp_raw = oB - oA
            res.append(float(np.dot(dp_raw, xA)))
            res.append(float(np.dot(dp_raw, yA)))
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))

        elif rtype in ("planar", "mate", "flush"):
            res.append(float(np.dot(dp, zA)))
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))
            if float(np.dot(zA, zB_t)) < 0.0:
                res.append(ROT_W * (1.0 - float(np.dot(zA, zB_t))))
            else:
                res.append(0.0)

        elif rtype == "ball":
            res.extend([float(dp[0]), float(dp[1]), float(dp[2])])

        elif rtype == "parallel":
            res.append(ROT_W * float(np.dot(zA, xB)))
            res.append(ROT_W * float(np.dot(zA, yB_t)))

        elif rtype == "perpendicular":
            res.append(ROT_W * float(np.dot(zA, zB)))

        elif rtype == "angle":
            target_deg = float(r.drive_value) if r.drive_value is not None else float(r.angle_deg)
            res.append(ROT_W * (float(np.dot(zA, zB)) - math.cos(math.radians(target_deg))))

        elif rtype in ("distance", "tangent"):
            target_d = float(r.drive_value) if r.drive_value is not None else float(r.offset)
            res.append(float(np.dot(oB - oA, zA)) - target_d)

        return res

    # Map hard constraints into slices for conflict attribution & exact DOF rank
    x0 = np.zeros(num_vars, dtype=np.float64)
    rel_slices: list[tuple[AssemblyRelation, int, int]] = []
    probe_poses = _poses_from_x(x0)
    cursor = 0
    for r in active_rels:
        rv = _eval_relation(r, probe_poses)
        if rv:
            rel_slices.append((r, cursor, cursor + len(rv)))
            cursor += len(rv)
    num_hard_eq = cursor

    def _hard_residuals(x: np.ndarray) -> np.ndarray:
        poses = _poses_from_x(x)
        out: list[float] = []
        for r, _, _ in rel_slices:
            out.extend(_eval_relation(r, poses))
        return np.array(out, dtype=np.float64)

    def _full_residuals(x: np.ndarray) -> np.ndarray:
        poses = _poses_from_x(x)
        out: list[float] = []
        for r, _, _ in rel_slices:
            out.extend(_eval_relation(r, poses))
        # Soft drag-to-test goal so free DOFs track mouse smoothly while hard joints hold rigid!
        if drag_target is not None:
            d_id, d_pos, d_quat = drag_target
            if d_id in poses and d_id in free_index:
                p_cur, R_cur = poses[d_id]
                dp = p_cur - np.array(d_pos, dtype=np.float64)
                out.extend([0.08 * float(dp[0]), 0.08 * float(dp[1]), 0.08 * float(dp[2])])
                if d_quat is not None:
                    R_goal = quat_to_rotmat(d_quat)
                    R_err = R_cur.T @ R_goal
                    out.extend([0.6 * float(R_err[2, 1] - R_err[1, 2]), 0.6 * float(R_err[0, 2] - R_err[2, 0]), 0.6 * float(R_err[1, 0] - R_err[0, 1])])
        # Tiny regularization toward initial pose when unconstrained DOFs exist (prevents drift)
        if num_vars > 0:
            reg = 1e-4 if drag_target is None else 1e-5
            out.extend((reg * x).tolist())
        return np.array(out, dtype=np.float64)

    x_sol = x0.copy()
    if num_vars > 0 and (num_hard_eq > 0 or drag_target is not None):
        tol_val = 1e-10 if compute_dof else 1e-5
        res = least_squares(
            _full_residuals,
            x0,
            method="trf",
            ftol=tol_val,
            xtol=tol_val,
            gtol=tol_val,
            max_nfev=250 if compute_dof else 25,
        )
        x_sol = res.x

    final_poses = _poses_from_x(x_sol)
    final_hard_r = _hard_residuals(x_sol) if num_hard_eq > 0 else np.zeros(0, dtype=np.float64)

    # Check conflicts per relation
    conflicting_names: list[str] = []
    for r in rels:
        r.status = "ok"
        r.error_message = ""
    for r, s_idx, e_idx in rel_slices:
        err = float(np.linalg.norm(final_hard_r[s_idx:e_idx]))
        if err > 5e-2:
            r.status = "conflicting"
            r.error_message = f"Cannot satisfy {r.relation_type} constraint (residual {err:.2f} mm) — conflicts with grounded or existing mates"
            conflicting_names.append(r.name)

    # Compute exact remaining DOF per component via finite-difference Jacobian SVD of HARD constraints
    dof_by_id: dict[str, int] = {}
    if not compute_dof:
        for c in comps:
            dof_by_id[c.instance_id] = c.dof
    elif num_vars > 0 and num_hard_eq > 0:
        eps = 1e-6
        J = np.zeros((num_hard_eq, num_vars), dtype=np.float64)
        for col in range(num_vars):
            dx = np.zeros(num_vars, dtype=np.float64)
            dx[col] = eps
            r_plus = _hard_residuals(x_sol + dx)
            r_minus = _hard_residuals(x_sol - dx)
            J[:, col] = (r_plus - r_minus) / (2.0 * eps)

        _, svals, vh = np.linalg.svd(J, full_matrices=True)
        tol = max(1e-4, (float(svals[0]) if len(svals) else 1.0) * 1e-5)
        rank = int(np.sum(svals > tol))
        v_null = vh[rank:, :]  # shape (total_dof, num_vars)

        for idx, cid in enumerate(free_ids):
            if v_null.shape[0] == 0:
                dof_by_id[cid] = 0
            else:
                block = v_null[:, 6 * idx : 6 * idx + 6]
                b_svals = np.linalg.svd(block, compute_uv=False)
                dof_by_id[cid] = int(np.sum(b_svals > 1e-3))
    else:
        for cid in free_ids:
            dof_by_id[cid] = 6

    # Write solved poses & DOF labels back to components
    for c in comps:
        if c.instance_id in final_poses and not c.grounded and not c.suppressed:
            p, R = final_poses[c.instance_id]
            c.position = [round(float(p[0]), 5), round(float(p[1]), 5), round(float(p[2]), 5)]
            c.quaternion = rotmat_to_quat(R)
        c.dof = 0 if (c.grounded or c.suppressed) else dof_by_id.get(c.instance_id, 6)
        c.dof_label = _dof_human_label(c, c.dof, rels)

    if conflicting_names:
        return (
            comps,
            rels,
            "conflicting",
            f"Conflicting mates: {', '.join(conflicting_names[:3])}",
        )
    total_free_dof = sum(c.dof for c in comps if not c.grounded and not c.suppressed)
    msg = "All components fully constrained" if total_free_dof == 0 else f"Assembly solved ({total_free_dof} mechanism DOF)"
    return (comps, rels, "ok", msg)
