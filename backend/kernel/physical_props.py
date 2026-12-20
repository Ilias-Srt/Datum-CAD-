"""Exact OpenCASCADE Mass, Center of Mass, Inertia Tensor, Principal Axes & Gyration Engine.

Uses OCP.BRepGProp.BRepGProp.VolumeProperties_s and SurfaceProperties_s on exact
B-Rep TopoDS_Shape solids (never triangle mesh approximations).
"""

from __future__ import annotations

import math

import numpy as np
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps
from OCP.TopoDS import TopoDS_Shape

from models.materials import (
    BodyPhysicalSummary,
    InertiaTensor,
    MaterialSpec,
    PhysicalPropertiesReport,
)


def _tensor_to_model(mat: np.ndarray) -> InertiaTensor:
    return InertiaTensor(
        ixx=round(float(mat[0, 0]), 6),
        iyy=round(float(mat[1, 1]), 6),
        izz=round(float(mat[2, 2]), 6),
        ixy=round(float(mat[0, 1]), 6),
        ixz=round(float(mat[0, 2]), 6),
        iyz=round(float(mat[1, 2]), 6),
    )


def _steiner_shift(inertia_com: np.ndarray, mass_kg: float, offset_mm: np.ndarray) -> np.ndarray:
    """Apply Parallel Axis (Steiner) Theorem: T_new = T_com + m * ((r·r) I_3 - r ⊗ r)."""
    r2 = float(np.dot(offset_mm, offset_mm))
    return inertia_com + mass_kg * (r2 * np.eye(3, dtype=np.float64) - np.outer(offset_mm, offset_mm))


