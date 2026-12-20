import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Eye, Layers, Trash2, X } from 'lucide-react';
import { formatLengthValue } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';
import type {
  ConstraintType,
  PointRef,
  SketchConstraint,
  SketchEntity,
  SnapResult,
} from '../../types/sketch';
import {
  getSketchBridge,
  subscribeSketchProjection,
} from '../../viewport/sketchPlaneBridge';
import {
  buildPlaneFromOrigin,
  circumcircleFrom3Points,
  CONSTRAINT_GLYPH,
  createArcFrom3Points,
  createCenterRectangle,
  createRect3Point,
  createRectFromCorners,
  createRegularPolygon,
  createStraightSlot,
  extendEntityAtClick,
  filletTwoLines2D,
  findHitEntity,
  findSnapPoint,
  getArcEndpoints,
  getPointRefCoords,
  isDimensionConstraint,
  mirrorEntitiesAcrossLine,
  nextSketchId,
  offsetSelectedEntities,
  sampleEntityPolyline,
  trimEntityAtClick,
  type Vec2,
} from './sketchMath';

interface DraftPoint {
  pt: Vec2;
  ref?: PointRef;
}

interface DimPickTarget {
  kind: 'point' | 'entity';
  pointRef?: PointRef;
  entityId?: string;
}

