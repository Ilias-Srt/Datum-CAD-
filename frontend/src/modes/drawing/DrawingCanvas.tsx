import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type { DrawingCurve2D, DrawingView, SnapPoint2D } from '../../types/drawing';
import {
  BalloonSvg,
  BomTableSvg,
  CenterAnnotationSvg,
  DimensionSvg,
  LeaderNoteSvg,
  SheetBorderAndTitleBlock,
  modelToSheet,
  sheetToModel,
} from './DrawingSvgHelpers';

interface HoverSnap {
  viewId: string;
  snap: SnapPoint2D;
  sheetX: number;
  sheetY: number;
}

export const DrawingCanvas: React.FC = () => {
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const setActiveSheetId = useCadStore((s) => s.setActiveSheetId);
  const drawingTool = useCadStore((s) => s.drawingTool);
  const setDrawingTool = useCadStore((s) => s.setDrawingTool);
  const selectedDrawingViewId = useCadStore((s) => s.selectedDrawingViewId);
  const setSelectedDrawingViewId = useCadStore((s) => s.setSelectedDrawingViewId);
  const selectedDimensionId = useCadStore((s) => s.selectedDimensionId);
  const setSelectedDimensionId = useCadStore((s) => s.setSelectedDimensionId);
  const selectedNoteId = useCadStore((s) => s.selectedNoteId);
  const setSelectedNoteId = useCadStore((s) => s.setSelectedNoteId);
  const setTitleBlockModalOpen = useCadStore((s) => s.setTitleBlockModalOpen);
  const addDrawingSheet = useCadStore((s) => s.addDrawingSheet);
  const deleteDrawingSheet = useCadStore((s) => s.deleteDrawingSheet);
  const updateDrawingView = useCadStore((s) => s.updateDrawingView);
  const addProjectedDrawingView = useCadStore((s) => s.addProjectedDrawingView);
  const addSectionDrawingView = useCadStore((s) => s.addSectionDrawingView);
  const addDetailDrawingView = useCadStore((s) => s.addDetailDrawingView);
  const addDrawingDimension = useCadStore((s) => s.addDrawingDimension);
  const addDrawingCenter = useCadStore((s) => s.addDrawingCenter);
  const addDrawingNote = useCadStore((s) => s.addDrawingNote);
  const addDrawingBalloon = useCadStore((s) => s.addDrawingBalloon);
  const deleteDrawingBalloon = useCadStore((s) => s.deleteDrawingBalloon);
  const showToast = useCadStore((s) => s.showToast);

  const sheet = useMemo(
    () => drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0] ?? null,
    [drawing, activeSheetId]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  // Pan & Zoom state in sheet millimeters
  const [viewBox, setViewBox] = useState({ x: -16, y: -12, w: 452, h: 321 });
  const [panState, setPanState] = useState<{
    startX: number;
    startY: number;
    origVx: number;
    origVy: number;
  } | null>(null);

  // View Drag state
  const [dragView, setDragView] = useState<{
    viewId: string;
    startSheetX: number;
    startSheetY: number;
    origX: number;
    origY: number;
    currX: number;
    currY: number;
  } | null>(null);

  // Interactive Tool Staging State
  const [cursorSheet, setCursorSheet] = useState<[number, number]>([0, 0]);
  const [hoverSnap, setHoverSnap] = useState<HoverSnap | null>(null);
  const [projSourceViewId, setProjSourceViewId] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState<{
    viewId: string;
    p1: [number, number];
    p2?: [number, number];
  } | null>(null);
  const [detailDraft, setDetailDraft] = useState<{
    viewId: string;
    center: [number, number];
    radius?: number;
  } | null>(null);
  const [dimFirstPick, setDimFirstPick] = useState<{
    viewId: string;
    point: [number, number];
  } | null>(null);
  const [centerFirstPick, setCenterFirstPick] = useState<{
    viewId: string;
    point: [number, number];
  } | null>(null);
  const [noteAnchor, setNoteAnchor] = useState<[number, number] | null>(null);
  const [balloonPick, setBalloonPick] = useState<{
    viewId: string;
    componentId: string;
    itemNo: string;
    anchorModel: [number, number];
  } | null>(null);

  const fitSheet = useCallback(() => {
    if (!sheet) return;
    const padX = sheet.width_mm * 0.04;
    const padY = sheet.height_mm * 0.04;
    setViewBox({
      x: -padX,
      y: -padY,
      w: sheet.width_mm + padX * 2,
      h: sheet.height_mm + padY * 2,
    });
  }, [sheet]);

  useEffect(() => {
    fitSheet();
  }, [sheet?.id, sheet?.width_mm, sheet?.height_mm, fitSheet]);

  // Clear staging when switching tools
  useEffect(() => {
    setProjSourceViewId(null);
    setSectionDraft(null);
    setDetailDraft(null);
    setDimFirstPick(null);
    setCenterFirstPick(null);
    setNoteAnchor(null);
    setBalloonPick(null);
  }, [drawingTool, activeSheetId]);

  // Keyboard shortcuts (D = Smart Dimension, F = Fit Sheet, Esc = Select)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'Escape') {
        setDrawingTool('select');
      } else if (e.key === 'd' || e.key === 'D') {
        setDrawingTool('dimension');
      } else if (e.key === 'f' || e.key === 'F') {
        fitSheet();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fitSheet, setDrawingTool]);

  const clientToSheet = useCallback((clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return [0, 0];
    const res = pt.matrixTransform(ctm.inverse());
    return [res.x, res.y];
  }, []);

  const findViewAt = useCallback(
    (sx: number, sy: number): DrawingView | null => {
      if (!sheet) return null;
      for (let i = sheet.views.length - 1; i >= 0; i--) {
        const v = sheet.views[i];
        const pad = 8;
        const x0 = v.x + v.bbox_model[0] * v.scale - pad;
        const x1 = v.x + v.bbox_model[2] * v.scale + pad;
        const y0 = v.y - v.bbox_model[3] * v.scale - pad;
        const y1 = v.y - v.bbox_model[1] * v.scale + pad;
        if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) return v;
      }
      return null;
    },
    [sheet]
  );

  const findNearestSnap = useCallback(
    (sx: number, sy: number, maxDistMm = 4.5): HoverSnap | null => {
      if (!sheet) return null;
      let best: HoverSnap | null = null;
      let bestD = maxDistMm;
      for (const v of sheet.views) {
        for (const sp of v.snap_points) {
          const [px, py] = modelToSheet(v, sp.x, sp.y);
          const d = Math.hypot(px - sx, py - sy);
          if (d < bestD) {
            bestD = d;
            best = { viewId: v.id, snap: sp, sheetX: px, sheetY: py };
          }
        }
      }
      return best;
    },
    [sheet]
  );

  const findNearestCurve = useCallback(
    (sx: number, sy: number, maxDistMm = 3.5): { view: DrawingView; curve: DrawingCurve2D; modelPt: [number, number] } | null => {
      if (!sheet) return null;
      let best: { view: DrawingView; curve: DrawingCurve2D; modelPt: [number, number] } | null = null;
      let bestD = maxDistMm;
      for (const v of sheet.views) {
        for (const c of v.curves) {
          for (let i = 0; i < c.points.length - 1; i++) {
            const [ax, ay] = modelToSheet(v, c.points[i][0], c.points[i][1]);
            const [bx, by] = modelToSheet(v, c.points[i + 1][0], c.points[i + 1][1]);
            const dx = bx - ax;
            const dy = by - ay;
            const l2 = dx * dx + dy * dy;
            const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((sx - ax) * dx + (sy - ay) * dy) / l2)) : 0;
            const px = ax + t * dx;
            const py = ay + t * dy;
            const d = Math.hypot(sx - px, sy - py);
            if (d < bestD) {
              bestD = d;
              best = { view: v, curve: c, modelPt: sheetToModel(v, px, py) };
            }
          }
        }
      }
      return best;
    },
    [sheet]
  );

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const [mx, my] = clientToSheet(e.clientX, e.clientY);
    setViewBox((vb) => {
      const nw = Math.max(40, Math.min(1800, vb.w * factor));
      const nh = Math.max(30, Math.min(1300, vb.h * factor));
      const rx = (mx - vb.x) / vb.w;
      const ry = (my - vb.y) / vb.h;
      return { x: mx - rx * nw, y: my - ry * nh, w: nw, h: nh };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!sheet) return;
    // Middle or Right mouse button -> Pan sheet
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      setPanState({
        startX: e.clientX,
        startY: e.clientY,
        origVx: viewBox.x,
        origVy: viewBox.y,
      });
      return;
    }
    if (e.button !== 0) return;

    const [sx, sy] = clientToSheet(e.clientX, e.clientY);
    const hitView = findViewAt(sx, sy);

    // Tool: Projected View
    if (drawingTool === 'projected_view') {
      if (!projSourceViewId) {
        if (hitView) {
          setProjSourceViewId(hitView.id);
          showToast(`Selected ${hitView.name}. Now click right, left, above, below, or diagonal to place projected view.`);
        }
      } else {
        const parent = sheet.views.find((v) => v.id === projSourceViewId);
        if (parent) {
          const dx = sx - parent.x;
          const dy = sy - parent.y;
          let dir: 'right' | 'left' | 'top' | 'bottom' | 'iso' = 'right';
          if (Math.abs(dx) > 35 && Math.abs(dy) > 35) {
            dir = 'iso';
          } else if (Math.abs(dx) >= Math.abs(dy)) {
            dir = dx >= 0 ? 'right' : 'left';
          } else {
            dir = dy >= 0 ? 'bottom' : 'top';
          }
          const dist = Math.max(70, Math.min(220, Math.hypot(dx, dy)));
          setProjSourceViewId(null);
          void addProjectedDrawingView(parent.id, dir, dist);
        }
      }
      return;
    }

    // Tool: Section View (3 clicks: p1 -> p2 -> placement)
    if (drawingTool === 'section_view') {
      if (!sectionDraft) {
        if (!hitView) {
          showToast('Click inside a view to start cutting line A-A.');
          return;
        }
        setSectionDraft({ viewId: hitView.id, p1: sheetToModel(hitView, sx, sy) });
      } else if (!sectionDraft.p2) {
        const parent = sheet.views.find((v) => v.id === sectionDraft.viewId);
        if (parent) {
          setSectionDraft({ ...sectionDraft, p2: sheetToModel(parent, sx, sy) });
          showToast('Now click on the sheet where to place the hatched Section View.');
        }
      } else {
        const existingSecs = sheet.views.filter((v) => v.view_type === 'section').length;
        const label = String.fromCharCode(65 + (existingSecs % 26));
        void addSectionDrawingView({
          parent_view_id: sectionDraft.viewId,
          label,
          x1: sectionDraft.p1[0],
          y1: sectionDraft.p1[1],
          x2: sectionDraft.p2[0],
          y2: sectionDraft.p2[1],
          x: sx,
          y: sy,
        });
        setSectionDraft(null);
      }
      return;
    }

    // Tool: Detail View (3 clicks: center -> radius -> placement)
    if (drawingTool === 'detail_view') {
      if (!detailDraft) {
        if (!hitView) {
          showToast('Click inside a view to pick the Detail circle center.');
          return;
        }
        setDetailDraft({ viewId: hitView.id, center: sheetToModel(hitView, sx, sy) });
      } else if (detailDraft.radius == null) {
        const parent = sheet.views.find((v) => v.id === detailDraft.viewId);
        if (parent) {
          const [mu, mv] = sheetToModel(parent, sx, sy);
          const r = Math.max(5, Math.hypot(mu - detailDraft.center[0], mv - detailDraft.center[1]));
          setDetailDraft({ ...detailDraft, radius: r });
          showToast(`Detail circle R=${r.toFixed(1)} mm. Click on the sheet to place magnified 2:1 Detail View.`);
        }
      } else {
        const existingDets = sheet.views.filter((v) => v.view_type === 'detail').length;
        const label = String.fromCharCode(66 + (existingDets % 25));
        void addDetailDrawingView({
          parent_view_id: detailDraft.viewId,
          label,
          cx: detailDraft.center[0],
          cy: detailDraft.center[1],
          radius: detailDraft.radius,
          scale: 2.0,
          x: sx,
          y: sy,
        });
        setDetailDraft(null);
      }
      return;
    }

    // Tool: Smart Dimension (D)
    if (drawingTool === 'dimension') {
      const snap = findNearestSnap(sx, sy, 5.5);
      const curveHit = findNearestCurve(sx, sy, 3.8);

      // 1-click Diameter / Radius on circle/arc center or circle curve!
      if (!dimFirstPick && snap && snap.snap.kind === 'center' && snap.snap.radius) {
        const r = snap.snap.radius;
        void addDrawingDimension({
          view_id: snap.viewId,
          dim_type: 'diameter',
          p1: [snap.snap.x, snap.snap.y],
          p2: [snap.snap.x + r * 0.707, snap.snap.y + r * 0.707],
          text_offset: [18, -14],
          value: Number((r * 2).toFixed(3)),
          prefix: 'Ø',
        });
        return;
      }
      if (!dimFirstPick && curveHit && (curveHit.curve.kind === 'circle' || curveHit.curve.kind === 'arc') && curveHit.curve.center && curveHit.curve.radius) {
        const isCircle = curveHit.curve.kind === 'circle';
        const r = curveHit.curve.radius;
        const [cx, cy] = curveHit.curve.center;
        void addDrawingDimension({
          view_id: curveHit.view.id,
          dim_type: isCircle ? 'diameter' : 'radius',
          p1: [cx, cy],
          p2: curveHit.modelPt,
          text_offset: [18, -14],
          value: Number((isCircle ? r * 2 : r).toFixed(3)),
          prefix: isCircle ? 'Ø' : 'R',
        });
        return;
      }

      // 2-click Linear Dimension between exact CAD snap points
      if (snap) {
        if (!dimFirstPick) {
          setDimFirstPick({ viewId: snap.viewId, point: [snap.snap.x, snap.snap.y] });
          showToast('Click a second snap point to complete linear dimension.');
        } else if (dimFirstPick.viewId === snap.viewId) {
          const [u1, v1] = dimFirstPick.point;
          const u2 = snap.snap.x;
          const v2 = snap.snap.y;
          const du = Math.abs(u2 - u1);
          const dv = Math.abs(v2 - v1);
          const dimType = du > dv * 2.2 ? 'linear_h' : dv > du * 2.2 ? 'linear_v' : 'linear_aligned';
          const value = dimType === 'linear_h' ? du : dimType === 'linear_v' ? dv : Math.hypot(du, dv);
          if (value > 0.05) {
            void addDrawingDimension({
              view_id: snap.viewId,
              dim_type: dimType,
              p1: [u1, v1],
              p2: [u2, v2],
              text_offset: dimType === 'linear_v' ? [-16, 0] : [0, -14],
              value: Number(value.toFixed(3)),
            });
          }
          setDimFirstPick(null);
        } else {
          setDimFirstPick({ viewId: snap.viewId, point: [snap.snap.x, snap.snap.y] });
        }
        return;
      }

      // 1-click on a straight line edge
      if (!dimFirstPick && curveHit && curveHit.curve.kind === 'line' && curveHit.curve.points.length >= 2) {
        const [p1, p2] = curveHit.curve.points;
        const du = Math.abs(p2[0] - p1[0]);
        const dv = Math.abs(p2[1] - p1[1]);
        const dimType = du > dv * 2.5 ? 'linear_h' : dv > du * 2.5 ? 'linear_v' : 'linear_aligned';
        const val = dimType === 'linear_h' ? du : dimType === 'linear_v' ? dv : curveHit.curve.length;
        if (val > 0.05) {
          void addDrawingDimension({
            view_id: curveHit.view.id,
            dim_type: dimType,
            p1,
            p2,
            text_offset: dimType === 'linear_v' ? [-15, 0] : [0, -13],
            value: Number(val.toFixed(3)),
          });
        }
      }
      return;
    }

    // Tool: Centermark / Centerline
    if (drawingTool === 'centermark') {
      const snap = findNearestSnap(sx, sy, 6.0);
      if (snap && (snap.snap.kind === 'center' || snap.snap.radius)) {
        void addDrawingCenter({
          view_id: snap.viewId,
          kind: 'centermark',
          p1: [snap.snap.x, snap.snap.y],
          radius: (snap.snap.radius ?? 5) + 3,
        });
      } else {
        showToast('Click near a projected circle or arc center to place a Centermark.');
      }
      return;
    }

    if (drawingTool === 'centerline') {
      const snap = findNearestSnap(sx, sy, 6.0);
      if (snap) {
        if (!centerFirstPick) {
          setCenterFirstPick({ viewId: snap.viewId, point: [snap.snap.x, snap.snap.y] });
        } else if (centerFirstPick.viewId === snap.viewId) {
          void addDrawingCenter({
            view_id: snap.viewId,
            kind: 'centerline',
            p1: centerFirstPick.point,
            p2: [snap.snap.x, snap.snap.y],
          });
          setCenterFirstPick(null);
        }
      }
      return;
    }

    // Tool: Leader Note / Surface Finish / Weld
    if (drawingTool === 'note' || drawingTool === 'surface_finish' || drawingTool === 'weld') {
      if (!noteAnchor) {
        setNoteAnchor([sx, sy]);
        showToast('Click elbow location to place callout.');
      } else {
        const defaultText =
          drawingTool === 'surface_finish'
            ? 'MACHINED SURFACE'
            : drawingTool === 'weld'
            ? 'FILLET WELD ALL AROUND'
            : 'BREAK ALL SHARP EDGES 0.5×45°';
        const defaultSym =
          drawingTool === 'surface_finish' ? 'Ra 1.6' : drawingTool === 'weld' ? 'a3' : '';
        void addDrawingNote({
          view_id: hitView?.id ?? null,
          kind: drawingTool,
          anchor_sheet: noteAnchor,
          elbow_sheet: [sx, sy],
          text: defaultText,
          symbol_code: defaultSym,
        });
        setNoteAnchor(null);
      }
      return;
    }

    // Tool: Balloon (Assembly BOM Item # Callout)
    if (drawingTool === 'balloon') {
      if (!balloonPick) {
        const curveHit = findNearestCurve(sx, sy, 5.0);
        if (curveHit && curveHit.curve.component_id) {
          setBalloonPick({
            viewId: curveHit.view.id,
            componentId: curveHit.curve.component_id,
            itemNo: curveHit.curve.bom_item_no ?? '1',
            anchorModel: curveHit.modelPt,
          });
          showToast(`Picked Item #${curveHit.curve.bom_item_no ?? '?'}. Click where to place the Balloon bubble.`);
        } else {
          showToast('Click on a projected edge of a component in an Assembly view.');
        }
      } else {
        void addDrawingBalloon({
          view_id: balloonPick.viewId,
          component_id: balloonPick.componentId,
          item_no: balloonPick.itemNo,
          anchor_model: balloonPick.anchorModel,
          bubble_sheet: [sx, sy],
        });
        setBalloonPick(null);
      }
      return;
    }

    // Tool: Select & Drag View
    if (hitView) {
      setSelectedDrawingViewId(hitView.id);
      setDragView({
        viewId: hitView.id,
        startSheetX: sx,
        startSheetY: sy,
        origX: hitView.x,
        origY: hitView.y,
        currX: hitView.x,
        currY: hitView.y,
      });
    } else {
      setSelectedDrawingViewId(null);
      setSelectedDimensionId(null);
      setSelectedNoteId(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const [sx, sy] = clientToSheet(e.clientX, e.clientY);
    setCursorSheet([sx, sy]);

    if (panState && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const dxPx = e.clientX - panState.startX;
      const dyPx = e.clientY - panState.startY;
      const scaleX = viewBox.w / Math.max(1, rect.width);
      const scaleY = viewBox.h / Math.max(1, rect.height);
      setViewBox((vb) => ({
        ...vb,
        x: panState.origVx - dxPx * scaleX,
        y: panState.origVy - dyPx * scaleY,
      }));
      return;
    }

    if (dragView) {
      const dx = sx - dragView.startSheetX;
      const dy = sy - dragView.startSheetY;
      setDragView((prev) =>
        prev ? { ...prev, currX: prev.origX + dx, currY: prev.origY + dy } : null
      );
      return;
    }

    if (drawingTool === 'dimension' || drawingTool === 'centermark' || drawingTool === 'centerline') {
      setHoverSnap(findNearestSnap(sx, sy, 5.5));
    } else if (hoverSnap) {
      setHoverSnap(null);
    }
  };

  const handlePointerUp = () => {
    if (panState) {
      setPanState(null);
    }
    if (dragView) {
      const moved = Math.hypot(dragView.currX - dragView.origX, dragView.currY - dragView.origY);
      if (moved > 1.0) {
        void updateDrawingView(dragView.viewId, {
          x: Number(dragView.currX.toFixed(1)),
          y: Number(dragView.currY.toFixed(1)),
        });
      }
      setDragView(null);
    }
  };

  if (!sheet || !drawing) return null;
  const activeSheetIndex = drawing.sheets.findIndex((s) => s.id === sheet.id);
  const zoomPct = Math.round((sheet.width_mm / viewBox.w) * 100);

  return (
    <div ref={containerRef} className="cad-viewport-bg relative flex h-full w-full flex-col overflow-hidden select-none">
      {/* Main Interactive SVG Drafting Surface */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          className="h-full w-full"
          style={{
            cursor: panState
              ? 'grabbing'
              : drawingTool === 'select'
              ? 'default'
              : 'crosshair',
          }}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Paper Drop Shadow */}
          <rect
            x={2.5}
            y={2.5}
            width={sheet.width_mm}
            height={sheet.height_mm}
            fill="#0f172a"
            opacity={0.14}
            rx={1}
          />

          {/* Engineering Border, Zone Grid & Editable Title Block */}
          <SheetBorderAndTitleBlock
            sheet={sheet}
            sheetIndex={activeSheetIndex}
            totalSheets={drawing.sheets.length}
            onEditTitleBlock={() => setTitleBlockModalOpen(true)}
          />

          {/* Assembly Parts List (BOM) Table */}
          <BomTableSvg bom={sheet.bom_table} />

          {/* All Projected OpenCASCADE HLR Views */}
          {sheet.views.map((view) => {
            const vx = dragView?.viewId === view.id ? dragView.currX : view.x;
            const vy = dragView?.viewId === view.id ? dragView.currY : view.y;
            const isSel = selectedDrawingViewId === view.id;
            const x0 = view.bbox_model[0] * view.scale;
            const x1 = view.bbox_model[2] * view.scale;
            const y0 = -view.bbox_model[3] * view.scale;
            const y1 = -view.bbox_model[1] * view.scale;
            const clipId = `detail-clip-${view.id}`;

            return (
              <g key={view.id} transform={`translate(${vx}, ${vy})`}>
                {/* Selection / Stale Bounding Frame */}
                <rect
                  x={x0 - 4}
                  y={y0 - 4}
                  width={Math.max(12, x1 - x0 + 8)}
                  height={Math.max(12, y1 - y0 + 8)}
                  fill="transparent"
                  stroke={view.stale ? '#d97706' : isSel ? '#2563eb' : 'transparent'}
                  strokeWidth={isSel || view.stale ? 0.45 : 0}
                  strokeDasharray="2.5,1.5"
                />

                {/* Circular clip for Detail Views */}
                {view.view_type === 'detail' && view.detail_circle && (
                  <defs>
                    <clipPath id={clipId}>
                      <circle cx={0} cy={0} r={view.detail_circle.radius * view.scale} />
                    </clipPath>
                  </defs>
                )}

                <g clipPath={view.view_type === 'detail' ? `url(#${clipId})` : undefined}>
                  {/* Optional Shaded B-Rep Faces underneath HLR Vectors */}
                  {view.style === 'shaded' &&
                    view.shaded_faces.map((sf, idx) => (
                      <polygon
                        key={`sf-${idx}`}
                        points={sf.points.map((p) => `${p[0] * view.scale},${-p[1] * view.scale}`).join(' ')}
                        fill={sf.fill}
                        stroke={sf.fill}
                        strokeWidth={0.08}
                      />
                    ))}

                  {/* Cross-Section Diagonal Hatching */}
                  {view.hatches.length > 0 && (
                    <g stroke="#334155" strokeWidth={0.18}>
                      {view.hatches.map((h, idx) => (
                        <line
                          key={`h-${idx}`}
                          x1={h.x1 * view.scale}
                          y1={-h.y1 * view.scale}
                          x2={h.x2 * view.scale}
                          y2={-h.y2 * view.scale}
                        />
                      ))}
                    </g>
                  )}

                  {/* Hidden Sharp Lines (dashed 0.25mm) */}
                  {view.style === 'hidden_lines' && (
                    <g fill="none" stroke="#64748b" strokeWidth={0.24} strokeDasharray="2.2,1.2">
                      {view.curves
                        .filter((c) => c.layer === 'hidden_sharp')
                        .map((c) => (
                          <polyline
                            key={c.id}
                            points={c.points.map((p) => `${p[0] * view.scale},${-p[1] * view.scale}`).join(' ')}
                          />
                        ))}
                    </g>
                  )}

                  {/* Visible Smooth / Tangent Edges (thin 0.22mm) */}
                  {view.show_tangent_edges && (
                    <g fill="none" stroke="#475569" strokeWidth={0.22}>
                      {view.curves
                        .filter((c) => c.layer === 'visible_smooth')
                        .map((c) => (
                          <polyline
                            key={c.id}
                            points={c.points.map((p) => `${p[0] * view.scale},${-p[1] * view.scale}`).join(' ')}
                          />
                        ))}
                    </g>
                  )}

                  {/* Visible Sharp & Silhouette Edges (thick ISO 0.48mm) */}
                  <g fill="none" stroke="#0f172a" strokeWidth={0.48} strokeLinecap="round" strokeLinejoin="round">
                    {view.curves
                      .filter((c) => c.layer === 'visible_sharp' || c.layer === 'silhouette')
                      .map((c) => (
                        <polyline
                          key={c.id}
                          points={c.points.map((p) => `${p[0] * view.scale},${-p[1] * view.scale}`).join(' ')}
                        />
                      ))}
                  </g>
                </g>

                {/* Detail Circular Border */}
                {view.view_type === 'detail' && view.detail_circle && (
                  <circle
                    cx={0}
                    cy={0}
                    r={view.detail_circle.radius * view.scale}
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={0.35}
                    strokeDasharray="4,1.2"
                  />
                )}

                {/* Render Section Cutting Lines & Detail Circles belonging to children of this view */}
                {sheet.views
                  .filter((child) => child.parent_view_id === view.id && child.section_line)
                  .map((child) => {
                    const sl = child.section_line!;
                    const sx1 = sl.x1 * view.scale;
                    const sy1 = -sl.y1 * view.scale;
                    const sx2 = sl.x2 * view.scale;
                    const sy2 = -sl.y2 * view.scale;
                    return (
                      <g key={`sl-${child.id}`} stroke="#0f172a">
                        <line x1={sx1} y1={sy1} x2={sx2} y2={sy2} strokeWidth={0.32} strokeDasharray="6,1.5,1.2,1.5" />
                        <circle cx={sx1} cy={sy1} r={1.2} fill="#0f172a" />
                        <circle cx={sx2} cy={sy2} r={1.2} fill="#0f172a" />
                        <text x={sx1 + 2.5} y={sy1 - 2} fontSize={3.8} fontWeight={700} fill="#1d4ed8" stroke="none" fontFamily="JetBrains Mono, monospace">
                          {sl.label}
                        </text>
                        <text x={sx2 + 2.5} y={sy2 + 4.5} fontSize={3.8} fontWeight={700} fill="#1d4ed8" stroke="none" fontFamily="JetBrains Mono, monospace">
                          {sl.label}
                        </text>
                      </g>
                    );
                  })}

                {sheet.views
                  .filter((child) => child.parent_view_id === view.id && child.detail_circle)
                  .map((child) => {
                    const dc = child.detail_circle!;
                    const cx = dc.cx * view.scale;
                    const cy = -dc.cy * view.scale;
                    const r = dc.radius * view.scale;
                    return (
                      <g key={`dc-${child.id}`}>
                        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#1d4ed8" strokeWidth={0.38} strokeDasharray="3,1.2" />
                        <text x={cx + r * 0.78} y={cy - r * 0.78} fontSize={3.8} fontWeight={700} fill="#1d4ed8" fontFamily="JetBrains Mono, monospace">
                          {dc.label}
                        </text>
                      </g>
                    );
                  })}

                {/* View Label below view */}
                <text
                  x={(x0 + x1) / 2}
                  y={y1 + 8.5}
                  textAnchor="middle"
                  fontSize={3.1}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                  fill={isSel ? '#2563eb' : '#334155'}
                >
                  {view.label}
                </text>
              </g>
            );
          })}

          {/* Centermarks & Centerlines */}
          {sheet.center_annotations.map((ca) => {
            const view = sheet.views.find((v) => v.id === ca.view_id);
            if (!view) return null;
            return <CenterAnnotationSvg key={ca.id} ca={ca} view={view} />;
          })}

          {/* Smart Dimensions */}
          {sheet.dimensions.map((dim) => {
            const view = sheet.views.find((v) => v.id === dim.view_id);
            if (!view) return null;
            return (
              <DimensionSvg
                key={dim.id}
                dim={dim}
                view={view}
                selected={selectedDimensionId === dim.id}
                onSelect={() => setSelectedDimensionId(dim.id)}
              />
            );
          })}

          {/* Leader Notes, Surface Finish & Weld Symbols */}
          {sheet.notes.map((n) => (
            <LeaderNoteSvg
              key={n.id}
              note={n}
              selected={selectedNoteId === n.id}
              onSelect={() => setSelectedNoteId(n.id)}
            />
          ))}

          {/* Numbered Assembly Balloons */}
          {sheet.balloons.map((b) => {
            const view = sheet.views.find((v) => v.id === b.view_id);
            if (!view) return null;
            return (
              <BalloonSvg
                key={b.id}
                balloon={b}
                view={view}
                onDelete={() => void deleteDrawingBalloon(b.id)}
              />
            );
          })}

          {/* Interactive Tool Live Rubber-Band Previews */}
          {hoverSnap && (
            <g pointerEvents="none">
              <circle cx={hoverSnap.sheetX} cy={hoverSnap.sheetY} r={1.8} fill="#2563eb" fillOpacity={0.25} stroke="#2563eb" strokeWidth={0.45} />
              <text x={hoverSnap.sheetX + 2.8} y={hoverSnap.sheetY - 2} fontSize={2.4} fill="#2563eb" fontFamily="JetBrains Mono, monospace" fontWeight={700}>
                {hoverSnap.snap.kind.toUpperCase()}
              </text>
            </g>
          )}

          {projSourceViewId && (() => {
            const p = sheet.views.find((v) => v.id === projSourceViewId);
            if (!p) return null;
            return (
              <g pointerEvents="none">
                <line x1={p.x} y1={p.y} x2={cursorSheet[0]} y2={cursorSheet[1]} stroke="#2563eb" strokeWidth={0.4} strokeDasharray="3,2" />
                <rect x={cursorSheet[0] - 25} y={cursorSheet[1] - 18} width={50} height={36} fill="#2563eb" fillOpacity={0.08} stroke="#2563eb" strokeWidth={0.4} strokeDasharray="2.5,1.5" />
              </g>
            );
          })()}

          {sectionDraft && (() => {
            const p = sheet.views.find((v) => v.id === sectionDraft.viewId);
            if (!p) return null;
            const [x1, y1] = modelToSheet(p, sectionDraft.p1[0], sectionDraft.p1[1]);
            const [x2, y2] = sectionDraft.p2
              ? modelToSheet(p, sectionDraft.p2[0], sectionDraft.p2[1])
              : cursorSheet;
            return (
              <g pointerEvents="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2563eb" strokeWidth={0.6} strokeDasharray="5,1.5,1,1.5" />
                <circle cx={x1} cy={y1} r={1.3} fill="#2563eb" />
                <circle cx={x2} cy={y2} r={1.3} fill="#2563eb" />
              </g>
            );
          })()}

          {detailDraft && (() => {
            const p = sheet.views.find((v) => v.id === detailDraft.viewId);
            if (!p) return null;
            const [cx, cy] = modelToSheet(p, detailDraft.center[0], detailDraft.center[1]);
            const r = detailDraft.radius != null
              ? detailDraft.radius * p.scale
              : Math.hypot(cursorSheet[0] - cx, cursorSheet[1] - cy);
            return (
              <circle cx={cx} cy={cy} r={Math.max(2, r)} fill="#2563eb" fillOpacity={0.08} stroke="#2563eb" strokeWidth={0.5} strokeDasharray="3,1.5" pointerEvents="none" />
            );
          })()}

          {dimFirstPick && (() => {
            const p = sheet.views.find((v) => v.id === dimFirstPick.viewId);
            if (!p) return null;
            const [x1, y1] = modelToSheet(p, dimFirstPick.point[0], dimFirstPick.point[1]);
            return (
              <line x1={x1} y1={y1} x2={cursorSheet[0]} y2={cursorSheet[1]} stroke="#2563eb" strokeWidth={0.4} strokeDasharray="2,1.5" pointerEvents="none" />
            );
          })()}

          {noteAnchor && (
            <line x1={noteAnchor[0]} y1={noteAnchor[1]} x2={cursorSheet[0]} y2={cursorSheet[1]} stroke="#2563eb" strokeWidth={0.4} strokeDasharray="2,1.5" pointerEvents="none" />
          )}

          {balloonPick && (() => {
            const p = sheet.views.find((v) => v.id === balloonPick.viewId);
            if (!p) return null;
            const [ax, ay] = modelToSheet(p, balloonPick.anchorModel[0], balloonPick.anchorModel[1]);
            return (
              <g pointerEvents="none">
                <line x1={ax} y1={ay} x2={cursorSheet[0]} y2={cursorSheet[1]} stroke="#2563eb" strokeWidth={0.4} />
                <circle cx={cursorSheet[0]} cy={cursorSheet[1]} r={4.6} fill="#ffffff" stroke="#2563eb" strokeWidth={0.45} />
                <text x={cursorSheet[0]} y={cursorSheet[1] + 1.3} textAnchor="middle" fontSize={3.6} fontWeight={700} fill="#2563eb">
                  {balloonPick.itemNo}
                </text>
              </g>
            );
          })()}
        </svg>

        {/* Bottom-Right Zoom Pill */}
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-md border border-cad-border bg-cad-panel/95 px-2 py-1 text-[10.5px] shadow-md backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setViewBox((vb) => ({ ...vb, w: vb.w * 1.18, h: vb.h * 1.18 }))}
            title="Zoom Out"
            className="rounded p-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono-num font-semibold text-cad-text">{zoomPct}%</span>
          <button
            type="button"
            onClick={() => setViewBox((vb) => ({ ...vb, w: Math.max(40, vb.w * 0.85), h: Math.max(30, vb.h * 0.85) }))}
            title="Zoom In"
            className="rounded p-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-3.5 w-px bg-cad-border" />
          <button
            type="button"
            onClick={fitSheet}
            title="Fit Sheet (F)"
            className="flex items-center gap-1 rounded px-1 py-0.5 text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-accent"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Bottom Multi-Sheet Tabs Bar */}
      <div className="flex h-8 shrink-0 items-center justify-between border-t border-cad-border bg-cad-panel px-2 text-[11px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {drawing.sheets.map((sh) => {
            const active = sh.id === sheet.id;
            return (
              <div
                key={sh.id}
                className={`group flex items-center gap-1.5 rounded-t border px-2.5 py-1 transition cursor-pointer ${
                  active
                    ? 'border-cad-accent/50 bg-cad-accentSoft font-semibold text-cad-accent'
                    : 'border-transparent text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text'
                }`}
                onClick={() => setActiveSheetId(sh.id)}
              >
                <span>{sh.name}</span>
                <span className="font-mono text-[9.5px] opacity-70">{sh.paper_size}</span>
                {drawing.sheets.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteDrawingSheet(sh.id);
                    }}
                    title="Delete Sheet"
                    className="ml-0.5 hidden rounded p-0.5 text-cad-textSubtle hover:text-red-500 group-hover:inline-flex"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => void addDrawingSheet({ paper_size: 'A3', orientation: 'landscape' })}
            className="ml-1 flex items-center gap-1 rounded border border-cad-border bg-cad-surface px-2 py-0.5 text-[10.5px] font-medium text-cad-textMuted hover:border-cad-accent hover:text-cad-accent"
            title="Add New Drawing Sheet"
          >
            <Plus className="h-3 w-3" />
            New Sheet
          </button>
        </div>
        <div className="hidden items-center gap-2 font-mono text-[10px] text-cad-textSubtle md:flex">
          <span>{sheet.paper_size} ({sheet.width_mm}×{sheet.height_mm} mm)</span>
          <span>·</span>
          <span>{sheet.projection_standard === 'first_angle' ? 'ISO First-Angle' : 'ANSI Third-Angle'}</span>
        </div>
      </div>
    </div>
  );
};