def compute_physical_properties(
    bodies: list[tuple[str, str, TopoDS_Shape, MaterialSpec]],
) -> PhysicalPropertiesReport:
    """Compute exact B-Rep physical properties for single or multi-body parts.

    Each tuple is (body_id, body_name, occ_shape, material_spec).
    Geometry units are millimeters (mm); density is g/cm³ (1 g/cm³ = 1e-6 kg/mm³).
    """
    if not bodies:
        zero_t = InertiaTensor(ixx=0, iyy=0, izz=0, ixy=0, ixz=0, iyz=0)
        return PhysicalPropertiesReport(
            volume_mm3=0.0,
            volume_cm3=0.0,
            surface_area_mm2=0.0,
            surface_area_cm2=0.0,
            mass_g=0.0,
            mass_kg=0.0,
            center_of_mass=[0.0, 0.0, 0.0],
            inertia_com_kg_mm2=zero_t,
            inertia_origin_kg_mm2=zero_t,
            principal_moments_kg_mm2=[0.0, 0.0, 0.0],
            principal_axes=[[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
            radii_of_gyration_mm=[0.0, 0.0, 0.0],
            principal_gyration_mm=[0.0, 0.0, 0.0],
            bounding_box_min=[0.0, 0.0, 0.0],
            bounding_box_max=[0.0, 0.0, 0.0],
            bounding_box_size_mm=[0.0, 0.0, 0.0],
            bodies=[],
        )

    body_summaries: list[BodyPhysicalSummary] = []
    per_body_kinematics: list[tuple[float, np.ndarray, np.ndarray]] = []  # (mass_kg, com_mm, I_com_kg_mm2)

    total_vol_mm3 = 0.0
    total_area_mm2 = 0.0
    total_mass_kg = 0.0
    weighted_com = np.zeros(3, dtype=np.float64)

    bbox = Bnd_Box()

    for bid, bname, shape, mat in bodies:
        BRepBndLib.AddOptimal_s(shape, bbox, True, False)

        vprops = GProp_GProps()
        BRepGProp.VolumeProperties_s(shape, vprops)
        vol_mm3 = max(0.0, float(vprops.Mass()))
        com_pnt = vprops.CentreOfMass()
        com_vec = np.array([com_pnt.X(), com_pnt.Y(), com_pnt.Z()], dtype=np.float64)

        sprops = GProp_GProps()
        BRepGProp.SurfaceProperties_s(shape, sprops)
        area_mm2 = max(0.0, float(sprops.Mass()))

        # Convert g/cm³ -> kg/mm³ (1 g/cm³ = 1e-6 kg/mm³)
        rho_kg_mm3 = float(mat.density_g_cm3) * 1e-6
        mass_kg = vol_mm3 * rho_kg_mm3
        mass_g = mass_kg * 1000.0

        # OpenCASCADE MatrixOfInertia() is evaluated at the shape's Center of Mass in mm⁵
        occ_m = vprops.MatrixOfInertia()
        i_vol = np.array(
            [
                [occ_m.Value(1, 1), occ_m.Value(1, 2), occ_m.Value(1, 3)],
                [occ_m.Value(2, 1), occ_m.Value(2, 2), occ_m.Value(2, 3)],
                [occ_m.Value(3, 1), occ_m.Value(3, 2), occ_m.Value(3, 3)],
            ],
            dtype=np.float64,
        )
        i_com_kg_mm2 = 0.5 * (i_vol + i_vol.T) * rho_kg_mm3

        total_vol_mm3 += vol_mm3
        total_area_mm2 += area_mm2
        total_mass_kg += mass_kg
        weighted_com += mass_kg * com_vec

        per_body_kinematics.append((mass_kg, com_vec, i_com_kg_mm2))
        body_summaries.append(
            BodyPhysicalSummary(
                body_id=bid,
                name=bname,
                material_id=mat.id,
                material_name=mat.name,
                density_g_cm3=mat.density_g_cm3,
                volume_mm3=round(vol_mm3, 3),
                volume_cm3=round(vol_mm3 / 1000.0, 4),
                surface_area_mm2=round(area_mm2, 3),
                surface_area_cm2=round(area_mm2 / 100.0, 4),
                mass_g=round(mass_g, 3),
                mass_kg=round(mass_kg, 6),
                center_of_mass=[round(float(com_vec[0]), 4), round(float(com_vec[1]), 4), round(float(com_vec[2]), 4)],
            )
        )

    total_com = (weighted_com / total_mass_kg) if total_mass_kg > 1e-12 else np.zeros(3, dtype=np.float64)

    # Combine heterogeneous multi-body inertia tensors at the combined CoM via Steiner theorem
    total_i_com = np.zeros((3, 3), dtype=np.float64)
    for m_b, com_b, i_b in per_body_kinematics:
        offset = com_b - total_com
        total_i_com += _steiner_shift(i_b, m_b, offset)
    total_i_com = 0.5 * (total_i_com + total_i_com.T)

    # Inertia tensor at Part Origin (0,0,0) via Parallel Axis / Steiner theorem
    total_i_origin = _steiner_shift(total_i_com, total_mass_kg, total_com)
    total_i_origin = 0.5 * (total_i_origin + total_i_origin.T)

    # Principal Moments of Inertia & Orthonormal Right-Handed Principal Axes
    eigvals, eigvecs = np.linalg.eigh(total_i_com)
    # Sort descending (I1 >= I2 >= I3) or ascending — standard CAD reports I1, I2, I3 sorted descending
    order = np.argsort(eigvals)[::-1]
    eigvals = np.maximum(eigvals[order], 0.0)
    eigvecs = eigvecs[:, order]
    # Guarantee right-handed orthonormal triad (det = +1)
    if np.linalg.det(eigvecs) < 0:
        eigvecs[:, 2] *= -1.0

    principal_moments = [round(float(v), 6) for v in eigvals]
    principal_axes = [
        [round(float(eigvecs[0, col]), 5), round(float(eigvecs[1, col]), 5), round(float(eigvecs[2, col]), 5)]
        for col in range(3)
    ]

    # Radii of Gyration: k = sqrt(I / M)
    def _gyration(inertia_val: float) -> float:
        if total_mass_kg <= 1e-12 or inertia_val <= 0.0:
            return 0.0
        return round(math.sqrt(inertia_val / total_mass_kg), 4)

    radii_xyz = [_gyration(float(total_i_com[0, 0])), _gyration(float(total_i_com[1, 1])), _gyration(float(total_i_com[2, 2]))]
    radii_principal = [_gyration(float(v)) for v in eigvals]

    xmin, ymin, zmin, xmax, ymax, zmax = bbox.Get()
    bmin = [round(float(xmin), 4), round(float(ymin), 4), round(float(zmin), 4)]
    bmax = [round(float(xmax), 4), round(float(ymax), 4), round(float(zmax), 4)]
    bsize = [round(float(xmax - xmin), 4), round(float(ymax - ymin), 4), round(float(zmax - zmin), 4)]

    return PhysicalPropertiesReport(
        volume_mm3=round(total_vol_mm3, 3),
        volume_cm3=round(total_vol_mm3 / 1000.0, 4),
        surface_area_mm2=round(total_area_mm2, 3),
        surface_area_cm2=round(total_area_mm2 / 100.0, 4),
        mass_g=round(total_mass_kg * 1000.0, 3),
        mass_kg=round(total_mass_kg, 6),
        center_of_mass=[round(float(total_com[0]), 4), round(float(total_com[1]), 4), round(float(total_com[2]), 4)],
        inertia_com_kg_mm2=_tensor_to_model(total_i_com),
        inertia_origin_kg_mm2=_tensor_to_model(total_i_origin),
        principal_moments_kg_mm2=principal_moments,
        principal_axes=principal_axes,
        radii_of_gyration_mm=radii_xyz,
        principal_gyration_mm=radii_principal,
        bounding_box_min=bmin,
        bounding_box_max=bmax,
        bounding_box_size_mm=bsize,
        bodies=body_summaries,
    )
