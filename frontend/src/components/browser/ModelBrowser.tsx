import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpFromLine,
  Axis3d,
  Box,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Compass,
  Copy,
  Crosshair,
  Edit3,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Folder,
  Layers,
  LayoutGrid,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  PenTool,
  RotateCw,
  Scale,
  Sliders,
  Spline,
  Square,
  Trash2,
  Triangle,
} from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { buildPlaneFromOrigin } from '../../modes/sketch/sketchMath';
import { AssemblyBrowser } from '../../modes/assembly/AssemblyBrowser';
import { DrawingBrowser } from '../../modes/drawing/DrawingBrowser';
import { entityKey, useCadStore } from '../../state/useCadStore';
import type { OriginEntityId, PartFeatureNode } from '../../types/cad';
import type { FeatureType } from '../../types/features';

const ORIGIN_ITEMS: Array<{
  id: OriginEntityId;
  label: string;
  tag: string;
  kind: 'plane' | 'axis' | 'point';
  accent: string;
}> = [
  { id: 'PLANE_XY', label: 'XY Plane', tag: 'Z = 0', kind: 'plane', accent: 'text-blue-500' },
  { id: 'PLANE_XZ', label: 'XZ Plane', tag: 'Y = 0', kind: 'plane', accent: 'text-emerald-500' },
  { id: 'PLANE_YZ', label: 'YZ Plane', tag: 'X = 0', kind: 'plane', accent: 'text-red-500' },
  { id: 'AXIS_X', label: 'X Axis', tag: '1,0,0', kind: 'axis', accent: 'text-red-500' },
  { id: 'AXIS_Y', label: 'Y Axis', tag: '0,1,0', kind: 'axis', accent: 'text-emerald-500' },
  { id: 'AXIS_Z', label: 'Z Axis', tag: '0,0,1', kind: 'axis', accent: 'text-blue-500' },
  { id: 'ORIGIN_PT', label: 'Center Point', tag: '0,0,0', kind: 'point', accent: 'text-amber-500' },
];

function featureIcon(type: string): React.ReactNode {
  switch (type) {
    case 'extrude':
      return <ArrowUpFromLine className="h-3.5 w-3.5 text-cad-accent" />;
    case 'revolve':
      return <RotateCw className="h-3.5 w-3.5 text-cad-accent" />;
    case 'sweep':
      return <Spline className="h-3.5 w-3.5 text-cad-accent" />;
    case 'loft':
      return <Layers className="h-3.5 w-3.5 text-cad-accent" />;
    case 'fillet':
      return <Compass className="h-3.5 w-3.5 text-sky-500" />;
    case 'chamfer':
      return <Triangle className="h-3.5 w-3.5 text-amber-600" />;
    case 'shell':
      return <Square className="h-3.5 w-3.5 text-sky-600" />;
    case 'hole':
      return <CircleDot className="h-3.5 w-3.5 text-emerald-600" />;
    case 'sketch':
      return <PenTool className="h-3.5 w-3.5 text-blue-600" />;
    case 'pattern_linear':
      return <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />;
    case 'pattern_circular':
      return <RotateCw className="h-3.5 w-3.5 text-indigo-500" />;
    case 'mirror_3d':
      return <FlipHorizontal2 className="h-3.5 w-3.5 text-indigo-500" />;
    case 'combine':
      return <Copy className="h-3.5 w-3.5 text-purple-500" />;
    case 'work_plane':
      return <Layers className="h-3.5 w-3.5 text-amber-500" />;
    case 'work_axis':
      return <Axis3d className="h-3.5 w-3.5 text-amber-500" />;
    case 'work_point':
      return <Crosshair className="h-3.5 w-3.5 text-amber-500" />;
    default:
      return <Box className="h-3.5 w-3.5 text-cad-textMuted" />;
  }
}

