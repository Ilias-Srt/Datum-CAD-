import React from 'react';
import {
  Axis3d,
  CircleDot,
  Compass,
  FileDown,
  Layers,
  Palette,
  PenTool,
  Square,
  Triangle,
} from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { buildPlaneFromFace, buildPlaneFromOrigin } from '../sketch/sketchMath';
import { buildTopologyRef, useCadStore } from '../../state/useCadStore';

export const ContextMiniToolbar: React.FC = () => {
  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeFeatureDialog = useCadStore((s) => s.activeFeatureDialog);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const miniToolbarPos = useCadStore((s) => s.miniToolbarPos);
  const part = useCadStore((s) => s.part);
  const enterSketchOnPlane = useCadStore((s) => s.enterSketchOnPlane);
  const openFeatureDialog = useCadStore((s) => s.openFeatureDialog);
  const openMaterialsModal = useCadStore((s) => s.openMaterialsModal);
  const setMiniToolbarPos = useCadStore((s) => s.setMiniToolbarPos);

  if (
    sketchMode !== 'none' ||
    activeFeatureDialog !== null ||
    !miniToolbarPos ||
    selectedEntities.length === 0 ||
    !part
  ) {
    return null;
  }

  const primary = selectedEntities[selectedEntities.length - 1];
  const ref = buildTopologyRef(part, primary);

  type Action = { label: string; icon: React.ReactNode; onClick: () => void };
  const actions: Action[] = [];

  if (primary.kind === 'face') {
    const body = part.bodies.find((b) => b.body_id === primary.bodyId);
    const face = body?.faces.find((f) => f.face_id === primary.id);
    if (face?.metadata.surface_type === 'plane') {
      actions.push(
        {
          label: 'New Sketch',
          icon: <PenTool className="h-3.5 w-3.5 text-cad-accent" />,
          onClick: () => {
            setMiniToolbarPos(null);
            enterSketchOnPlane(buildPlaneFromFace(face.metadata));
          },
        },
        {
          label: 'Offset Plane',
          icon: <Layers className="h-3.5 w-3.5 text-amber-600" />,
          onClick: () => openFeatureDialog('work_plane', { mode: 'offset', base_ref: ref, offset: 20 }),
        },
        {
          label: 'Hole',
          icon: <CircleDot className="h-3.5 w-3.5 text-emerald-600" />,
          onClick: () => openFeatureDialog('hole', { placement_mode: 'face_point', face_ref: ref }),
        },
        {
          label: 'Shell',
          icon: <Square className="h-3.5 w-3.5 text-sky-600" />,
          onClick: () => openFeatureDialog('shell', { face_refs: [ref], thickness: 2.5 }),
        },
        {
          label: 'Appearance',
          icon: <Palette className="h-3.5 w-3.5 text-purple-600" />,
          onClick: () => openMaterialsModal('appearances'),
        },
        {
          label: 'Face → DXF',
          icon: <FileDown className="h-3.5 w-3.5 text-emerald-600" />,
          onClick: () => {
            setMiniToolbarPos(null);
            window.open(cadApi.getFaceExportUrl(primary.bodyId, primary.id, 'dxf'), '_blank');
          },
        }
      );
    } else if (face?.metadata.surface_type === 'cylinder') {
      actions.push(
        {
          label: 'Work Axis',
          icon: <Axis3d className="h-3.5 w-3.5 text-amber-600" />,
          onClick: () => openFeatureDialog('work_axis', { mode: 'cylinder_face', face_ref: ref }),
        },
        {
          label: 'Draft',
          icon: <Triangle className="h-3.5 w-3.5 text-cad-accent" />,
          onClick: () => openFeatureDialog('draft', { face_refs: [ref], angle_deg: 3 }),
        },
        {
          label: 'Appearance',
          icon: <Palette className="h-3.5 w-3.5 text-purple-600" />,
          onClick: () => openMaterialsModal('appearances'),
        },
        {
          label: 'Face → DXF',
          icon: <FileDown className="h-3.5 w-3.5 text-emerald-600" />,
          onClick: () => {
            setMiniToolbarPos(null);
            window.open(cadApi.getFaceExportUrl(primary.bodyId, primary.id, 'dxf'), '_blank');
          },
        }
      );
    } else if (face) {
      actions.push({
        label: 'Appearance',
        icon: <Palette className="h-3.5 w-3.5 text-purple-600" />,
        onClick: () => openMaterialsModal('appearances'),
      });
    }
  } else if (primary.kind === 'edge') {
    const edgeRefs = selectedEntities
      .filter((e) => e.kind === 'edge')
      .map((e) => buildTopologyRef(part, e));
    const body = part.bodies.find((b) => b.body_id === primary.bodyId);
    const edge = body?.edges.find((e) => e.edge_id === primary.id);
    actions.push(
      {
        label: 'Fillet',
        icon: <Compass className="h-3.5 w-3.5 text-cad-accent" />,
        onClick: () => openFeatureDialog('fillet', { edge_refs: edgeRefs, radius: 3 }),
      },
      {
        label: 'Chamfer',
        icon: <Triangle className="h-3.5 w-3.5 text-amber-600" />,
        onClick: () => openFeatureDialog('chamfer', { edge_refs: edgeRefs, mode: 'equal', distance: 2 }),
      }
    );
    if (edge?.metadata.curve_type === 'circle' || edge?.metadata.curve_type === 'arc') {
      actions.push({
        label: 'Hole',
        icon: <CircleDot className="h-3.5 w-3.5 text-emerald-600" />,
        onClick: () =>
          openFeatureDialog('hole', { placement_mode: 'concentric_edge', edge_refs: edgeRefs }),
      });
    }
  } else if (primary.kind === 'origin' && primary.id.startsWith('PLANE_')) {
    actions.push(
      {
        label: 'New Sketch',
        icon: <PenTool className="h-3.5 w-3.5 text-cad-accent" />,
        onClick: () => {
          setMiniToolbarPos(null);
          enterSketchOnPlane(buildPlaneFromOrigin(primary.id));
        },
      },
      {
        label: 'Offset Plane',
        icon: <Layers className="h-3.5 w-3.5 text-amber-600" />,
        onClick: () => openFeatureDialog('work_plane', { mode: 'offset', base_ref: ref, offset: 25 }),
      }
    );
  } else if (primary.kind === 'work_plane') {
    const wp = part.work_planes.find((w) => w.id === primary.id);
    if (wp) {
      actions.push(
        {
          label: 'New Sketch',
          icon: <PenTool className="h-3.5 w-3.5 text-cad-accent" />,
          onClick: () => {
            setMiniToolbarPos(null);
            enterSketchOnPlane({
              plane_id: wp.id,
              name: wp.name,
              source_kind: 'workplane',
              source_id: wp.id,
              origin: wp.origin,
              normal: wp.normal,
              u_axis: wp.u_axis,
              v_axis: wp.v_axis,
            });
          },
        },
        {
          label: 'Offset Plane',
          icon: <Layers className="h-3.5 w-3.5 text-amber-600" />,
          onClick: () => openFeatureDialog('work_plane', { mode: 'offset', base_ref: ref, offset: 20 }),
        }
      );
    }
  }

  if (actions.length === 0) return null;

  const left = Math.max(16, miniToolbarPos[0] + 14);
  const top = Math.max(16, miniToolbarPos[1] - 44);

  return (
    <div
      className="pointer-events-auto absolute z-30 flex items-center gap-0.5 rounded-md border border-cad-borderStrong bg-cad-panel/96 p-1 shadow-xl backdrop-blur-md"
      style={{ left, top }}
    >
      {actions.map((act) => (
        <button
          key={act.label}
          type="button"
          onClick={act.onClick}
          className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium text-cad-text transition hover:bg-cad-accentSoft hover:text-cad-accent"
        >
          {act.icon}
          <span>{act.label}</span>
        </button>
      ))}
    </div>
  );
};
