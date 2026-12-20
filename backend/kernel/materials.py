"""Comprehensive Engineering Material Library & Industrial Appearance Presets."""

from __future__ import annotations

import re
from typing import Optional

from models.materials import (
    AppearancePreset,
    CustomMaterialRequest,
    MaterialSpec,
    PbrAppearance,
)


def _mat(
    mid: str,
    name: str,
    category: str,
    density_g_cm3: float,
    color: str,
    metalness: float,
    roughness: float,
    opacity: float = 1.0,
    e_gpa: Optional[float] = None,
    yield_mpa: Optional[float] = None,
    k_wmk: Optional[float] = None,
    notes: str = "",
) -> MaterialSpec:
    return MaterialSpec(
        id=mid,
        name=name,
        category=category,  # type: ignore[arg-type]
        density_g_cm3=density_g_cm3,
        density_kg_m3=round(density_g_cm3 * 1000.0, 2),
        appearance=PbrAppearance(
            color=color,
            metalness=metalness,
            roughness=roughness,
            opacity=opacity,
        ),
        youngs_modulus_gpa=e_gpa,
        yield_strength_mpa=yield_mpa,
        thermal_conductivity_w_mk=k_wmk,
        notes=notes,
        is_custom=False,
    )


BUILTIN_MATERIALS: list[MaterialSpec] = [
    # Metals
    _mat("al_6061_t6", "Aluminum 6061-T6", "Metals", 2.70, "#cbd2dc", 0.58, 0.36, 1.0, 68.9, 276.0, 167.0, "Machinable aerospace/structural aluminum alloy"),
    _mat("al_7075", "Aluminum 7075", "Metals", 2.81, "#c1cad6", 0.62, 0.34, 1.0, 71.7, 503.0, 130.0, "High-strength zinc-alloyed aircraft aluminum"),
    _mat("carbon_steel", "Carbon Steel", "Metals", 7.85, "#8b95a3", 0.78, 0.38, 1.0, 205.0, 350.0, 50.0, "General structural mild/medium carbon steel (AISI 1018/1045)"),
    _mat("stainless_304", "Stainless Steel 304", "Metals", 8.00, "#b8c0ca", 0.86, 0.26, 1.0, 193.0, 215.0, 16.2, "Austenitic corrosion-resistant stainless steel"),
    _mat("cast_iron", "Cast Iron", "Metals", 7.20, "#5c626b", 0.52, 0.68, 1.0, 120.0, 200.0, 55.0, "Gray cast iron for damped housings and machine bases"),
    _mat("brass", "Brass", "Metals", 8.50, "#d4af5a", 0.88, 0.28, 1.0, 100.0, 200.0, 115.0, "Free-machining C360 brass alloy"),
    _mat("copper", "Copper", "Metals", 8.96, "#c97a54", 0.90, 0.26, 1.0, 117.0, 70.0, 398.0, "Electrolytic tough-pitch C110 copper"),
    _mat("titanium_ti6al4v", "Titanium Ti-6Al-4V", "Metals", 4.43, "#9b9ca6", 0.72, 0.35, 1.0, 113.8, 880.0, 6.7, "Grade 5 aerospace titanium alloy"),
    # Polymers / 3D Printing
    _mat("pla", "PLA", "Polymers / 3D Printing", 1.24, "#e2e6ec", 0.04, 0.50, 1.0, 3.5, 50.0, 0.13, "Polylactic acid FDM 3D-printing filament"),
    _mat("petg", "PETG", "Polymers / 3D Printing", 1.27, "#cfdbe8", 0.06, 0.36, 0.92, 2.1, 48.0, 0.20, "Glycol-modified PET chemical-resistant filament"),
    _mat("abs", "ABS", "Polymers / 3D Printing", 1.04, "#3b414c", 0.05, 0.46, 1.0, 2.2, 42.0, 0.17, "Acrylonitrile butadiene styrene engineering polymer"),
    _mat("nylon_pa12", "Nylon PA12", "Polymers / 3D Printing", 1.01, "#d8d6cf", 0.03, 0.66, 1.0, 1.8, 45.0, 0.24, "SLS / MJF sintered polyamide 12"),
    _mat("polycarbonate", "Polycarbonate", "Polymers / 3D Printing", 1.20, "#d7e7f5", 0.08, 0.20, 0.65, 2.3, 62.0, 0.20, "High-impact optical engineering thermoplastic"),
    _mat("acrylic_pmma", "Acrylic / PMMA", "Polymers / 3D Printing", 1.18, "#cfe8ff", 0.05, 0.10, 0.40, 3.1, 65.0, 0.19, "Optically clear cast polymethyl methacrylate"),
    _mat("tpu_rubber", "TPU Rubber", "Polymers / 3D Printing", 1.21, "#2a2f38", 0.02, 0.78, 1.0, 0.05, 28.0, 0.19, "Flexible 95A thermoplastic polyurethane elastomer"),
    # Natural / Other
    _mat("oak_wood", "Oak Wood", "Natural / Other", 0.72, "#a7794f", 0.02, 0.76, 1.0, 11.0, 45.0, 0.17, "Seasoned white/red structural oak timber"),
    _mat("birch_plywood", "Birch Plywood", "Natural / Other", 0.68, "#d4b58b", 0.02, 0.72, 1.0, 9.5, 40.0, 0.15, "Baltic birch laminated structural sheet"),
    _mat("carbon_fiber", "Carbon Fiber Composite", "Natural / Other", 1.55, "#232730", 0.26, 0.34, 1.0, 135.0, 600.0, 7.0, "Quasi-isotropic epoxy CFRP laminate"),
    _mat("borosilicate_glass", "Borosilicate Glass", "Natural / Other", 2.23, "#ddf4f7", 0.06, 0.08, 0.32, 64.0, 35.0, 1.14, "Low-expansion laboratory/optical glass"),
]