export const ModelBrowser: React.FC = () => {
  const workspaceMode = useCadStore((s) => s.workspaceMode);
  const browserOpen = useCadStore((s) => s.browserOpen);
  const setBrowserOpen = useCadStore((s) => s.setBrowserOpen);
  const part = useCadStore((s) => s.part);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const selectEntity = useCadStore((s) => s.selectEntity);
  const setHoveredEntity = useCadStore((s) => s.setHoveredEntity);
  const setHoveredFeatureFaceIds = useCadStore((s) => s.setHoveredFeatureFaceIds);
  const showOriginPlanes = useCadStore((s) => s.showOriginPlanes);
  const toggleOriginPlanes = useCadStore((s) => s.toggleOriginPlanes);
  const showWorkGeometry = useCadStore((s) => s.showWorkGeometry);
  const toggleWorkGeometry = useCadStore((s) => s.toggleWorkGeometry);
  const bodyVisibility = useCadStore((s) => s.bodyVisibility);
  const toggleBodyVisibility = useCadStore((s) => s.toggleBodyVisibility);
  const sketchVisibility = useCadStore((s) => s.sketchVisibility);
  const toggleSketchVisibility = useCadStore((s) => s.toggleSketchVisibility);
  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const enterSketchOnPlane = useCadStore((s) => s.enterSketchOnPlane);
  const editExistingSketch = useCadStore((s) => s.editExistingSketch);
  const openFeatureDialog = useCadStore((s) => s.openFeatureDialog);
  const toggleSuppressFeatureById = useCadStore((s) => s.toggleSuppressFeatureById);
  const deleteFeatureById = useCadStore((s) => s.deleteFeatureById);
  const renameFeatureById = useCadStore((s) => s.renameFeatureById);
  const rollbackTo = useCadStore((s) => s.rollbackTo);
  const openMaterialsModal = useCadStore((s) => s.openMaterialsModal);
  const setPhysicalPropsModalOpen = useCadStore((s) => s.setPhysicalPropsModalOpen);
  const materials = useCadStore((s) => s.materials);

  const [originExpanded, setOriginExpanded] = useState(false);
  const [bodiesExpanded, setBodiesExpanded] = useState(true);
  const [workGeoExpanded, setWorkGeoExpanded] = useState(true);
  const [materialsExpanded, setMaterialsExpanded] = useState(false);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    feat: PartFeatureNode;
    index: number;
  } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  if (!browserOpen) {
    return (
      <div className="flex h-full w-9 shrink-0 flex-col items-center border-r border-cad-border bg-cad-panel py-2">
        <button
          type="button"
          onClick={() => setBrowserOpen(true)}
          title="Expand Model Browser"
          className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (workspaceMode === 'assembly') {
    return <AssemblyBrowser />;
  }
  if (workspaceMode === 'drawing') {
    return <DrawingBrowser />;
  }

  const selectedKeys = new Set(selectedEntities.map(entityKey));
  const features = part?.features ?? [];
  const rollbackIdx = part?.rollback_index ?? features.length;
  const workGeoCount =
    (part?.work_planes?.length ?? 0) +
    (part?.work_axes?.length ?? 0) +
    (part?.work_points?.length ?? 0);

  const renderEopBar = () => (
    <div
      key="eop-bar"
      className="my-1.5 flex items-center gap-1 rounded border border-cad-construction/50 bg-amber-500/10 px-1.5 py-1 text-[10px] font-semibold text-cad-construction"
      title="End-of-Part Rollback Bar — step up/down or right-click any feature -> Roll to Here"
    >
      <span className="h-2 w-2 rotate-45 border border-cad-construction bg-cad-construction/30" />
      <span className="flex-1 truncate">End of Part ({rollbackIdx}/{features.length})</span>
      <button
        type="button"
        disabled={rollbackIdx <= 0}
        onClick={() => void rollbackTo(rollbackIdx - 1)}
        title="Roll Back One Feature"
        className="rounded p-0.5 hover:bg-amber-500/20 disabled:opacity-30"
      >
        <ArrowUp className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={rollbackIdx >= features.length}
        onClick={() => void rollbackTo(rollbackIdx + 1)}
        title="Roll Forward One Feature"
        className="rounded p-0.5 hover:bg-amber-500/20 disabled:opacity-30"
      >
        <ArrowDown className="h-3 w-3" />
      </button>
    </div>
  );

  return (
    <aside className="relative flex h-full w-[262px] shrink-0 flex-col border-r border-cad-border bg-cad-panel">
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
          Model Browser
        </span>
        <button
          type="button"
          onClick={() => setBrowserOpen(false)}
          title="Collapse Model Browser"
          className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tree Content */}
      <div className="flex-1 overflow-y-auto px-1.5 py-2 text-[11.5px]">
        <div className="mb-1.5 flex items-center gap-1.5 rounded px-1.5 py-1 font-semibold text-cad-text">
          <Box className="h-3.5 w-3.5 text-cad-accent" />
          <span className="truncate">{part?.name ?? 'Bracket_6061_T6.dprt'}</span>
        </div>

        <div className="space-y-1 pl-1">
          {/* Origin Folder */}
          <div>
            <div className="flex items-center justify-between rounded px-1 py-1 hover:bg-cad-surfaceHover">
              <button
                type="button"
                onClick={() => setOriginExpanded((v) => !v)}
                className="flex flex-1 items-center gap-1 text-left font-medium text-cad-text"
              >
                {originExpanded ? (
                  <ChevronDown className="h-3 w-3 text-cad-textSubtle" />
                ) : (
                  <ChevronRight className="h-3 w-3 text-cad-textSubtle" />
                )}
                <Folder className="h-3.5 w-3.5 text-amber-500" />
                <span>Origin</span>
              </button>
              <button
                type="button"
                onClick={toggleOriginPlanes}
                title={showOriginPlanes ? 'Hide Origin Planes' : 'Show Origin Planes'}
                className="rounded p-0.5 text-cad-textSubtle hover:text-cad-text"
              >
                {showOriginPlanes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
            </div>

            {originExpanded && (
              <div className="mt-0.5 space-y-0.5 border-l border-cad-border pl-2 ml-2.5">
                {ORIGIN_ITEMS.map((item) => {
                  const key = `origin:${item.id}`;
                  const isSel = selectedKeys.has(key);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        if (sketchMode === 'picking_plane' && item.kind === 'plane') {
                          enterSketchOnPlane(buildPlaneFromOrigin(item.id));
                        } else {
                          selectEntity({ kind: 'origin', id: item.id }, e.shiftKey);
                        }
                      }}
                      onMouseEnter={() => setHoveredEntity({ kind: 'origin', id: item.id })}
                      onMouseLeave={() => setHoveredEntity(null)}
                      className={`flex w-full items-center justify-between rounded px-1.5 py-0.5 text-left transition ${
                        isSel
                          ? 'bg-cad-accentSoft font-medium text-cad-accent'
                          : 'text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        {item.kind === 'plane' && <Layers className={`h-3 w-3 ${item.accent}`} />}
                        {item.kind === 'axis' && <Minus className={`h-3 w-3 ${item.accent}`} />}
                        {item.kind === 'point' && <Crosshair className={`h-3 w-3 ${item.accent}`} />}
                        <span>{item.label}</span>
                      </span>
                      <span className="font-mono text-[9.5px] text-cad-textSubtle">{item.tag}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Solid Bodies Folder */}
          <div>
            <button
              type="button"
              onClick={() => setBodiesExpanded((v) => !v)}
              className="flex w-full items-center gap-1 rounded px-1 py-1 text-left font-medium text-cad-text hover:bg-cad-surfaceHover"
            >
              {bodiesExpanded ? (
                <ChevronDown className="h-3 w-3 text-cad-textSubtle" />
              ) : (
                <ChevronRight className="h-3 w-3 text-cad-textSubtle" />
              )}
              <Folder className="h-3.5 w-3.5 text-cad-accent" />
              <span>Solid Bodies ({part?.bodies.length ?? 0})</span>
            </button>

            {bodiesExpanded && part && (
              <div className="mt-0.5 space-y-0.5 border-l border-cad-border pl-2 ml-2.5">
                {part.bodies.map((body) => {
                  const key = `body:${body.body_id}:${body.body_id}`;
                  const isSel = selectedKeys.has(key);
                  const visible = bodyVisibility[body.body_id] !== false;
                  return (
                    <div
                      key={body.body_id}
                      onMouseEnter={() =>
                        setHoveredEntity({ kind: 'body', bodyId: body.body_id, id: body.body_id })
                      }
                      onMouseLeave={() => setHoveredEntity(null)}
                      className={`flex items-center justify-between rounded px-1.5 py-0.5 transition ${
                        isSel
                          ? 'bg-cad-accentSoft font-medium text-cad-accent'
                          : 'text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) =>
                          selectEntity(
                            { kind: 'body', bodyId: body.body_id, id: body.body_id },
                            e.shiftKey
                          )
                        }
                        className="flex flex-1 items-center gap-1.5 text-left truncate"
                      >
                        <Box className="h-3 w-3 shrink-0 text-cad-accent" />
                        <span className="truncate">{body.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleBodyVisibility(body.body_id)}
                        className="rounded p-0.5 text-cad-textSubtle hover:text-cad-text"
                      >
                        {visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Work Geometry Folder */}
          {workGeoCount > 0 && (
            <div>
              <div className="flex items-center justify-between rounded px-1 py-1 hover:bg-cad-surfaceHover">
                <button
                  type="button"
                  onClick={() => setWorkGeoExpanded((v) => !v)}
                  className="flex flex-1 items-center gap-1 text-left font-medium text-cad-text"
                >
                  {workGeoExpanded ? (
                    <ChevronDown className="h-3 w-3 text-cad-textSubtle" />
                  ) : (
                    <ChevronRight className="h-3 w-3 text-cad-textSubtle" />
                  )}
                  <Folder className="h-3.5 w-3.5 text-amber-500" />
                  <span>Work Geometry ({workGeoCount})</span>
                </button>
                <button
                  type="button"
                  onClick={toggleWorkGeometry}
                  className="rounded p-0.5 text-cad-textSubtle hover:text-cad-text"
                >
                  {showWorkGeometry ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
              </div>
              {workGeoExpanded && part && (
                <div className="mt-0.5 space-y-0.5 border-l border-cad-border pl-2 ml-2.5">
                  {part.work_planes.map((wp) => (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={(e) => selectEntity({ kind: 'work_plane', id: wp.id }, e.shiftKey)}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
                    >
                      <Layers className="h-3 w-3 text-amber-500" />
                      <span className="truncate">{wp.name}</span>
                    </button>
                  ))}
                  {part.work_axes.map((wa) => (
                    <button
                      key={wa.id}
                      type="button"
                      onClick={(e) => selectEntity({ kind: 'work_axis', id: wa.id }, e.shiftKey)}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
                    >
                      <Axis3d className="h-3 w-3 text-amber-500" />
                      <span className="truncate">{wa.name}</span>
                    </button>
                  ))}
                  {part.work_points.map((wpt) => (
                    <button
                      key={wpt.id}
                      type="button"
                      onClick={(e) => selectEntity({ kind: 'work_point', id: wpt.id }, e.shiftKey)}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
                    >
                      <Crosshair className="h-3 w-3 text-amber-500" />
                      <span className="truncate">{wpt.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Materials & iProperties Folder */}
          <div>
            <button
              type="button"
              onClick={() => setMaterialsExpanded((v) => !v)}
              className="flex w-full items-center gap-1 rounded px-1 py-1 text-left font-medium text-cad-text hover:bg-cad-surfaceHover"
            >
              {materialsExpanded ? (
                <ChevronDown className="h-3 w-3 text-cad-textSubtle" />
              ) : (
                <ChevronRight className="h-3 w-3 text-cad-textSubtle" />
              )}
              <Sliders className="h-3.5 w-3.5 text-cad-textMuted" />
              <span>Material &amp; Physical</span>
            </button>
            {materialsExpanded && (
              <div className="mt-0.5 space-y-0.5 border-l border-cad-border pl-2 ml-2.5">
                <button
                  type="button"
                  onClick={() => openMaterialsModal('materials')}
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
                  title="Click to change Part Material or Appearance"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Palette className="h-3 w-3 text-cad-accent shrink-0" />
                    <span className="truncate">{part?.material ?? 'Aluminum 6061-T6'}</span>
                  </span>
                  <span className="font-mono text-[9.5px] text-cad-textSubtle">
                    {(materials.find((m) => m.id === part?.material_id)?.density_g_cm3 ?? 2.7).toFixed(2)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPhysicalPropsModalOpen(true)}
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-cad-textMuted transition hover:bg-cad-surfaceHover hover:text-cad-accent"
                  title="Open Physical Properties (Mass, CoM, Moments of Inertia)"
                >
                  <span className="flex items-center gap-1.5">
                    <Scale className="h-3 w-3 text-emerald-600 shrink-0" />
                    <span>iProperties</span>
                  </span>
                  <span className="font-mono-num text-[9.5px] font-semibold text-cad-text">
                    {part?.physical_properties ? `${part.physical_properties.mass_g.toFixed(1)} g` : '—'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="my-2 border-t border-cad-border" />

          {/* Parametric Feature Tree with Rollback Bar + Right-Click Context Menu */}
          <div className="flex items-center justify-between px-1 pb-0.5">
            <span className="text-[9.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
              Feature History
            </span>
            <span className="text-[9px] text-cad-textSubtle">Right-click for actions</span>
          </div>

          <div className="space-y-0.5">
            {rollbackIdx === 0 && renderEopBar()}
            {features.map((feat, idx) => {
              const isSketch = feat.feature_type === 'sketch';
              const isActiveEditing = isSketch && activeSketch?.id === feat.id;
              const isRolledBack = idx >= rollbackIdx;
              const isSkVisible = sketchVisibility[feat.id] !== false;
              const hasErr = feat.status === 'error' || feat.status === 'warning';

              return (
                <React.Fragment key={feat.id}>
                  <div
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ x: e.clientX, y: e.clientY, feat, index: idx });
                    }}
                    onDoubleClick={() => {
                      if (isSketch) {
                        editExistingSketch(feat.id);
                      } else {
                        openFeatureDialog(feat.feature_type as FeatureType, undefined, {
                          id: feat.id,
                          name: feat.name,
                          params: feat.params ?? {},
                        });
                      }
                    }}
                    onMouseEnter={() => {
                      if (!isSketch && feat.face_ids.length > 0) setHoveredFeatureFaceIds(feat.face_ids);
                    }}
                    onMouseLeave={() => setHoveredFeatureFaceIds([])}
                    title={
                      hasErr
                        ? `Error: ${feat.error_message}`
                        : 'Double-click to edit · Right-click for Suppress / Rename / Roll to Here / Delete'
                    }
                    className={`group flex items-start justify-between rounded px-1.5 py-1 transition cursor-pointer ${
                      isActiveEditing
                        ? 'bg-cad-accentSoft ring-1 ring-cad-accent/40'
                        : 'hover:bg-cad-surfaceHover'
                    } ${isRolledBack || feat.suppressed ? 'opacity-45' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-medium text-cad-text group-hover:text-cad-accent">
                        {featureIcon(feat.feature_type)}
                        {renamingId === feat.id ? (
                          <input
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => {
                              void renameFeatureById(feat.id, renameDraft);
                              setRenamingId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                void renameFeatureById(feat.id, renameDraft);
                                setRenamingId(null);
                              } else if (e.key === 'Escape') {
                                setRenamingId(null);
                              }
                            }}
                            className="w-full rounded border border-cad-accent bg-cad-panel px-1 py-0 text-[11px] text-cad-text outline-none"
                          />
                        ) : (
                          <span className={`truncate ${feat.suppressed ? 'line-through italic' : ''}`}>
                            {feat.name}
                          </span>
                        )}
                        {hasErr && (
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-red-500"
                            aria-label={feat.error_message}
                          />
                        )}
                      </div>
                      <div className="pl-5 font-mono text-[9.5px] text-cad-textSubtle truncate">
                        {hasErr ? (
                          <span className="text-red-500">{feat.error_message}</span>
                        ) : (
                          feat.summary
                        )}
                      </div>
                    </div>

                    {isSketch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSketchVisibility(feat.id);
                        }}
                        title={isSkVisible ? 'Hide Sketch' : 'Show Sketch'}
                        className="rounded p-0.5 text-cad-textSubtle opacity-70 hover:text-cad-text group-hover:opacity-100"
                      >
                        {isSkVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      </button>
                    )}
                  </div>

                  {rollbackIdx === idx + 1 && renderEopBar()}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Feature Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="fixed z-50 w-44 rounded-md border border-cad-borderStrong bg-cad-panel py-1 text-[11.5px] shadow-xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const f = contextMenu.feat;
              setContextMenu(null);
              if (f.feature_type === 'sketch') {
                editExistingSketch(f.id);
              } else {
                openFeatureDialog(f.feature_type as FeatureType, undefined, {
                  id: f.id,
                  name: f.name,
                  params: f.params ?? {},
                });
              }
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-accentSoft hover:text-cad-accent"
          >
            <Edit3 className="h-3.5 w-3.5" />
            {contextMenu.feat.feature_type === 'sketch' ? 'Edit Sketch' : 'Edit Feature'}
          </button>
          <button
            type="button"
            onClick={() => {
              const fid = contextMenu.feat.id;
              setContextMenu(null);
              void toggleSuppressFeatureById(fid);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            {contextMenu.feat.suppressed ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {contextMenu.feat.suppressed ? 'Unsuppress' : 'Suppress'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRenamingId(contextMenu.feat.id);
              setRenameDraft(contextMenu.feat.name);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <PenTool className="h-3.5 w-3.5" />
            Rename
          </button>
          <button
            type="button"
            onClick={() => {
              const targetIdx = contextMenu.index + 1;
              setContextMenu(null);
              void rollbackTo(targetIdx);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-amber-600 hover:bg-amber-500/10"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            Roll to Here
          </button>
          {contextMenu.feat.feature_type === 'sketch' && (
            <>
              <div className="my-1 border-t border-cad-border" />
              <button
                type="button"
                onClick={() => {
                  const fid = contextMenu.feat.id;
                  setContextMenu(null);
                  window.open(cadApi.getSketchExportUrl(fid, 'dxf'), '_blank');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
              >
                <Copy className="h-3.5 w-3.5" />
                Export Sketch DXF
              </button>
              <button
                type="button"
                onClick={() => {
                  const fid = contextMenu.feat.id;
                  setContextMenu(null);
                  window.open(cadApi.getSketchExportUrl(fid, 'svg'), '_blank');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
              >
                <Copy className="h-3.5 w-3.5" />
                Export Sketch SVG
              </button>
            </>
          )}
          <div className="my-1 border-t border-cad-border" />
          <button
            type="button"
            onClick={() => {
              const fid = contextMenu.feat.id;
              setContextMenu(null);
              void deleteFeatureById(fid);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      )}
    </aside>
  );
};