export const SketchOverlay: React.FC = () => {
  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const sketchTool = useCadStore((s) => s.sketchTool);
  const sketchToolOptions = useCadStore((s) => s.sketchToolOptions);
  const sketchGridSnap = useCadStore((s) => s.sketchGridSnap);
  const sketchPeek3D = useCadStore((s) => s.sketchPeek3D);
  const sketchSelectedEntityIds = useCadStore((s) => s.sketchSelectedEntityIds);
  const sketchHoveredEntityId = useCadStore((s) => s.sketchHoveredEntityId);
  const sketchEditingConstraintId = useCadStore((s) => s.sketchEditingConstraintId);
  const theme = useCadStore((s) => s.theme);
  const units = useCadStore((s) => s.units);

  const enterSketchOnPlane = useCadStore((s) => s.enterSketchOnPlane);
  const cancelSketchPlanePick = useCadStore((s) => s.cancelSketchPlanePick);
  const setSketchTool = useCadStore((s) => s.setSketchTool);
  const setSketchSelection = useCadStore((s) => s.setSketchSelection);
  const toggleSketchEntitySelection = useCadStore((s) => s.toggleSketchEntitySelection);
  const setSketchHoveredEntityId = useCadStore((s) => s.setSketchHoveredEntityId);
  const setSketchEditingConstraintId = useCadStore((s) => s.setSketchEditingConstraintId);
  const mutateActiveSketch = useCadStore((s) => s.mutateActiveSketch);
  const updateDimensionConstraint = useCadStore((s) => s.updateDimensionConstraint);
  const deleteConstraintById = useCadStore((s) => s.deleteConstraintById);
  const toggleConstructionOnSelection = useCadStore((s) => s.toggleConstructionOnSelection);
  const deleteSelectedSketchEntities = useCadStore((s) => s.deleteSelectedSketchEntities);
  const lookAtSketchPlane = useCadStore((s) => s.lookAtSketchPlane);
  const showToast = useCadStore((s) => s.showToast);

  // Force SVG re-projection on every Three.js camera pan/zoom/orbit tick
  const [, setProjTick] = useState(0);
  useEffect(() => {
    return subscribeSketchProjection(() => setProjTick((t) => (t + 1) % 1000000));
  }, []);

  const [draftPoints, setDraftPoints] = useState<DraftPoint[]>([]);
  const [cursorSnap, setCursorSnap] = useState<SnapResult | null>(null);
  const [dimFirstPick, setDimFirstPick] = useState<DimPickTarget | null>(null);
  const [filletFirstLineId, setFilletFirstLineId] = useState<string | null>(null);
  const [tangentAnchor, setTangentAnchor] = useState<{ lineId: string; end: 'start' | 'end'; pt: Vec2; dir: Vec2 } | null>(null);
  const [dimInputValue, setDimInputValue] = useState('');

  // Dragging an entity / endpoint in Select mode
  const dragStateRef = useRef<{
    entityId: string;
    handle: 'start' | 'end' | 'center' | 'body';
    lastUv: Vec2;
    moved: boolean;
  } | null>(null);

  // Reset transient drawing states when tool or sketch changes
  useEffect(() => {
    setDraftPoints([]);
    setDimFirstPick(null);
    setFilletFirstLineId(null);
    setTangentAnchor(null);
  }, [sketchTool, activeSketch?.id, sketchMode]);

  // Sync dimension editor input text when a dimension constraint opens for editing
  useEffect(() => {
    if (!sketchEditingConstraintId || !activeSketch) return;
    const c = activeSketch.constraints.find((con) => con.id === sketchEditingConstraintId);
    if (!c) return;
    setDimInputValue(c.expression && c.expression.trim() ? c.expression : c.value != null ? String(Number(c.value.toFixed(3))) : '');
  }, [sketchEditingConstraintId, activeSketch]);

  // Sketch Mode keyboard shortcuts (X, D, L, R, C, T, Enter, Delete, Esc)
  useEffect(() => {
    if (sketchMode !== 'editing') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const key = ev.key.toLowerCase();
      if (key === 'x') {
        ev.preventDefault();
        void toggleConstructionOnSelection();
      } else if (key === 'd') {
        ev.preventDefault();
        setSketchTool('dimension');
      } else if (key === 'l') {
        ev.preventDefault();
        setSketchTool('line');
      } else if (key === 'r') {
        ev.preventDefault();
        setSketchTool('rect_2pt');
      } else if (key === 'c') {
        ev.preventDefault();
        setSketchTool('circle_center');
      } else if (key === 't') {
        ev.preventDefault();
        setSketchTool('trim');
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        void deleteSelectedSketchEntities();
      } else if (ev.key === 'Enter' && sketchTool === 'spline' && draftPoints.length >= 2) {
        ev.preventDefault();
        const pts = draftPoints.map((d) => d.pt);
        setDraftPoints([]);
        void mutateActiveSketch((doc) => ({
          entities: [
            ...doc.entities,
            { id: nextSketchId('SP'), type: 'spline', construction: false, projected: false, fixed: false, points: pts },
          ],
          constraints: doc.constraints,
        }));
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        if (sketchTool === 'spline' && draftPoints.length >= 2) {
          const pts = draftPoints.map((d) => d.pt);
          setDraftPoints([]);
          void mutateActiveSketch((doc) => ({
            entities: [
              ...doc.entities,
              { id: nextSketchId('SP'), type: 'spline', construction: false, projected: false, fixed: false, points: pts },
            ],
            constraints: doc.constraints,
          }));
        } else if (draftPoints.length > 0 || dimFirstPick || filletFirstLineId || tangentAnchor) {
          setDraftPoints([]);
          setDimFirstPick(null);
          setFilletFirstLineId(null);
          setTangentAnchor(null);
        } else if (sketchEditingConstraintId) {
          setSketchEditingConstraintId(null);
        } else if (sketchTool !== 'select') {
          setSketchTool('select');
        } else {
          setSketchSelection([]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sketchMode,
    sketchTool,
    draftPoints,
    dimFirstPick,
    filletFirstLineId,
    tangentAnchor,
    sketchEditingConstraintId,
    toggleConstructionOnSelection,
    deleteSelectedSketchEntities,
    setSketchTool,
    setSketchSelection,
    setSketchEditingConstraintId,
    mutateActiveSketch,
  ]);

  const bridge = getSketchBridge();
  const pxPerMm = bridge?.getPixelsPerMm() ?? 4;
  const adaptiveGridStep = useMemo(() => {
    if (pxPerMm > 14) return 1;
    if (pxPerMm > 6) return 2;
    if (pxPerMm > 2.5) return 5;
    return 10;
  }, [pxPerMm]);

  // Plane picking prompt overlay
  if (sketchMode === 'picking_plane') {
    return (
      <div className="pointer-events-none absolute inset-x-0 top-3.5 z-30 flex justify-center px-4">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-cad-accent/50 bg-cad-panel/95 px-3.5 py-2 shadow-lg backdrop-blur-sm">
          <Layers className="h-4 w-4 text-cad-accent" />
          <span className="text-[12px] font-medium text-cad-text">
            Select an Origin Plane or any <strong>planar 3D face</strong> to start a 2D Sketch:
          </span>
          <div className="flex items-center gap-1">
            {(['PLANE_XY', 'PLANE_XZ', 'PLANE_YZ'] as const).map((pid) => (
              <button
                key={pid}
                type="button"
                onClick={() => enterSketchOnPlane(buildPlaneFromOrigin(pid))}
                className="rounded border border-cad-border bg-cad-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-cad-text transition hover:border-cad-accent hover:bg-cad-accentSoft hover:text-cad-accent"
              >
                {pid.replace('PLANE_', '')}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={cancelSketchPlanePick}
            className="ml-1 rounded p-1 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
            title="Cancel (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (sketchMode !== 'editing' || !activeSketch || !bridge) return null;

  const toScreen = (u: number, v: number): Vec2 => bridge.planeToScreen(u, v) ?? [-9999, -9999];
  const snapTolMm = Math.max(10 / Math.max(pxPerMm, 0.5), 0.7);
  const hitTolMm = Math.max(8 / Math.max(pxPerMm, 0.5), 0.6);

  const forwardEventToCanvas = (ev: React.PointerEvent | React.WheelEvent) => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    if (ev.type === 'wheel') {
      const we = ev.nativeEvent as WheelEvent;
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: we.deltaY,
          deltaX: we.deltaX,
          clientX: we.clientX,
          clientY: we.clientY,
          ctrlKey: we.ctrlKey,
          shiftKey: we.shiftKey,
          bubbles: true,
          cancelable: true,
        })
      );
    } else {
      const pe = ev.nativeEvent as PointerEvent;
      canvas.dispatchEvent(
        new PointerEvent(ev.type, {
          pointerId: pe.pointerId,
          button: pe.button,
          buttons: pe.buttons,
          clientX: pe.clientX,
          clientY: pe.clientY,
          shiftKey: pe.shiftKey,
          altKey: pe.altKey,
          ctrlKey: pe.ctrlKey,
          bubbles: true,
        })
      );
    }
  };

  const getSnappedCursor = (clientX: number, clientY: number, disableSnap: boolean): SnapResult | null => {
    const uv = bridge.screenToPlane(clientX, clientY);
    if (!uv) return null;
    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1].pt : null;
    return findSnapPoint(
      uv[0],
      uv[1],
      activeSketch.entities,
      snapTolMm,
      adaptiveGridStep,
      sketchGridSnap,
      disableSnap,
      anchor
    );
  };

  const addDimensionAndEdit = async (constraint: SketchConstraint) => {
    await mutateActiveSketch((doc) => ({
      entities: doc.entities,
      constraints: [...doc.constraints, constraint],
    }));
    setSketchEditingConstraintId(constraint.id);
  };

  const handleSvgPointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.buttons === 2 || ev.buttons === 4 || ev.buttons === 6) {
      forwardEventToCanvas(ev);
      return;
    }

    const snap = getSnappedCursor(ev.clientX, ev.clientY, ev.ctrlKey);
    setCursorSnap(snap);

    if (snap) {
      useCadStore.getState().setCursorCoords([snap.u, snap.v, 0]);
    }

    // Handle active dragging in Select mode
    const drag = dragStateRef.current;
    if (drag && snap && ev.buttons === 1) {
      const du = snap.u - drag.lastUv[0];
      const dv = snap.v - drag.lastUv[1];
      if (Math.hypot(du, dv) > 0.05) {
        drag.moved = true;
        drag.lastUv = [snap.u, snap.v];
        useCadStore.setState((s) => {
          if (!s.activeSketch) return s;
          const nextEnts = s.activeSketch.entities.map((e) => {
            if (e.id !== drag.entityId || e.projected || e.fixed) return e;
            if (e.type === 'line') {
              if (drag.handle === 'start') return { ...e, x1: snap.u, y1: snap.v };
              if (drag.handle === 'end') return { ...e, x2: snap.u, y2: snap.v };
              return { ...e, x1: (e.x1 ?? 0) + du, y1: (e.y1 ?? 0) + dv, x2: (e.x2 ?? 0) + du, y2: (e.y2 ?? 0) + dv };
            }
            if (e.type === 'circle' || e.type === 'arc') {
              return { ...e, cx: (e.cx ?? 0) + du, cy: (e.cy ?? 0) + dv };
            }
            if (e.type === 'point') {
              return { ...e, x: snap.u, y: snap.v };
            }
            return e;
          });
          return { activeSketch: { ...s.activeSketch, entities: nextEnts } };
        });
      }
      return;
    }

    if (snap) {
      const hit = findHitEntity([snap.u, snap.v], activeSketch.entities, hitTolMm);
      if (hit?.id !== sketchHoveredEntityId) {
        setSketchHoveredEntityId(hit?.id ?? null);
      }
    }
  };

  const handleSvgPointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    // Middle or Right mouse button -> pan camera (or end line chain on right click)
    if (ev.button === 1 || ev.button === 2) {
      if (ev.button === 2 && draftPoints.length > 0) {
        if (sketchTool === 'spline' && draftPoints.length >= 2) {
          const pts = draftPoints.map((d) => d.pt);
          void mutateActiveSketch((doc) => ({
            entities: [
              ...doc.entities,
              { id: nextSketchId('SP'), type: 'spline', construction: false, projected: false, fixed: false, points: pts },
            ],
            constraints: doc.constraints,
          }));
        }
        setDraftPoints([]);
        return;
      }
      forwardEventToCanvas(ev);
      return;
    }

    if (ev.button !== 0) return;

    const snap = getSnappedCursor(ev.clientX, ev.clientY, ev.ctrlKey);
    if (!snap) return;
    const pt: Vec2 = [snap.u, snap.v];
    const hitEnt = findHitEntity(pt, activeSketch.entities, hitTolMm);

    // -----------------------------------------------------------------------
    // SELECT TOOL (with endpoint/entity dragging)
    // -----------------------------------------------------------------------
    if (sketchTool === 'select') {
      if (snap.pointRef && snap.pointRef.entity_id !== 'ORIGIN') {
        const ref = snap.pointRef;
        if (ev.shiftKey) {
          const prevRefs = useCadStore.getState().sketchSelectedPointRefs;
          setSketchSelection(sketchSelectedEntityIds, [...prevRefs, ref]);
        } else {
          toggleSketchEntitySelection(ref.entity_id, false);
          useCadStore.setState({ sketchSelectedPointRefs: [ref] });
          dragStateRef.current = {
            entityId: ref.entity_id,
            handle: ref.point_type === 'start' || ref.point_type === 'end' || ref.point_type === 'center' ? ref.point_type : 'body',
            lastUv: pt,
            moved: false,
          };
        }
        return;
      }
      if (hitEnt) {
        toggleSketchEntitySelection(hitEnt.id, ev.shiftKey);
        if (!ev.shiftKey) {
          dragStateRef.current = { entityId: hitEnt.id, handle: 'body', lastUv: pt, moved: false };
        }
      } else if (!ev.shiftKey) {
        setSketchSelection([], []);
        setSketchEditingConstraintId(null);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // LINE & CENTERLINE (auto-chain + auto H/V/Coincident inference!)
    // -----------------------------------------------------------------------
    if (sketchTool === 'line' || sketchTool === 'centerline') {
      const isConst = sketchTool === 'centerline';
      if (draftPoints.length === 0) {
        setDraftPoints([{ pt, ref: snap.pointRef }]);
        return;
      }
      const prev = draftPoints[draftPoints.length - 1];
      if (Math.hypot(pt[0] - prev.pt[0], pt[1] - prev.pt[1]) < 0.25) return;

      const lineId = nextSketchId('L');
      const newLine: SketchEntity = {
        id: lineId,
        type: 'line',
        construction: isConst,
        projected: false,
        fixed: false,
        x1: prev.pt[0],
        y1: prev.pt[1],
        x2: pt[0],
        y2: pt[1],
      };

      const autoCons: SketchConstraint[] = [];
      if (prev.ref) {
        autoCons.push({
          id: nextSketchId('C'),
          type: 'coincident',
          entity_ids: [],
          point_refs: [{ entity_id: lineId, point_type: 'start' }, prev.ref],
          driving: true,
        });
      }
      if (snap.pointRef) {
        autoCons.push({
          id: nextSketchId('C'),
          type: 'coincident',
          entity_ids: [],
          point_refs: [{ entity_id: lineId, point_type: 'end' }, snap.pointRef],
          driving: true,
        });
      }
      if (snap.inferredConstraint === 'horizontal') {
        autoCons.push({ id: nextSketchId('C'), type: 'horizontal', entity_ids: [lineId], point_refs: [], driving: true });
      } else if (snap.inferredConstraint === 'vertical') {
        autoCons.push({ id: nextSketchId('C'), type: 'vertical', entity_ids: [lineId], point_refs: [], driving: true });
      }

      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, newLine],
        constraints: [...doc.constraints, ...autoCons],
      }));

      // If closed back onto an existing endpoint, finish chain cleanly; otherwise continue chaining
      if (snap.pointRef && snap.kind !== 'grid') {
        setDraftPoints([]);
      } else {
        setDraftPoints([{ pt, ref: { entity_id: lineId, point_type: 'end' } }]);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // RECTANGLES (2-Pt, Center, 3-Pt)
    // -----------------------------------------------------------------------
    if (sketchTool === 'rect_2pt' || sketchTool === 'rect_center') {
      if (draftPoints.length === 0) {
        setDraftPoints([{ pt, ref: snap.pointRef }]);
        return;
      }
      const p1 = draftPoints[0];
      if (Math.hypot(pt[0] - p1.pt[0], pt[1] - p1.pt[1]) < 0.5) return;
      const built =
        sketchTool === 'rect_2pt'
          ? createRectFromCorners(p1.pt, pt, false, p1.ref)
          : createCenterRectangle(p1.pt, pt, false, p1.ref);
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...built.entities],
        constraints: [...doc.constraints, ...built.constraints],
      }));
      return;
    }

    if (sketchTool === 'rect_3pt') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
        return;
      }
      const built = createRect3Point(draftPoints[0].pt, draftPoints[1].pt, pt, false);
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...built.entities],
        constraints: [...doc.constraints, ...built.constraints],
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // CIRCLES (Center-Radius, 3-Point)
    // -----------------------------------------------------------------------
    if (sketchTool === 'circle_center') {
      if (draftPoints.length === 0) {
        setDraftPoints([{ pt, ref: snap.pointRef }]);
        return;
      }
      const c = draftPoints[0];
      const r = Math.hypot(pt[0] - c.pt[0], pt[1] - c.pt[1]);
      if (r < 0.3) return;
      const cid = nextSketchId('CI');
      const circle: SketchEntity = {
        id: cid,
        type: 'circle',
        construction: false,
        projected: false,
        fixed: false,
        cx: c.pt[0],
        cy: c.pt[1],
        r,
      };
      const cons: SketchConstraint[] = [];
      if (c.ref) {
        cons.push({
          id: nextSketchId('C'),
          type: 'coincident',
          entity_ids: [],
          point_refs: [{ entity_id: cid, point_type: 'center' }, c.ref],
          driving: true,
        });
      }
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, circle],
        constraints: [...doc.constraints, ...cons],
      }));
      return;
    }

    if (sketchTool === 'circle_3pt') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
        return;
      }
      const cc = circumcircleFrom3Points(draftPoints[0].pt, draftPoints[1].pt, pt);
      setDraftPoints([]);
      if (!cc) {
        showToast('Points are collinear — cannot construct 3-point circle.');
        return;
      }
      void mutateActiveSketch((doc) => ({
        entities: [
          ...doc.entities,
          { id: nextSketchId('CI'), type: 'circle', construction: false, projected: false, fixed: false, cx: cc.cx, cy: cc.cy, r: cc.r },
        ],
        constraints: doc.constraints,
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // ARCS (3-Point, Center-Start-End, Tangent Arc)
    // -----------------------------------------------------------------------
    if (sketchTool === 'arc_3pt') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
        return;
      }
      const arc = createArcFrom3Points(draftPoints[0].pt, draftPoints[1].pt, pt, false);
      setDraftPoints([]);
      if (!arc) {
        showToast('Points are collinear — pick a point off the chord.');
        return;
      }
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, arc],
        constraints: doc.constraints,
      }));
      return;
    }

    if (sketchTool === 'arc_center') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
        return;
      }
      const center = draftPoints[0].pt;
      const start = draftPoints[1].pt;
      const r = Math.hypot(start[0] - center[0], start[1] - center[1]);
      if (r < 0.3) return;
      const a1 = Math.atan2(start[1] - center[1], start[0] - center[0]);
      let a2 = Math.atan2(pt[1] - center[1], pt[0] - center[0]);
      if (a2 <= a1) a2 += Math.PI * 2;
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [
          ...doc.entities,
          { id: nextSketchId('A'), type: 'arc', construction: false, projected: false, fixed: false, cx: center[0], cy: center[1], r, start_angle: a1, end_angle: a2 },
        ],
        constraints: doc.constraints,
      }));
      return;
    }

    if (sketchTool === 'arc_tangent') {
      if (!tangentAnchor) {
        if (snap.pointRef && (snap.pointRef.point_type === 'start' || snap.pointRef.point_type === 'end')) {
          const line = activeSketch.entities.find((e) => e.id === snap.pointRef!.entity_id && e.type === 'line');
          if (line) {
            const isEnd = snap.pointRef.point_type === 'end';
            const anchorPt: Vec2 = isEnd ? [line.x2 ?? 0, line.y2 ?? 0] : [line.x1 ?? 0, line.y1 ?? 0];
            const rawDx = (line.x2 ?? 0) - (line.x1 ?? 0);
            const rawDy = (line.y2 ?? 0) - (line.y1 ?? 0);
            const l = Math.hypot(rawDx, rawDy) || 1;
            const dir: Vec2 = isEnd ? [rawDx / l, rawDy / l] : [-rawDx / l, -rawDy / l];
            setTangentAnchor({ lineId: line.id, end: snap.pointRef.point_type, pt: anchorPt, dir });
            return;
          }
        }
        showToast('Tangent Arc: Click an endpoint of an existing line first.');
        return;
      }
      // Compute unique circle tangent to tangentAnchor.dir at tangentAnchor.pt passing through pt
      const vx = pt[0] - tangentAnchor.pt[0];
      const vy = pt[1] - tangentAnchor.pt[1];
      const nx = -tangentAnchor.dir[1];
      const ny = tangentAnchor.dir[0];
      const denom = 2 * (vx * nx + vy * ny);
      if (Math.abs(denom) < 1e-4) {
        showToast('Destination lies along the line — move off-axis for a tangent arc.');
        return;
      }
      const signedR = (vx * vx + vy * vy) / denom;
      const cx = tangentAnchor.pt[0] + nx * signedR;
      const cy = tangentAnchor.pt[1] + ny * signedR;
      const r = Math.abs(signedR);
      const aStart = Math.atan2(tangentAnchor.pt[1] - cy, tangentAnchor.pt[0] - cx);
      const aEnd = Math.atan2(pt[1] - cy, pt[0] - cx);
      const ccwDelta = (a: number, b: number) => ((b - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const arcId = nextSketchId('A');
      let start_angle: number;
      let end_angle: number;
      let arcAttachEnd: 'start' | 'end';
      if (signedR > 0) {
        start_angle = aStart;
        end_angle = aStart + ccwDelta(aStart, aEnd);
        arcAttachEnd = 'start';
      } else {
        start_angle = aEnd;
        end_angle = aEnd + ccwDelta(aEnd, aStart);
        arcAttachEnd = 'end';
      }
      const arc: SketchEntity = {
        id: arcId,
        type: 'arc',
        construction: false,
        projected: false,
        fixed: false,
        cx,
        cy,
        r,
        start_angle,
        end_angle,
      };
      const anchorCopy = tangentAnchor;
      setTangentAnchor(null);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, arc],
        constraints: [
          ...doc.constraints,
          {
            id: nextSketchId('C'),
            type: 'coincident',
            entity_ids: [],
            point_refs: [
              { entity_id: anchorCopy.lineId, point_type: anchorCopy.end },
              { entity_id: arcId, point_type: arcAttachEnd },
            ],
            driving: true,
          },
          { id: nextSketchId('C'), type: 'tangent', entity_ids: [anchorCopy.lineId, arcId], point_refs: [], driving: true },
        ],
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // STRAIGHT SLOT (Center1 -> Center2 -> Width/Radius)
    // -----------------------------------------------------------------------
    if (sketchTool === 'slot') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
        return;
      }
      const c1 = draftPoints[0].pt;
      const c2 = draftPoints[1].pt;
      const dx = c2[0] - c1[0];
      const dy = c2[1] - c1[1];
      const len = Math.hypot(dx, dy) || 1;
      const perpDist = Math.abs((dy * (pt[0] - c1[0]) - dx * (pt[1] - c1[1])) / len);
      const built = createStraightSlot(c1, c2, Math.max(perpDist, 2), false);
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...built.entities],
        constraints: [...doc.constraints, ...built.constraints],
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // REGULAR POLYGON (N = 3..64, Inscribed / Circumscribed)
    // -----------------------------------------------------------------------
    if (sketchTool === 'polygon') {
      if (draftPoints.length === 0) {
        setDraftPoints([{ pt, ref: snap.pointRef }]);
        return;
      }
      const built = createRegularPolygon(
        draftPoints[0].pt,
        pt,
        sketchToolOptions.polygonSides,
        sketchToolOptions.polygonInscribed,
        false
      );
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [...doc.entities, ...built.entities],
        constraints: [...doc.constraints, ...built.constraints],
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // CUBIC B-SPLINE
    // -----------------------------------------------------------------------
    if (sketchTool === 'spline') {
      setDraftPoints([...draftPoints, { pt, ref: snap.pointRef }]);
      return;
    }

    // -----------------------------------------------------------------------
    // POINT
    // -----------------------------------------------------------------------
    if (sketchTool === 'point') {
      void mutateActiveSketch((doc) => ({
        entities: [
          ...doc.entities,
          { id: nextSketchId('P'), type: 'point', construction: false, projected: false, fixed: false, x: pt[0], y: pt[1] },
        ],
        constraints: doc.constraints,
      }));
      return;
    }

    // -----------------------------------------------------------------------
    // DRIVING DIMENSION TOOL (D)
    // -----------------------------------------------------------------------
    if (sketchTool === 'dimension') {
      // Single-click dimension on a circle or arc (unless already started point-pair)
      if (!dimFirstPick && !snap.pointRef && hitEnt) {
        if (hitEnt.type === 'circle') {
          void addDimensionAndEdit({
            id: nextSketchId('D'),
            type: 'diameter',
            entity_ids: [hitEnt.id],
            point_refs: [],
            value: Number(((hitEnt.r ?? 1) * 2).toFixed(3)),
            driving: true,
          });
          return;
        }
        if (hitEnt.type === 'arc') {
          void addDimensionAndEdit({
            id: nextSketchId('D'),
            type: 'radius',
            entity_ids: [hitEnt.id],
            point_refs: [],
            value: Number((hitEnt.r ?? 1).toFixed(3)),
            driving: true,
          });
          return;
        }
        if (hitEnt.type === 'line') {
          // Wait for optional second line (for angle/parallel distance) OR allow clicking same line again / empty space
          setDimFirstPick({ kind: 'entity', entityId: hitEnt.id });
          showToast('Click empty space to dimension line length, or click a 2nd line for angle / distance.');
          return;
        }
      }

      if (!dimFirstPick && snap.pointRef) {
        setDimFirstPick({ kind: 'point', pointRef: snap.pointRef });
        showToast('Select a 2nd point or line to place driving distance.');
        return;
      }

      if (dimFirstPick) {
        // Second click completes the dimension!
        if (dimFirstPick.kind === 'entity' && dimFirstPick.entityId) {
          const e1 = activeSketch.entities.find((e) => e.id === dimFirstPick.entityId);
          setDimFirstPick(null);
          if (!e1 || e1.type !== 'line') return;

          if (!hitEnt || hitEnt.id === e1.id) {
            const len = Math.hypot((e1.x2 ?? 0) - (e1.x1 ?? 0), (e1.y2 ?? 0) - (e1.y1 ?? 0));
            void addDimensionAndEdit({
              id: nextSketchId('D'),
              type: 'distance',
              entity_ids: [e1.id],
              point_refs: [],
              value: Number(len.toFixed(3)),
              driving: true,
            });
            return;
          }

          if (hitEnt.type === 'line') {
            const dx1 = (e1.x2 ?? 0) - (e1.x1 ?? 0);
            const dy1 = (e1.y2 ?? 0) - (e1.y1 ?? 0);
            const dx2 = (hitEnt.x2 ?? 0) - (hitEnt.x1 ?? 0);
            const dy2 = (hitEnt.y2 ?? 0) - (hitEnt.y1 ?? 0);
            const l1 = Math.hypot(dx1, dy1) || 1;
            const l2 = Math.hypot(dx2, dy2) || 1;
            const cross = Math.abs(dx1 * dy2 - dy1 * dx2) / (l1 * l2);

            if (cross < 0.04) {
              // Parallel lines -> perpendicular distance
              const mx = ((e1.x1 ?? 0) + (e1.x2 ?? 0)) * 0.5;
              const my = ((e1.y1 ?? 0) + (e1.y2 ?? 0)) * 0.5;
              const dist = Math.abs((dy2 * (mx - (hitEnt.x1 ?? 0)) - dx2 * (my - (hitEnt.y1 ?? 0))) / l2);
              void addDimensionAndEdit({
                id: nextSketchId('D'),
                type: 'distance',
                entity_ids: [e1.id, hitEnt.id],
                point_refs: [],
                value: Number(dist.toFixed(3)),
                driving: true,
              });
            } else {
              const dot = Math.max(-1, Math.min(1, (dx1 * dx2 + dy1 * dy2) / (l1 * l2)));
              const deg = (Math.acos(dot) * 180) / Math.PI;
              void addDimensionAndEdit({
                id: nextSketchId('D'),
                type: 'angle',
                entity_ids: [e1.id, hitEnt.id],
                point_refs: [],
                value: Number(deg.toFixed(2)),
                driving: true,
              });
            }
          }
          return;
        }

        if (dimFirstPick.kind === 'point' && dimFirstPick.pointRef) {
          const refA = dimFirstPick.pointRef;
          setDimFirstPick(null);
          if (snap.pointRef) {
            const pa = getPointRefCoords(refA, activeSketch.entities);
            const pb = getPointRefCoords(snap.pointRef, activeSketch.entities);
            if (!pa || !pb) return;
            const dx = Math.abs(pb[0] - pa[0]);
            const dy = Math.abs(pb[1] - pa[1]);
            let dimType: ConstraintType = 'distance';
            let val = Math.hypot(dx, dy);
            if (dy < 0.5 && dx > 0.5) {
              dimType = 'horizontal_distance';
              val = dx;
            } else if (dx < 0.5 && dy > 0.5) {
              dimType = 'vertical_distance';
              val = dy;
            }
            void addDimensionAndEdit({
              id: nextSketchId('D'),
              type: dimType,
              entity_ids: [],
              point_refs: [refA, snap.pointRef],
              value: Number(val.toFixed(3)),
              driving: true,
            });
          } else if (hitEnt && hitEnt.type === 'line') {
            const pa = getPointRefCoords(refA, activeSketch.entities);
            if (!pa) return;
            const dx = (hitEnt.x2 ?? 0) - (hitEnt.x1 ?? 0);
            const dy = (hitEnt.y2 ?? 0) - (hitEnt.y1 ?? 0);
            const len = Math.hypot(dx, dy) || 1;
            const d = Math.abs((dy * (pa[0] - (hitEnt.x1 ?? 0)) - dx * (pa[1] - (hitEnt.y1 ?? 0))) / len);
            void addDimensionAndEdit({
              id: nextSketchId('D'),
              type: 'distance',
              entity_ids: [hitEnt.id],
              point_refs: [refA],
              value: Number(d.toFixed(3)),
              driving: true,
            });
          }
          return;
        }
      }
      return;
    }

    // -----------------------------------------------------------------------
    // MODIFY TOOLS: TRIM, EXTEND, OFFSET, 2D FILLET, MIRROR
    // -----------------------------------------------------------------------
    if (sketchTool === 'trim' && hitEnt) {
      const trimmed = trimEntityAtClick(activeSketch.entities, activeSketch.constraints, hitEnt.id, pt);
      if (trimmed.changed) {
        void mutateActiveSketch(() => ({ entities: trimmed.entities, constraints: trimmed.constraints }));
      }
      return;
    }

    if (sketchTool === 'extend' && hitEnt) {
      const ext = extendEntityAtClick(activeSketch.entities, hitEnt.id, pt);
      if (ext.changed) {
        void mutateActiveSketch((doc) => ({ entities: ext.entities, constraints: doc.constraints }));
      } else {
        showToast('No intersecting boundary found in extension direction.');
      }
      return;
    }

    if (sketchTool === 'offset' && hitEnt) {
      const targets = sketchSelectedEntityIds.length > 0 ? sketchSelectedEntityIds : [hitEnt.id];
      const created = offsetSelectedEntities(activeSketch.entities, targets, sketchToolOptions.offsetDistance);
      if (created.length > 0) {
        void mutateActiveSketch((doc) => ({
          entities: [...doc.entities, ...created],
          constraints: doc.constraints,
        }));
        showToast(`Offset ${created.length} entit${created.length === 1 ? 'y' : 'ies'} by ${sketchToolOptions.offsetDistance} mm.`);
      }
      return;
    }

    if (sketchTool === 'fillet_2d') {
      if (!hitEnt || hitEnt.type !== 'line') {
        showToast('2D Fillet: Click two intersecting lines.');
        return;
      }
      if (!filletFirstLineId) {
        setFilletFirstLineId(hitEnt.id);
        showToast(`Selected ${hitEnt.id}. Click the 2nd line to apply R${sketchToolOptions.filletRadius} fillet.`);
        return;
      }
      const firstId = filletFirstLineId;
      setFilletFirstLineId(null);
      const res = filletTwoLines2D(
        activeSketch.entities,
        activeSketch.constraints,
        firstId,
        hitEnt.id,
        sketchToolOptions.filletRadius
      );
      if (!res.ok) {
        showToast(res.error ?? 'Could not apply 2D fillet.');
        return;
      }
      void mutateActiveSketch(() => ({ entities: res.entities, constraints: res.constraints }));
      return;
    }

    if (sketchTool === 'mirror') {
      if (!hitEnt) return;
      if (hitEnt.type === 'line' && sketchSelectedEntityIds.length > 0 && !sketchSelectedEntityIds.includes(hitEnt.id)) {
        const res = mirrorEntitiesAcrossLine(activeSketch.entities, sketchSelectedEntityIds, hitEnt.id);
        if (res.entities.length > 0) {
          void mutateActiveSketch((doc) => ({
            entities: [...doc.entities, ...res.entities],
            constraints: [...doc.constraints, ...res.constraints],
          }));
          showToast(`Mirrored ${res.entities.length} entit${res.entities.length === 1 ? 'y' : 'ies'} symmetrically.`);
        }
      } else {
        toggleSketchEntitySelection(hitEnt.id, true);
        showToast('Entities selected — now click a centerline/line as the Mirror Axis.');
      }
      return;
    }
  };

  const handleSvgPointerUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.button === 1 || ev.button === 2) {
      forwardEventToCanvas(ev);
      return;
    }
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (drag?.moved) {
      void useCadStore.getState().solveActiveSketchNow();
    }
  };

  const handleSvgDoubleClick = () => {
    if (sketchTool === 'spline' && draftPoints.length >= 2) {
      const pts = draftPoints.map((d) => d.pt);
      setDraftPoints([]);
      void mutateActiveSketch((doc) => ({
        entities: [
          ...doc.entities,
          { id: nextSketchId('SP'), type: 'spline', construction: false, projected: false, fixed: false, points: pts },
        ],
        constraints: doc.constraints,
      }));
    }
  };

  const getEntityStroke = (ent: SketchEntity): string => {
    const isSel = sketchSelectedEntityIds.includes(ent.id) || filletFirstLineId === ent.id;
    const isHov = sketchHoveredEntityId === ent.id;
    if (sketchTool === 'trim' && isHov) return '#dc2626';
    if (isSel) return '#2563eb';
    if (isHov) return '#60a5fa';
    if (ent.projected) return '#9333ea';
    if (ent.construction) return '#d97706';
    const status = activeSketch.entity_status?.[ent.id] ?? 'under';
    if (status === 'over') return '#dc2626';
    if (status === 'fully' || status === 'fixed') return theme === 'light' ? '#141923' : '#e8edf5';
    return '#2563eb';
  };

  const buildSvgPath = (pts: Vec2[], close = false): string => {
    if (pts.length < 2) return '';
    return (
      pts
        .map(([u, v], i) => {
          const [sx, sy] = toScreen(u, v);
          return `${i === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
        })
        .join(' ') + (close ? ' Z' : '')
    );
  };

  // Compute screen-space anchor for a driving dimension pill + extension line
  const computeDimensionRender = (c: SketchConstraint) => {
    const ents = activeSketch.entities;
    let p1: Vec2 | null = null;
    let p2: Vec2 | null = null;
    let labelPt: Vec2 | null = null;
    let displayText = '';

    const val = c.value ?? 0;
    const formattedVal =
      c.type === 'angle'
        ? `${val.toFixed(1)}°`
        : c.type === 'diameter'
        ? `Ø${formatLengthValue(val, units)}`
        : c.type === 'radius'
        ? `R${formatLengthValue(val, units)}`
        : `${formatLengthValue(val, units)}`;
    displayText = c.expression ? `${c.expression} = ${formattedVal}` : formattedVal;

    if ((c.type === 'radius' || c.type === 'diameter') && c.entity_ids[0]) {
      const ent = ents.find((e) => e.id === c.entity_ids[0]);
      if (ent && (ent.type === 'circle' || ent.type === 'arc')) {
        const cx = ent.cx ?? 0;
        const cy = ent.cy ?? 0;
        const r = Math.abs(ent.r ?? 1);
        const ang = ent.type === 'arc' ? ((ent.start_angle ?? 0) + (ent.end_angle ?? 1)) * 0.5 : Math.PI / 4;
        p1 = [cx, cy];
        p2 = [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
        labelPt = [cx + (r + 14 / Math.max(pxPerMm, 0.5)) * Math.cos(ang), cy + (r + 14 / Math.max(pxPerMm, 0.5)) * Math.sin(ang)];
      }
    } else if (c.point_refs.length >= 2) {
      p1 = getPointRefCoords(c.point_refs[0], ents);
      p2 = getPointRefCoords(c.point_refs[1], ents);
      if (p1 && p2) {
        const off = 14 / Math.max(pxPerMm, 0.5);
        labelPt = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5 + off];
      }
    } else if (c.entity_ids.length === 1) {
      const ent = ents.find((e) => e.id === c.entity_ids[0]);
      if (ent && ent.type === 'line') {
        p1 = [ent.x1 ?? 0, ent.y1 ?? 0];
        p2 = [ent.x2 ?? 0, ent.y2 ?? 0];
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const len = Math.hypot(dx, dy) || 1;
        const off = 16 / Math.max(pxPerMm, 0.5);
        labelPt = [(p1[0] + p2[0]) * 0.5 - (dy / len) * off, (p1[1] + p2[1]) * 0.5 + (dx / len) * off];
      }
    } else if (c.entity_ids.length >= 2) {
      const e1 = ents.find((e) => e.id === c.entity_ids[0]);
      const e2 = ents.find((e) => e.id === c.entity_ids[1]);
      if (e1?.type === 'line' && e2?.type === 'line') {
        p1 = [((e1.x1 ?? 0) + (e1.x2 ?? 0)) * 0.5, ((e1.y1 ?? 0) + (e1.y2 ?? 0)) * 0.5];
        p2 = [((e2.x1 ?? 0) + (e2.x2 ?? 0)) * 0.5, ((e2.y1 ?? 0) + (e2.y2 ?? 0)) * 0.5];
        labelPt = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5];
      }
    }

    if (!labelPt) return null;
    const sp1 = p1 ? toScreen(p1[0], p1[1]) : null;
    const sp2 = p2 ? toScreen(p2[0], p2[1]) : null;
    const sLabel = toScreen(labelPt[0], labelPt[1]);
    return { sp1, sp2, sLabel, displayText };
  };

  // Visible constraint badges for currently selected or hovered entity
  const activeBadgeEntityIds = new Set<string>([
    ...sketchSelectedEntityIds,
    ...(sketchHoveredEntityId ? [sketchHoveredEntityId] : []),
  ]);
  const visibleGeoConstraints = activeSketch.constraints.filter(
    (c) =>
      !isDimensionConstraint(c.type) &&
      (c.entity_ids.some((id) => activeBadgeEntityIds.has(id)) ||
        c.point_refs.some((p) => activeBadgeEntityIds.has(p.entity_id)) ||
        activeSketch.conflicting_constraint_ids.includes(c.id))
  );

  const computeConstraintBadgePos = (c: SketchConstraint): Vec2 | null => {
    if (c.point_refs.length > 0) {
      const p = getPointRefCoords(c.point_refs[0], activeSketch.entities);
      if (p) return toScreen(p[0], p[1]);
    }
    if (c.entity_ids.length > 0) {
      const ent = activeSketch.entities.find((e) => e.id === c.entity_ids[0]);
      if (ent?.type === 'line') {
        return toScreen(((ent.x1 ?? 0) + (ent.x2 ?? 0)) * 0.5, ((ent.y1 ?? 0) + (ent.y2 ?? 0)) * 0.5);
      }
      if (ent?.type === 'circle' || ent?.type === 'arc') {
        return toScreen(ent.cx ?? 0, (ent.cy ?? 0) + Math.abs(ent.r ?? 0));
      }
      if (ent?.type === 'point') {
        return toScreen(ent.x ?? 0, ent.y ?? 0);
      }
    }
    return null;
  };

  const passThroughPointer = sketchTool === 'project' || sketchPeek3D;
  const originScreen = toScreen(0, 0);

  // Build rubber-band preview geometry
  const previewPath = (() => {
    if (!cursorSnap || draftPoints.length === 0) return null;
    const cur: Vec2 = [cursorSnap.u, cursorSnap.v];
    if (sketchTool === 'line' || sketchTool === 'centerline') {
      return buildSvgPath([draftPoints[draftPoints.length - 1].pt, cur]);
    }
    if (sketchTool === 'rect_2pt') {
      const p1 = draftPoints[0].pt;
      return buildSvgPath([p1, [cur[0], p1[1]], cur, [p1[0], cur[1]]], true);
    }
    if (sketchTool === 'rect_center') {
      const c = draftPoints[0].pt;
      const hw = Math.abs(cur[0] - c[0]);
      const hh = Math.abs(cur[1] - c[1]);
      return buildSvgPath(
        [
          [c[0] - hw, c[1] - hh],
          [c[0] + hw, c[1] - hh],
          [c[0] + hw, c[1] + hh],
          [c[0] - hw, c[1] + hh],
        ],
        true
      );
    }
    if (sketchTool === 'rect_3pt') {
      if (draftPoints.length === 1) return buildSvgPath([draftPoints[0].pt, cur]);
      const built = createRect3Point(draftPoints[0].pt, draftPoints[1].pt, cur);
      return built.entities.map((e) => buildSvgPath(sampleEntityPolyline(e, 2))).join(' ');
    }
    if (sketchTool === 'circle_center') {
      const c = draftPoints[0].pt;
      const r = Math.hypot(cur[0] - c[0], cur[1] - c[1]);
      if (r < 0.1) return null;
      return buildSvgPath(
        sampleEntityPolyline({ id: 'tmp', type: 'circle', construction: false, projected: false, fixed: false, cx: c[0], cy: c[1], r }, 48)
      );
    }
    if (sketchTool === 'circle_3pt') {
      if (draftPoints.length === 1) return buildSvgPath([draftPoints[0].pt, cur]);
      const cc = circumcircleFrom3Points(draftPoints[0].pt, draftPoints[1].pt, cur);
      if (!cc) return buildSvgPath([draftPoints[0].pt, draftPoints[1].pt, cur]);
      return buildSvgPath(
        sampleEntityPolyline({ id: 'tmp', type: 'circle', construction: false, projected: false, fixed: false, cx: cc.cx, cy: cc.cy, r: cc.r }, 48)
      );
    }
    if (sketchTool === 'arc_3pt') {
      if (draftPoints.length === 1) return buildSvgPath([draftPoints[0].pt, cur]);
      const arc = createArcFrom3Points(draftPoints[0].pt, draftPoints[1].pt, cur);
      return arc ? buildSvgPath(sampleEntityPolyline(arc, 36)) : null;
    }
    if (sketchTool === 'arc_center') {
      if (draftPoints.length === 1) return buildSvgPath([draftPoints[0].pt, cur]);
      const c = draftPoints[0].pt;
      const s = draftPoints[1].pt;
      const r = Math.hypot(s[0] - c[0], s[1] - c[1]);
      const a1 = Math.atan2(s[1] - c[1], s[0] - c[0]);
      let a2 = Math.atan2(cur[1] - c[1], cur[0] - c[0]);
      if (a2 <= a1) a2 += Math.PI * 2;
      return buildSvgPath(
        sampleEntityPolyline({ id: 'tmp', type: 'arc', construction: false, projected: false, fixed: false, cx: c[0], cy: c[1], r, start_angle: a1, end_angle: a2 }, 36)
      );
    }
    if (sketchTool === 'slot') {
      if (draftPoints.length === 1) return buildSvgPath([draftPoints[0].pt, cur]);
      const c1 = draftPoints[0].pt;
      const c2 = draftPoints[1].pt;
      const dx = c2[0] - c1[0];
      const dy = c2[1] - c1[1];
      const len = Math.hypot(dx, dy) || 1;
      const r = Math.max(Math.abs((dy * (cur[0] - c1[0]) - dx * (cur[1] - c1[1])) / len), 2);
      const built = createStraightSlot(c1, c2, r);
      return built.entities.filter((e) => !e.construction).map((e) => buildSvgPath(sampleEntityPolyline(e, 24))).join(' ');
    }
    if (sketchTool === 'polygon') {
      const built = createRegularPolygon(draftPoints[0].pt, cur, sketchToolOptions.polygonSides, sketchToolOptions.polygonInscribed);
      return built.entities.filter((e) => !e.construction).map((e) => buildSvgPath(sampleEntityPolyline(e, 2))).join(' ');
    }
    if (sketchTool === 'spline') {
      const pts = [...draftPoints.map((d) => d.pt), cur];
      return buildSvgPath(
        sampleEntityPolyline({ id: 'tmp', type: 'spline', construction: false, projected: false, fixed: false, points: pts }, 32)
      );
    }
    return null;
  })();

  const hasConflict =
    activeSketch.status === 'conflicting' || activeSketch.status === 'over_constrained';

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {/* Interactive 2D Drafting SVG Layer */}
      <svg
        className={`h-full w-full ${passThroughPointer ? 'pointer-events-none' : 'pointer-events-auto cursor-crosshair'}`}
        onPointerMove={handleSvgPointerMove}
        onPointerDown={handleSvgPointerDown}
        onPointerUp={handleSvgPointerUp}
        onDoubleClick={handleSvgDoubleClick}
        onWheel={forwardEventToCanvas}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Origin Crosshair */}
        <g transform={`translate(${originScreen[0]}, ${originScreen[1]})`}>
          <circle r={4.5} fill="none" stroke="#d97706" strokeWidth={1.5} />
          <circle r={1.8} fill="#d97706" />
        </g>

        {/* Horizontal / Vertical Auto-Inference Guide Lines */}
        {cursorSnap?.guideH !== undefined && (
          <line
            x1={0}
            y1={toScreen(0, cursorSnap.guideH)[1]}
            x2="100%"
            y2={toScreen(0, cursorSnap.guideH)[1]}
            stroke="#2563eb"
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.55}
          />
        )}
        {cursorSnap?.guideV !== undefined && (
          <line
            x1={toScreen(cursorSnap.guideV, 0)[0]}
            y1={0}
            x2={toScreen(cursorSnap.guideV, 0)[0]}
            y2="100%"
            stroke="#2563eb"
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.55}
          />
        )}

        {/* Crisp Interactive 2D Entities (only drawn in SVG when looking normal; 3D Peek uses 3D meshes) */}
        {!sketchPeek3D &&
          activeSketch.entities.map((ent) => {
            const stroke = getEntityStroke(ent);
            const isSel = sketchSelectedEntityIds.includes(ent.id);
            const isHov = sketchHoveredEntityId === ent.id;
            const width = isSel || isHov ? 2.6 : ent.construction ? 1.4 : 2.0;

            if (ent.type === 'point') {
              const [sx, sy] = toScreen(ent.x ?? 0, ent.y ?? 0);
              return (
                <g key={ent.id} transform={`translate(${sx}, ${sy})`}>
                  <line x1={-5} y1={-5} x2={5} y2={5} stroke={stroke} strokeWidth={1.8} />
                  <line x1={5} y1={-5} x2={-5} y2={5} stroke={stroke} strokeWidth={1.8} />
                </g>
              );
            }

            const poly = sampleEntityPolyline(ent, 56);
            const d = buildSvgPath(poly);

            return (
              <g key={ent.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={width}
                  strokeDasharray={ent.construction ? '6 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Crisp Endpoint / Center Handles */}
                {ent.type === 'line' && (
                  <>
                    <circle
                      cx={toScreen(ent.x1 ?? 0, ent.y1 ?? 0)[0]}
                      cy={toScreen(ent.x1 ?? 0, ent.y1 ?? 0)[1]}
                      r={isSel || isHov ? 3.8 : 2.6}
                      fill={theme === 'light' ? '#ffffff' : '#1d212a'}
                      stroke={stroke}
                      strokeWidth={1.5}
                    />
                    <circle
                      cx={toScreen(ent.x2 ?? 0, ent.y2 ?? 0)[0]}
                      cy={toScreen(ent.x2 ?? 0, ent.y2 ?? 0)[1]}
                      r={isSel || isHov ? 3.8 : 2.6}
                      fill={theme === 'light' ? '#ffffff' : '#1d212a'}
                      stroke={stroke}
                      strokeWidth={1.5}
                    />
                  </>
                )}
                {(ent.type === 'circle' || ent.type === 'arc') && (
                  <g transform={`translate(${toScreen(ent.cx ?? 0, ent.cy ?? 0)[0]}, ${toScreen(ent.cx ?? 0, ent.cy ?? 0)[1]})`}>
                    <line x1={-3.5} y1={0} x2={3.5} y2={0} stroke={stroke} strokeWidth={1.2} />
                    <line x1={0} y1={-3.5} x2={0} y2={3.5} stroke={stroke} strokeWidth={1.2} />
                  </g>
                )}
                {ent.type === 'arc' && (() => {
                  const pts = getArcEndpoints(ent);
                  const s1 = toScreen(pts.start[0], pts.start[1]);
                  const s2 = toScreen(pts.end[0], pts.end[1]);
                  return (
                    <>
                      <circle cx={s1[0]} cy={s1[1]} r={2.8} fill="#ffffff" stroke={stroke} strokeWidth={1.4} />
                      <circle cx={s2[0]} cy={s2[1]} r={2.8} fill="#ffffff" stroke={stroke} strokeWidth={1.4} />
                    </>
                  );
                })()}
              </g>
            );
          })}

        {/* Rubber-band Draft Preview */}
        {previewPath && (
          <path
            d={previewPath}
            fill="none"
            stroke={sketchTool === 'centerline' ? '#d97706' : '#2563eb'}
            strokeWidth={1.8}
            strokeDasharray="5 3"
          />
        )}

        {/* Snap Marker & Live Inference Badge */}
        {cursorSnap && !passThroughPointer && (
          <g transform={`translate(${toScreen(cursorSnap.u, cursorSnap.v)[0]}, ${toScreen(cursorSnap.u, cursorSnap.v)[1]})`}>
            {cursorSnap.kind === 'endpoint' && (
              <rect x={-5} y={-5} width={10} height={10} fill="rgba(37,99,235,0.18)" stroke="#2563eb" strokeWidth={1.6} />
            )}
            {cursorSnap.kind === 'midpoint' && (
              <polygon points="0,-6 6,5 -6,5" fill="rgba(5,150,105,0.2)" stroke="#059669" strokeWidth={1.6} />
            )}
            {cursorSnap.kind === 'center' && (
              <circle r={5.5} fill="rgba(37,99,235,0.18)" stroke="#2563eb" strokeWidth={1.6} />
            )}
            {cursorSnap.kind === 'origin' && (
              <circle r={6.5} fill="rgba(217,119,6,0.22)" stroke="#d97706" strokeWidth={1.8} />
            )}
            {cursorSnap.inferredConstraint && (
              <g transform="translate(12, -12)">
                <rect x={-9} y={-9} width={18} height={18} rx={3} fill="#2563eb" />
                <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  {cursorSnap.inferredConstraint === 'horizontal' ? 'H' : 'V'}
                </text>
              </g>
            )}
          </g>
        )}

        {/* Driving Dimension Extension Lines */}
        {activeSketch.constraints
          .filter((c) => isDimensionConstraint(c.type))
          .map((c) => {
            const geom = computeDimensionRender(c);
            if (!geom) return null;
            const isConflict = activeSketch.conflicting_constraint_ids.includes(c.id);
            const col = isConflict ? '#dc2626' : '#0f172a';
            return (
              <g key={`dimline-${c.id}`} opacity={0.8}>
                {geom.sp1 && (
                  <line
                    x1={geom.sp1[0]}
                    y1={geom.sp1[1]}
                    x2={geom.sLabel[0]}
                    y2={geom.sLabel[1]}
                    stroke={col}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                )}
                {geom.sp2 && (
                  <line
                    x1={geom.sp2[0]}
                    y1={geom.sp2[1]}
                    x2={geom.sLabel[0]}
                    y2={geom.sLabel[1]}
                    stroke={col}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                )}
              </g>
            );
          })}
      </svg>

      {/* Interactive HTML Pills for Driving Dimensions (click/double-click to edit formula!) */}
      {activeSketch.constraints
        .filter((c) => isDimensionConstraint(c.type))
        .map((c) => {
          const geom = computeDimensionRender(c);
          if (!geom) return null;
          const isEditing = sketchEditingConstraintId === c.id;
          const isConflict = activeSketch.conflicting_constraint_ids.includes(c.id);

          return (
            <div
              key={`dimpill-${c.id}`}
              className="pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2"
              style={{ left: geom.sLabel[0], top: geom.sLabel[1] }}
            >
              {isEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void updateDimensionConstraint(c.id, dimInputValue);
                  }}
                  className="flex items-center gap-1 rounded border border-cad-accent bg-cad-panel px-1.5 py-0.5 shadow-lg"
                >
                  <input
                    autoFocus
                    type="text"
                    value={dimInputValue}
                    onChange={(e) => setDimInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSketchEditingConstraintId(null);
                    }}
                    placeholder="e.g. base_w / 2"
                    className="w-28 bg-transparent font-mono text-[11px] font-semibold text-cad-text outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-cad-accent p-0.5 text-white hover:brightness-110"
                    title="Apply Dimension / Formula (Enter)"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteConstraintById(c.id)}
                    className="rounded p-0.5 text-red-500 hover:bg-red-500/10"
                    title="Delete Dimension"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onDoubleClick={() => setSketchEditingConstraintId(c.id)}
                  onClick={() => setSketchEditingConstraintId(c.id)}
                  title="Click to edit dimension or enter a formula (e.g. base_w / 2)"
                  className={`rounded border px-1.5 py-0.5 font-mono-num text-[10.5px] font-semibold shadow-sm transition ${
                    isConflict
                      ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/90 dark:text-red-300'
                      : 'border-cad-borderStrong bg-cad-panel/95 text-cad-text hover:border-cad-accent hover:text-cad-accent'
                  }`}
                >
                  {geom.displayText}
                </button>
              )}
            </div>
          );
        })}

      {/* Compact Clickable Geometric Constraint Badges */}
      {!sketchPeek3D &&
        visibleGeoConstraints.map((c, idx) => {
          const pos = computeConstraintBadgePos(c);
          if (!pos) return null;
          const isConflict = activeSketch.conflicting_constraint_ids.includes(c.id);
          const offsetX = 14 + (idx % 3) * 20;
          const offsetY = -14 - Math.floor(idx / 3) * 18;
          return (
            <button
              key={`cbadge-${c.id}`}
              type="button"
              onClick={() => void deleteConstraintById(c.id)}
              title={`${c.type.toUpperCase()} constraint (${c.id}) — click to delete`}
              style={{ left: pos[0] + offsetX, top: pos[1] + offsetY }}
              className={`pointer-events-auto absolute z-20 flex h-4.5 min-w-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded border px-1 font-mono text-[9.5px] font-bold shadow-sm transition hover:scale-110 ${
                isConflict
                  ? 'border-red-600 bg-red-600 text-white'
                  : 'border-cad-accent/60 bg-cad-panel/95 text-cad-accent hover:border-red-500 hover:bg-red-500 hover:text-white'
              }`}
            >
              {CONSTRAINT_GLYPH[c.type]}
            </button>
          );
        })}

      {/* Top Left Sketch Plane & Mode Status Pill */}
      <div className="pointer-events-auto absolute left-3.5 top-3.5 z-30 flex items-center gap-2 rounded-md border border-cad-border bg-cad-panel/94 px-2.5 py-1.5 shadow-sm backdrop-blur-sm">
        <span className="h-2 w-2 rounded-full bg-cad-accent" />
        <span className="text-[11.5px] font-semibold text-cad-text">{activeSketch.name}</span>
        <span className="font-mono text-[10.5px] text-cad-textMuted">on {activeSketch.plane.name}</span>
        {activeSketch.profiles.length > 0 && (
          <span className="rounded bg-cad-accentSoft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cad-accent">
            {activeSketch.profiles.length} Closed Profile{activeSketch.profiles.length > 1 ? 's' : ''}
          </span>
        )}
        {sketchPeek3D && (
          <button
            type="button"
            onClick={lookAtSketchPlane}
            className="ml-1 flex items-center gap-1 rounded bg-cad-accent px-2 py-0.5 text-[10.5px] font-semibold text-white hover:brightness-110"
          >
            <Eye className="h-3 w-3" />
            Look At Plane
          </button>
        )}
      </div>

      {/* Over-Constrained / Conflicting Constraint Warning Banner */}
      {hasConflict && (
        <div className="pointer-events-auto absolute left-1/2 top-3.5 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-md border border-red-500/70 bg-red-50/95 px-3 py-1.5 text-[11px] font-medium text-red-800 shadow-md dark:bg-red-950/95 dark:text-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>
            <strong>{activeSketch.status === 'conflicting' ? 'Conflicting Constraints:' : 'Over-Constrained:'}</strong>{' '}
            {activeSketch.conflicting_constraint_ids.length > 0
              ? `Check ${activeSketch.conflicting_constraint_ids.slice(0, 3).join(', ')}`
              : 'Redundant constraint detected'}
          </span>
          {activeSketch.conflicting_constraint_ids[0] && (
            <button
              type="button"
              onClick={() => void deleteConstraintById(activeSketch.conflicting_constraint_ids[0])}
              className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-red-700"
            >
              Remove {activeSketch.conflicting_constraint_ids[0]}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