APPEARANCE_PRESETS: list[AppearancePreset] = [
    AppearancePreset(id="anodized_blue", name="Anodized Blue", category="Anodized", appearance=PbrAppearance(color="#2563eb", metalness=0.72, roughness=0.28, opacity=1.0)),
    AppearancePreset(id="anodized_red", name="Anodized Red", category="Anodized", appearance=PbrAppearance(color="#dc2626", metalness=0.72, roughness=0.28, opacity=1.0)),
    AppearancePreset(id="anodized_gold", name="Anodized Gold", category="Anodized", appearance=PbrAppearance(color="#d99b26", metalness=0.78, roughness=0.26, opacity=1.0)),
    AppearancePreset(id="anodized_black", name="Anodized Black", category="Anodized", appearance=PbrAppearance(color="#1f242d", metalness=0.68, roughness=0.32, opacity=1.0)),
    AppearancePreset(id="machined_silver", name="Machined Silver", category="Metal Finish", appearance=PbrAppearance(color="#dce3ec", metalness=0.80, roughness=0.22, opacity=1.0)),
    AppearancePreset(id="brushed_chrome", name="Brushed Chrome", category="Metal Finish", appearance=PbrAppearance(color="#e5eaf0", metalness=0.95, roughness=0.14, opacity=1.0)),
    AppearancePreset(id="powder_matte_slate", name="Powder-Coated Matte", category="Coating", appearance=PbrAppearance(color="#3d4654", metalness=0.08, roughness=0.78, opacity=1.0)),
    AppearancePreset(id="safety_orange", name="Safety Orange", category="Coating", appearance=PbrAppearance(color="#ea580c", metalness=0.05, roughness=0.45, opacity=1.0)),
    AppearancePreset(id="cast_housing_gray", name="Cast Housing Gray", category="Coating", appearance=PbrAppearance(color="#646d7a", metalness=0.18, roughness=0.74, opacity=1.0)),
    AppearancePreset(id="clear_acrylic", name="Clear Optical Tint", category="Transparent", appearance=PbrAppearance(color="#bae6fd", metalness=0.05, roughness=0.10, opacity=0.38)),
]


class MaterialLibrary:
    """In-memory registry of built-in engineering materials + user-created custom materials."""

    def __init__(self) -> None:
        self._builtin: dict[str, MaterialSpec] = {m.id: m for m in BUILTIN_MATERIALS}
        self._custom: dict[str, MaterialSpec] = {}

    def list_materials(self) -> list[MaterialSpec]:
        return [m.model_copy(deep=True) for m in self._builtin.values()] + [
            m.model_copy(deep=True) for m in self._custom.values()
        ]

    def list_appearance_presets(self) -> list[AppearancePreset]:
        return [p.model_copy(deep=True) for p in APPEARANCE_PRESETS]

    def get(self, material_id: str) -> MaterialSpec:
        if material_id in self._custom:
            return self._custom[material_id].model_copy(deep=True)
        if material_id in self._builtin:
            return self._builtin[material_id].model_copy(deep=True)
        return self._builtin["al_6061_t6"].model_copy(deep=True)

    def upsert_custom(self, req: CustomMaterialRequest) -> MaterialSpec:
        if req.id and req.id.strip():
            mid = req.id.strip()
        else:
            slug = re.sub(r"[^a-z0-9]+", "_", req.name.lower()).strip("_") or "material"
            mid = f"custom_{slug}"
        spec = MaterialSpec(
            id=mid,
            name=req.name.strip() or "Custom Material",
            category="Custom",
            density_g_cm3=round(float(req.density_g_cm3), 4),
            density_kg_m3=round(float(req.density_g_cm3) * 1000.0, 2),
            appearance=req.appearance.model_copy(deep=True),
            youngs_modulus_gpa=req.youngs_modulus_gpa,
            yield_strength_mpa=req.yield_strength_mpa,
            thermal_conductivity_w_mk=req.thermal_conductivity_w_mk,
            notes=req.notes,
            is_custom=True,
        )
        self._custom[mid] = spec
        return spec.model_copy(deep=True)

    def delete_custom(self, material_id: str) -> bool:
        return self._custom.pop(material_id, None) is not None


material_library = MaterialLibrary()
