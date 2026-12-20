import type { FaceMetadata, OriginEntityId } from '../../types/cad';
import type {
  ConstraintType,
  PointRef,
  SketchConstraint,
  SketchEntity,
  SketchPlane,
  SnapResult,
} from '../../types/sketch';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

let uidCounter = 1;
export function nextSketchId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}${Date.now().toString(36).slice(-4)}${uidCounter}`;
}

function normalize3(v: Vec3): Vec3 {
  const m = Math.hypot(v[0], v[1], v[2]);
  if (m < 1e-9) return [0, 0, 1];
  return [v[0] / m, v[1] / m, v[2] / m];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function buildPlaneFromOrigin(originId: OriginEntityId): SketchPlane {
  if (originId === 'PLANE_XZ') {
    return {
      plane_id: 'PLANE_XZ',
      name: 'XZ Plane',
      source_kind: 'origin',
      source_id: 'PLANE_XZ',
      origin: [0, 0, 0],
      normal: [0, -1, 0],
      u_axis: [1, 0, 0],
      v_axis: [0, 0, 1],
    };
  }
  if (originId === 'PLANE_YZ') {
    return {
      plane_id: 'PLANE_YZ',
      name: 'YZ Plane',
      source_kind: 'origin',
      source_id: 'PLANE_YZ',
      origin: [0, 0, 0],
      normal: [1, 0, 0],
      u_axis: [0, 1, 0],
      v_axis: [0, 0, 1],
    };
  }
  return {
    plane_id: 'PLANE_XY',
    name: 'XY Plane',
    source_kind: 'origin',
    source_id: 'PLANE_XY',
    origin: [0, 0, 0],
    normal: [0, 0, 1],
    u_axis: [1, 0, 0],
    v_axis: [0, 1, 0],
  };
}

export function buildPlaneFromFace(face: FaceMetadata): SketchPlane {
  const n = normalize3(face.normal ?? [0, 0, 1]);
  const origin: Vec3 = face.center ?? face.origin ?? [0, 0, 0];
  let u: Vec3;
  if (Math.abs(n[2]) < 0.9) {
    u = normalize3(cross3([0, 0, 1], n));
  } else {
    u = normalize3(cross3([0, 1, 0], n));
  }
  const v = normalize3(cross3(n, u));
  return {
    plane_id: `FACE_${face.face_id}`,
    name: `Planar Face ${face.face_id}`,
    source_kind: 'face',
    source_id: face.face_id,
    origin,
    normal: n,
    u_axis: u,
    v_axis: v,
  };
}

export function planeUvToWorld(plane: SketchPlane, u: number, v: number): Vec3 {
  return [
    plane.origin[0] + u * plane.u_axis[0] + v * plane.v_axis[0],
    plane.origin[1] + u * plane.u_axis[1] + v * plane.v_axis[1],
    plane.origin[2] + u * plane.u_axis[2] + v * plane.v_axis[2],
  ];
}

export function getArcEndpoints(ent: SketchEntity): { start: Vec2; end: Vec2; mid: Vec2 } {
  const cx = ent.cx ?? 0;
  const cy = ent.cy ?? 0;
  const r = Math.abs(ent.r ?? 1);
  const a1 = ent.start_angle ?? 0;
  const a2 = ent.end_angle ?? Math.PI * 0.5;
  let sweep = a2 - a1;
  while (sweep <= 0) sweep += Math.PI * 2;
  const am = a1 + sweep * 0.5;
  return {
    start: [cx + r * Math.cos(a1), cy + r * Math.sin(a1)],
    end: [cx + r * Math.cos(a2), cy + r * Math.sin(a2)],
    mid: [cx + r * Math.cos(am), cy + r * Math.sin(am)],
  };
}

export function getPointRefCoords(ref: PointRef, entities: SketchEntity[]): Vec2 | null {
  if (ref.point_type === 'origin' || ref.entity_id === 'ORIGIN') return [0, 0];
  const ent = entities.find((e) => e.id === ref.entity_id);
  if (!ent) return null;
  if (ent.type === 'line') {
    const x1 = ent.x1 ?? 0;
    const y1 = ent.y1 ?? 0;
    const x2 = ent.x2 ?? 0;
    const y2 = ent.y2 ?? 0;
    if (ref.point_type === 'start') return [x1, y1];
    if (ref.point_type === 'end') return [x2, y2];
    if (ref.point_type === 'mid') return [(x1 + x2) * 0.5, (y1 + y2) * 0.5];
    return [x1, y1];
  }
  if (ent.type === 'circle') {
    return [ent.cx ?? 0, ent.cy ?? 0];
  }
  if (ent.type === 'arc') {
    const pts = getArcEndpoints(ent);
    if (ref.point_type === 'start') return pts.start;
    if (ref.point_type === 'end') return pts.end;
    if (ref.point_type === 'mid') return pts.mid;
    return [ent.cx ?? 0, ent.cy ?? 0];
  }
  if (ent.type === 'point') {
    return [ent.x ?? 0, ent.y ?? 0];
  }
  if (ent.type === 'spline' && ent.points && ent.points.length > 0) {
    return ref.point_type === 'end' ? ent.points[ent.points.length - 1] : ent.points[0];
  }
  return null;
}

export function sampleEntityPolyline(ent: SketchEntity, segments = 48): Vec2[] {
  if (ent.type === 'line') {
    return [
      [ent.x1 ?? 0, ent.y1 ?? 0],
      [ent.x2 ?? 0, ent.y2 ?? 0],
    ];
  }
  if (ent.type === 'circle') {
    const cx = ent.cx ?? 0;
    const cy = ent.cy ?? 0;
    const r = Math.abs(ent.r ?? 1);
    const pts: Vec2[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (2 * Math.PI * i) / segments;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }
  if (ent.type === 'arc') {
    const cx = ent.cx ?? 0;
    const cy = ent.cy ?? 0;
    const r = Math.abs(ent.r ?? 1);
    const a1 = ent.start_angle ?? 0;
    const a2 = ent.end_angle ?? Math.PI * 0.5;
    let sweep = a2 - a1;
    while (sweep <= 0) sweep += Math.PI * 2;
    const steps = Math.max(10, Math.ceil((sweep / (2 * Math.PI)) * segments));
    const pts: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = a1 + (sweep * i) / steps;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }
  if (ent.type === 'spline' && ent.points && ent.points.length >= 2) {
    const ctrl = ent.points;
    if (ctrl.length === 2) return ctrl;
    const out: Vec2[] = [];
    const subdiv = 10;
    for (let i = 0; i < ctrl.length - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)];
      const p1 = ctrl[i];
      const p2 = ctrl[i + 1];
      const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
      for (let s = 0; s < subdiv; s++) {
        const t = s / subdiv;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1[0] +
            (-p0[0] + p2[0]) * t +
            (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const y =
          0.5 *
          (2 * p1[1] +
            (-p0[1] + p2[1]) * t +
            (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        out.push([x, y]);
      }
    }
    out.push(ctrl[ctrl.length - 1]);
    return out;
  }
  return [];
}

export function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function distanceToEntity(pt: Vec2, ent: SketchEntity): number {
  if (ent.type === 'point') {
    return Math.hypot(pt[0] - (ent.x ?? 0), pt[1] - (ent.y ?? 0));
  }
  if (ent.type === 'line') {
    return pointToSegmentDist(pt, [ent.x1 ?? 0, ent.y1 ?? 0], [ent.x2 ?? 0, ent.y2 ?? 0]);
  }
  if (ent.type === 'circle') {
    const d = Math.hypot(pt[0] - (ent.cx ?? 0), pt[1] - (ent.cy ?? 0));
    return Math.abs(d - Math.abs(ent.r ?? 1));
  }
  const poly = sampleEntityPolyline(ent, 40);
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    best = Math.min(best, pointToSegmentDist(pt, poly[i], poly[i + 1]));
  }
  return best;
}

export function findHitEntity(
  pt: Vec2,
  entities: SketchEntity[],
  toleranceMm: number
): SketchEntity | null {
  let best: SketchEntity | null = null;
  let bestDist = toleranceMm;
  for (const ent of entities) {
    const d = distanceToEntity(pt, ent);
    if (d < bestDist) {
      bestDist = d;
      best = ent;
    }
  }
  return best;
}

export function findSnapPoint(
  rawU: number,
  rawV: number,
  entities: SketchEntity[],
  snapToleranceMm: number,
  gridStepMm: number,
  gridSnapEnabled: boolean,
  disableSnap: boolean,
  anchor?: Vec2 | null
): SnapResult {
  if (disableSnap) {
    return { u: rawU, v: rawV, kind: 'none' };
  }

  // 1. Origin snap
  if (Math.hypot(rawU, rawV) <= snapToleranceMm * 1.15) {
    return {
      u: 0,
      v: 0,
      kind: 'origin',
      pointRef: { entity_id: 'ORIGIN', point_type: 'origin' },
    };
  }

  // 2. Priority geometric snaps (endpoints, points, centers, midpoints)
  let bestSnap: SnapResult | null = null;
  let bestDist = snapToleranceMm;

  const consider = (
    u: number,
    v: number,
    kind: SnapResult['kind'],
    pointRef: PointRef,
    priorityBoost = 1.0
  ) => {
    const d = Math.hypot(rawU - u, rawV - v) * priorityBoost;
    if (d < bestDist) {
      bestDist = d;
      bestSnap = { u, v, kind, pointRef };
    }
  };

  for (const ent of entities) {
    if (ent.type === 'line') {
      const x1 = ent.x1 ?? 0;
      const y1 = ent.y1 ?? 0;
      const x2 = ent.x2 ?? 0;
      const y2 = ent.y2 ?? 0;
      consider(x1, y1, 'endpoint', { entity_id: ent.id, point_type: 'start' }, 0.85);
      consider(x2, y2, 'endpoint', { entity_id: ent.id, point_type: 'end' }, 0.85);
      consider((x1 + x2) * 0.5, (y1 + y2) * 0.5, 'midpoint', { entity_id: ent.id, point_type: 'mid' }, 1.0);
    } else if (ent.type === 'circle') {
      consider(ent.cx ?? 0, ent.cy ?? 0, 'center', { entity_id: ent.id, point_type: 'center' }, 0.9);
    } else if (ent.type === 'arc') {
      const pts = getArcEndpoints(ent);
      consider(pts.start[0], pts.start[1], 'endpoint', { entity_id: ent.id, point_type: 'start' }, 0.85);
      consider(pts.end[0], pts.end[1], 'endpoint', { entity_id: ent.id, point_type: 'end' }, 0.85);
      consider(ent.cx ?? 0, ent.cy ?? 0, 'center', { entity_id: ent.id, point_type: 'center' }, 0.95);
    } else if (ent.type === 'point') {
      consider(ent.x ?? 0, ent.y ?? 0, 'point', { entity_id: ent.id, point_type: 'point' }, 0.85);
    } else if (ent.type === 'spline' && ent.points && ent.points.length >= 2) {
      consider(ent.points[0][0], ent.points[0][1], 'endpoint', { entity_id: ent.id, point_type: 'start' }, 0.85);
      const last = ent.points[ent.points.length - 1];
      consider(last[0], last[1], 'endpoint', { entity_id: ent.id, point_type: 'end' }, 0.85);
    }
  }

  if (bestSnap) {
    // Also detect H/V inference relative to drawing anchor
    const s = bestSnap as SnapResult;
    if (anchor) {
      if (Math.abs(s.v - anchor[1]) < 1e-3 && Math.abs(s.u - anchor[0]) > 0.5) {
        s.inferredConstraint = 'horizontal';
        s.guideH = anchor[1];
      } else if (Math.abs(s.u - anchor[0]) < 1e-3 && Math.abs(s.v - anchor[1]) > 0.5) {
        s.inferredConstraint = 'vertical';
        s.guideV = anchor[0];
      }
    }
    return s;
  }

  // 3. Horizontal / Vertical auto-inference from active drawing anchor
  let u = rawU;
  let v = rawV;
  let guideH: number | undefined;
  let guideV: number | undefined;
  let inferred: 'horizontal' | 'vertical' | null = null;
  let kind: SnapResult['kind'] = 'none';

  const hvTol = snapToleranceMm * 0.72;
  if (anchor) {
    const dx = Math.abs(rawU - anchor[0]);
    const dy = Math.abs(rawV - anchor[1]);
    if (dy < hvTol && dx > hvTol) {
      v = anchor[1];
      guideH = anchor[1];
      inferred = 'horizontal';
    } else if (dx < hvTol && dy > hvTol) {
      u = anchor[0];
      guideV = anchor[0];
      inferred = 'vertical';
    }
  }

  // 4. Adaptive Grid Snap
  if (gridSnapEnabled && gridStepMm > 0) {
    if (guideV === undefined) u = Math.round(u / gridStepMm) * gridStepMm;
    if (guideH === undefined) v = Math.round(v / gridStepMm) * gridStepMm;
    kind = 'grid';
  }

  return {
    u: Number(u.toFixed(4)),
    v: Number(v.toFixed(4)),
    kind,
    guideH,
    guideV,
    inferredConstraint: inferred,
  };
}

// ---------------------------------------------------------------------------
// Compound Parametric Creators (Rectangles, 3-Pt Circle, Arcs, Slot, Polygon)
// ---------------------------------------------------------------------------

export function createRectFromCorners(
  p1: Vec2,
  p2: Vec2,
  construction = false,
  p1Ref?: PointRef
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const l1 = nextSketchId('L');
  const l2 = nextSketchId('L');
  const l3 = nextSketchId('L');
  const l4 = nextSketchId('L');

  const entities: SketchEntity[] = [
    { id: l1, type: 'line', construction, projected: false, fixed: false, x1, y1, x2, y2: y1 },
    { id: l2, type: 'line', construction, projected: false, fixed: false, x1: x2, y1, x2, y2 },
    { id: l3, type: 'line', construction, projected: false, fixed: false, x1: x2, y1: y2, x2: x1, y2 },
    { id: l4, type: 'line', construction, projected: false, fixed: false, x1, y1: y2, x2: x1, y2: y1 },
  ];

  const constraints: SketchConstraint[] = [
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l1, point_type: 'end' }, { entity_id: l2, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l2, point_type: 'end' }, { entity_id: l3, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l3, point_type: 'end' }, { entity_id: l4, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l4, point_type: 'end' }, { entity_id: l1, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'horizontal', entity_ids: [l1], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'horizontal', entity_ids: [l3], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'vertical', entity_ids: [l2], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'vertical', entity_ids: [l4], point_refs: [], driving: true },
  ];

  if (p1Ref) {
    constraints.push({
      id: nextSketchId('C'),
      type: 'coincident',
      entity_ids: [],
      point_refs: [{ entity_id: l1, point_type: 'start' }, p1Ref],
      driving: true,
    });
  }

  return { entities, constraints };
}

export function createCenterRectangle(
  center: Vec2,
  corner: Vec2,
  construction = false,
  centerRef?: PointRef
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const hw = Math.abs(corner[0] - center[0]);
  const hh = Math.abs(corner[1] - center[1]);
  const p1: Vec2 = [center[0] - hw, center[1] - hh];
  const p2: Vec2 = [center[0] + hw, center[1] + hh];
  const rect = createRectFromCorners(p1, p2, construction);
  const ptId = nextSketchId('P');
  const centerPt: SketchEntity = {
    id: ptId,
    type: 'point',
    construction: true,
    projected: false,
    fixed: false,
    x: center[0],
    y: center[1],
  };
  const diagId = nextSketchId('L');
  const diag: SketchEntity = {
    id: diagId,
    type: 'line',
    construction: true,
    projected: false,
    fixed: false,
    x1: p1[0],
    y1: p1[1],
    x2: p2[0],
    y2: p2[1],
  };
  const l1 = rect.entities[0].id;
  const l3 = rect.entities[2].id;

  const extraCons: SketchConstraint[] = [
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: diagId, point_type: 'start' }, { entity_id: l1, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: diagId, point_type: 'end' }, { entity_id: l3, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'midpoint', entity_ids: [diagId], point_refs: [{ entity_id: ptId, point_type: 'point' }], driving: true },
  ];
  if (centerRef) {
    extraCons.push({
      id: nextSketchId('C'),
      type: 'coincident',
      entity_ids: [],
      point_refs: [{ entity_id: ptId, point_type: 'point' }, centerRef],
      driving: true,
    });
  }

  return {
    entities: [...rect.entities, diag, centerPt],
    constraints: [...rect.constraints, ...extraCons],
  };
}

export function createRect3Point(
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  construction = false
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const ux = p2[0] - p1[0];
  const uy = p2[1] - p1[1];
  const len = Math.hypot(ux, uy) || 1;
  const nx = -uy / len;
  const ny = ux / len;
  const h = (p3[0] - p2[0]) * nx + (p3[1] - p2[1]) * ny;
  const c3: Vec2 = [p2[0] + nx * h, p2[1] + ny * h];
  const c4: Vec2 = [p1[0] + nx * h, p1[1] + ny * h];

  const l1 = nextSketchId('L');
  const l2 = nextSketchId('L');
  const l3 = nextSketchId('L');
  const l4 = nextSketchId('L');

  const entities: SketchEntity[] = [
    { id: l1, type: 'line', construction, projected: false, fixed: false, x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] },
    { id: l2, type: 'line', construction, projected: false, fixed: false, x1: p2[0], y1: p2[1], x2: c3[0], y2: c3[1] },
    { id: l3, type: 'line', construction, projected: false, fixed: false, x1: c3[0], y1: c3[1], x2: c4[0], y2: c4[1] },
    { id: l4, type: 'line', construction, projected: false, fixed: false, x1: c4[0], y1: c4[1], x2: p1[0], y2: p1[1] },
  ];

  const constraints: SketchConstraint[] = [
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l1, point_type: 'end' }, { entity_id: l2, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l2, point_type: 'end' }, { entity_id: l3, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l3, point_type: 'end' }, { entity_id: l4, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: l4, point_type: 'end' }, { entity_id: l1, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'perpendicular', entity_ids: [l1, l2], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'parallel', entity_ids: [l1, l3], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'parallel', entity_ids: [l2, l4], point_refs: [], driving: true },
  ];

  return { entities, constraints };
}

export function circumcircleFrom3Points(p1: Vec2, p2: Vec2, p3: Vec2): { cx: number; cy: number; r: number } | null {
  const [ax, ay] = p1;
  const [bx, by] = p2;
  const [cx, cy] = p3;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) };
}

export function createArcFrom3Points(pStart: Vec2, pEnd: Vec2, pOnArc: Vec2, construction = false): SketchEntity | null {
  const cc = circumcircleFrom3Points(pStart, pEnd, pOnArc);
  if (!cc || cc.r < 0.1) return null;
  const aS = Math.atan2(pStart[1] - cc.cy, pStart[0] - cc.cx);
  const aE = Math.atan2(pEnd[1] - cc.cy, pEnd[0] - cc.cx);
  const aM = Math.atan2(pOnArc[1] - cc.cy, pOnArc[0] - cc.cx);
  const ccwDelta = (a: number, b: number) => ((b - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);

  let start_angle: number;
  let end_angle: number;
  if (ccwDelta(aS, aM) <= ccwDelta(aS, aE)) {
    start_angle = aS;
    end_angle = aS + ccwDelta(aS, aE);
  } else {
    start_angle = aE;
    end_angle = aE + ccwDelta(aE, aS);
  }

  return {
    id: nextSketchId('A'),
    type: 'arc',
    construction,
    projected: false,
    fixed: false,
    cx: cc.cx,
    cy: cc.cy,
    r: cc.r,
    start_angle,
    end_angle,
  };
}

export function createStraightSlot(
  c1: Vec2,
  c2: Vec2,
  radius: number,
  construction = false
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const dx = c2[0] - c1[0];
  const dy = c2[1] - c1[1];
  const len = Math.hypot(dx, dy);
  const r = Math.max(radius, 1.0);
  if (len < 0.2) {
    return {
      entities: [{ id: nextSketchId('CI'), type: 'circle', construction, projected: false, fixed: false, cx: c1[0], cy: c1[1], r }],
      constraints: [],
    };
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const baseAngle = Math.atan2(dy, dx);

  const lTop = nextSketchId('L');
  const lBot = nextSketchId('L');
  const a1 = nextSketchId('A');
  const a2 = nextSketchId('A');
  const cl = nextSketchId('L');

  const entities: SketchEntity[] = [
    {
      id: lTop,
      type: 'line',
      construction,
      projected: false,
      fixed: false,
      x1: c1[0] + nx * r,
      y1: c1[1] + ny * r,
      x2: c2[0] + nx * r,
      y2: c2[1] + ny * r,
    },
    {
      id: lBot,
      type: 'line',
      construction,
      projected: false,
      fixed: false,
      x1: c2[0] - nx * r,
      y1: c2[1] - ny * r,
      x2: c1[0] - nx * r,
      y2: c1[1] - ny * r,
    },
    {
      id: a2,
      type: 'arc',
      construction,
      projected: false,
      fixed: false,
      cx: c2[0],
      cy: c2[1],
      r,
      start_angle: baseAngle - Math.PI / 2,
      end_angle: baseAngle + Math.PI / 2,
    },
    {
      id: a1,
      type: 'arc',
      construction,
      projected: false,
      fixed: false,
      cx: c1[0],
      cy: c1[1],
      r,
      start_angle: baseAngle + Math.PI / 2,
      end_angle: baseAngle + (3 * Math.PI) / 2,
    },
    {
      id: cl,
      type: 'line',
      construction: true,
      projected: false,
      fixed: false,
      x1: c1[0],
      y1: c1[1],
      x2: c2[0],
      y2: c2[1],
    },
  ];

  const constraints: SketchConstraint[] = [
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: lTop, point_type: 'end' }, { entity_id: a2, point_type: 'end' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: lBot, point_type: 'start' }, { entity_id: a2, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: lBot, point_type: 'end' }, { entity_id: a1, point_type: 'end' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: lTop, point_type: 'start' }, { entity_id: a1, point_type: 'start' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: cl, point_type: 'start' }, { entity_id: a1, point_type: 'center' }], driving: true },
    { id: nextSketchId('C'), type: 'coincident', entity_ids: [], point_refs: [{ entity_id: cl, point_type: 'end' }, { entity_id: a2, point_type: 'center' }], driving: true },
    { id: nextSketchId('C'), type: 'parallel', entity_ids: [lTop, lBot], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'tangent', entity_ids: [lTop, a2], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'tangent', entity_ids: [lBot, a2], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'equal', entity_ids: [a1, a2], point_refs: [], driving: true },
  ];

  return { entities, constraints };
}

export function createRegularPolygon(
  center: Vec2,
  edgePoint: Vec2,
  sides: number,
  inscribed: boolean,
  construction = false
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const n = Math.max(3, Math.min(64, Math.round(sides)));
  const rawR = Math.max(Math.hypot(edgePoint[0] - center[0], edgePoint[1] - center[1]), 1.0);
  const startAngle = Math.atan2(edgePoint[1] - center[1], edgePoint[0] - center[0]);
  const circumR = inscribed ? rawR : rawR / Math.cos(Math.PI / n);
  const angleOffset = inscribed ? startAngle : startAngle - Math.PI / n;

  const verts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = angleOffset + (2 * Math.PI * i) / n;
    verts.push([center[0] + circumR * Math.cos(a), center[1] + circumR * Math.sin(a)]);
  }

  const lineIds: string[] = [];
  const entities: SketchEntity[] = [];
  for (let i = 0; i < n; i++) {
    const id = nextSketchId('L');
    lineIds.push(id);
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    entities.push({
      id,
      type: 'line',
      construction,
      projected: false,
      fixed: false,
      x1: p1[0],
      y1: p1[1],
      x2: p2[0],
      y2: p2[1],
    });
  }

  const refCircleId = nextSketchId('CI');
  entities.push({
    id: refCircleId,
    type: 'circle',
    construction: true,
    projected: false,
    fixed: false,
    cx: center[0],
    cy: center[1],
    r: rawR,
  });

  const constraints: SketchConstraint[] = [];
  for (let i = 0; i < n; i++) {
    constraints.push({
      id: nextSketchId('C'),
      type: 'coincident',
      entity_ids: [],
      point_refs: [
        { entity_id: lineIds[i], point_type: 'end' },
        { entity_id: lineIds[(i + 1) % n], point_type: 'start' },
      ],
      driving: true,
    });
    if (i > 0 && n <= 16) {
      constraints.push({
        id: nextSketchId('C'),
        type: 'equal',
        entity_ids: [lineIds[0], lineIds[i]],
        point_refs: [],
        driving: true,
      });
    }
  }

  return { entities, constraints };
}

// ---------------------------------------------------------------------------
// 2D Modify Tools: Trim, Extend, Offset, 2D Fillet, Mirror, Linear/Circular Pattern
// ---------------------------------------------------------------------------

function lineLineIntersection(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2
): { pt: Vec2; t: number; u: number } | null {
  const rX = a2[0] - a1[0];
  const rY = a2[1] - a1[1];
  const sX = b2[0] - b1[0];
  const sY = b2[1] - b1[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = b1[0] - a1[0];
  const qpY = b1[1] - a1[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  return { pt: [a1[0] + t * rX, a1[1] + t * rY], t, u };
}

function lineCircleIntersections(a1: Vec2, a2: Vec2, cx: number, cy: number, r: number): Array<{ pt: Vec2; t: number }> {
  const dx = a2[0] - a1[0];
  const dy = a2[1] - a1[1];
  const fx = a1[0] - cx;
  const fy = a1[1] - cy;
  const A = dx * dx + dy * dy;
  if (A < 1e-10) return [];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return [];
  const sq = Math.sqrt(Math.max(0, disc));
  const t1 = (-B - sq) / (2 * A);
  const t2 = (-B + sq) / (2 * A);
  const res: Array<{ pt: Vec2; t: number }> = [];
  for (const t of [t1, t2]) {
    res.push({ pt: [a1[0] + t * dx, a1[1] + t * dy], t });
  }
  return res;
}

export function trimEntityAtClick(
  entities: SketchEntity[],
  constraints: SketchConstraint[],
  targetId: string,
  clickPt: Vec2
): { entities: SketchEntity[]; constraints: SketchConstraint[]; changed: boolean } {
  const target = entities.find((e) => e.id === targetId);
  if (!target || target.projected) return { entities, constraints, changed: false };

  if (target.type === 'line') {
    const a1: Vec2 = [target.x1 ?? 0, target.y1 ?? 0];
    const a2: Vec2 = [target.x2 ?? 0, target.y2 ?? 0];
    const dx = a2[0] - a1[0];
    const dy = a2[1] - a1[1];
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return { entities, constraints, changed: false };

    const clickT = Math.max(0, Math.min(1, ((clickPt[0] - a1[0]) * dx + (clickPt[1] - a1[1]) * dy) / lenSq));
    const ts: number[] = [0, 1];

    for (const other of entities) {
      if (other.id === target.id) continue;
      if (other.type === 'line') {
        const hit = lineLineIntersection(a1, a2, [other.x1 ?? 0, other.y1 ?? 0], [other.x2 ?? 0, other.y2 ?? 0]);
        if (hit && hit.t > 1e-3 && hit.t < 1 - 1e-3 && hit.u >= -1e-3 && hit.u <= 1 + 1e-3) {
          ts.push(hit.t);
        }
      } else if (other.type === 'circle' || other.type === 'arc') {
        const hits = lineCircleIntersections(a1, a2, other.cx ?? 0, other.cy ?? 0, Math.abs(other.r ?? 1));
        for (const h of hits) {
          if (h.t > 1e-3 && h.t < 1 - 1e-3) ts.push(h.t);
        }
      }
    }

    ts.sort((a, b) => a - b);
    // Find sub-interval [tL, tR] containing clickT
    let segIdx = 0;
    for (let i = 0; i < ts.length - 1; i++) {
      if (clickT >= ts[i] - 1e-6 && clickT <= ts[i + 1] + 1e-6) {
        segIdx = i;
        break;
      }
    }

    // If no interior intersections, delete entire segment
    if (ts.length === 2) {
      return {
        entities: entities.filter((e) => e.id !== target.id),
        constraints: constraints.filter(
          (c) => !c.entity_ids.includes(target.id) && !c.point_refs.some((p) => p.entity_id === target.id)
        ),
        changed: true,
      };
    }

    const ptAt = (t: number): Vec2 => [a1[0] + t * dx, a1[1] + t * dy];
    const replacements: SketchEntity[] = [];
    if (segIdx > 0) {
      const pStart = ptAt(0);
      const pEnd = ptAt(ts[segIdx]);
      replacements.push({ ...target, id: nextSketchId('L'), x1: pStart[0], y1: pStart[1], x2: pEnd[0], y2: pEnd[1] });
    }
    if (segIdx < ts.length - 2) {
      const pStart = ptAt(ts[segIdx + 1]);
      const pEnd = ptAt(1);
      replacements.push({ ...target, id: nextSketchId('L'), x1: pStart[0], y1: pStart[1], x2: pEnd[0], y2: pEnd[1] });
    }

    return {
      entities: [...entities.filter((e) => e.id !== target.id), ...replacements],
      constraints: constraints.filter(
        (c) => !c.entity_ids.includes(target.id) && !c.point_refs.some((p) => p.entity_id === target.id)
      ),
      changed: true,
    };
  }

  // Circle / Arc trim: split at line intersections or remove whole entity if none
  if (target.type === 'circle' || target.type === 'arc') {
    const cx = target.cx ?? 0;
    const cy = target.cy ?? 0;
    const r = Math.abs(target.r ?? 1);
    const angles: number[] = [];
    const normAng = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

    for (const other of entities) {
      if (other.id === target.id) continue;
      if (other.type === 'line') {
        const hits = lineCircleIntersections([other.x1 ?? 0, other.y1 ?? 0], [other.x2 ?? 0, other.y2 ?? 0], cx, cy, r);
        for (const h of hits) {
          if (h.t >= -1e-3 && h.t <= 1 + 1e-3) {
            angles.push(normAng(Math.atan2(h.pt[1] - cy, h.pt[0] - cx)));
          }
        }
      }
    }

    if (target.type === 'circle' && angles.length >= 2) {
      angles.sort((a, b) => a - b);
      const clickAng = normAng(Math.atan2(clickPt[1] - cy, clickPt[0] - cx));
      let removeIdx = angles.length - 1;
      for (let i = 0; i < angles.length - 1; i++) {
        if (clickAng >= angles[i] && clickAng <= angles[i + 1]) {
          removeIdx = i;
          break;
        }
      }
      const nextIdx = (removeIdx + 1) % angles.length;
      const keepStart = angles[nextIdx];
      let keepEnd = angles[removeIdx];
      if (keepEnd <= keepStart) keepEnd += Math.PI * 2;
      const arc: SketchEntity = {
        id: nextSketchId('A'),
        type: 'arc',
        construction: target.construction,
        projected: false,
        fixed: false,
        cx,
        cy,
        r,
        start_angle: keepStart,
        end_angle: keepEnd,
      };
      return {
        entities: [...entities.filter((e) => e.id !== target.id), arc],
        constraints: constraints.filter(
          (c) => !c.entity_ids.includes(target.id) && !c.point_refs.some((p) => p.entity_id === target.id)
        ),
        changed: true,
      };
    }

    return {
      entities: entities.filter((e) => e.id !== target.id),
      constraints: constraints.filter(
        (c) => !c.entity_ids.includes(target.id) && !c.point_refs.some((p) => p.entity_id === target.id)
      ),
      changed: true,
    };
  }

  return { entities, constraints, changed: false };
}

export function extendEntityAtClick(
  entities: SketchEntity[],
  targetId: string,
  clickPt: Vec2
): { entities: SketchEntity[]; changed: boolean } {
  const target = entities.find((e) => e.id === targetId);
  if (!target || target.type !== 'line' || target.projected) return { entities, changed: false };

  const p1: Vec2 = [target.x1 ?? 0, target.y1 ?? 0];
  const p2: Vec2 = [target.x2 ?? 0, target.y2 ?? 0];
  const extendEnd = Math.hypot(clickPt[0] - p2[0], clickPt[1] - p2[1]) < Math.hypot(clickPt[0] - p1[0], clickPt[1] - p1[1]);

  let bestT = Infinity;
  let bestPt: Vec2 | null = null;

  for (const other of entities) {
    if (other.id === target.id) continue;
    if (other.type === 'line') {
      const hit = lineLineIntersection(p1, p2, [other.x1 ?? 0, other.y1 ?? 0], [other.x2 ?? 0, other.y2 ?? 0]);
      if (!hit || hit.u < -1e-3 || hit.u > 1 + 1e-3) continue;
      if (extendEnd && hit.t > 1 + 1e-3 && hit.t < bestT) {
        bestT = hit.t;
        bestPt = hit.pt;
      } else if (!extendEnd && hit.t < -1e-3 && Math.abs(hit.t) < bestT) {
        bestT = Math.abs(hit.t);
        bestPt = hit.pt;
      }
    } else if (other.type === 'circle' || other.type === 'arc') {
      const hits = lineCircleIntersections(p1, p2, other.cx ?? 0, other.cy ?? 0, Math.abs(other.r ?? 1));
      for (const h of hits) {
        if (extendEnd && h.t > 1 + 1e-3 && h.t < bestT) {
          bestT = h.t;
          bestPt = h.pt;
        } else if (!extendEnd && h.t < -1e-3 && Math.abs(h.t) < bestT) {
          bestT = Math.abs(h.t);
          bestPt = h.pt;
        }
      }
    }
  }

  if (!bestPt) return { entities, changed: false };

  const updated = entities.map((e) => {
    if (e.id !== target.id) return e;
    return extendEnd
      ? { ...e, x2: bestPt![0], y2: bestPt![1] }
      : { ...e, x1: bestPt![0], y1: bestPt![1] };
  });
  return { entities: updated, changed: true };
}

export function offsetSelectedEntities(
  entities: SketchEntity[],
  selectedIds: string[],
  distance: number
): SketchEntity[] {
  const created: SketchEntity[] = [];
  for (const id of selectedIds) {
    const ent = entities.find((e) => e.id === id);
    if (!ent) continue;
    if (ent.type === 'line') {
      const x1 = ent.x1 ?? 0;
      const y1 = ent.y1 ?? 0;
      const x2 = ent.x2 ?? 0;
      const y2 = ent.y2 ?? 0;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      created.push({
        id: nextSketchId('L'),
        type: 'line',
        construction: ent.construction,
        projected: false,
        fixed: false,
        x1: x1 + nx * distance,
        y1: y1 + ny * distance,
        x2: x2 + nx * distance,
        y2: y2 + ny * distance,
      });
    } else if (ent.type === 'circle') {
      const nextR = Math.max(0.5, Math.abs(ent.r ?? 1) + distance);
      created.push({
        id: nextSketchId('CI'),
        type: 'circle',
        construction: ent.construction,
        projected: false,
        fixed: false,
        cx: ent.cx ?? 0,
        cy: ent.cy ?? 0,
        r: nextR,
      });
    } else if (ent.type === 'arc') {
      const nextR = Math.max(0.5, Math.abs(ent.r ?? 1) + distance);
      created.push({
        id: nextSketchId('A'),
        type: 'arc',
        construction: ent.construction,
        projected: false,
        fixed: false,
        cx: ent.cx ?? 0,
        cy: ent.cy ?? 0,
        r: nextR,
        start_angle: ent.start_angle ?? 0,
        end_angle: ent.end_angle ?? Math.PI * 0.5,
      });
    }
  }
  return created;
}

export function filletTwoLines2D(
  entities: SketchEntity[],
  constraints: SketchConstraint[],
  lineIdA: string,
  lineIdB: string,
  radius: number
): { entities: SketchEntity[]; constraints: SketchConstraint[]; ok: boolean; error?: string } {
  const la = entities.find((e) => e.id === lineIdA && e.type === 'line');
  const lb = entities.find((e) => e.id === lineIdB && e.type === 'line');
  if (!la || !lb) return { entities, constraints, ok: false, error: 'Select two lines to fillet.' };

  const a1: Vec2 = [la.x1 ?? 0, la.y1 ?? 0];
  const a2: Vec2 = [la.x2 ?? 0, la.y2 ?? 0];
  const b1: Vec2 = [lb.x1 ?? 0, lb.y1 ?? 0];
  const b2: Vec2 = [lb.x2 ?? 0, lb.y2 ?? 0];

  const inter = lineLineIntersection(a1, a2, b1, b2);
  if (!inter) return { entities, constraints, ok: false, error: 'Lines are parallel.' };
  const corner = inter.pt;

  // Determine which end of each line is farther from the corner (kept end)
  const aFar = Math.hypot(a1[0] - corner[0], a1[1] - corner[1]) >= Math.hypot(a2[0] - corner[0], a2[1] - corner[1]) ? a1 : a2;
  const bFar = Math.hypot(b1[0] - corner[0], b1[1] - corner[1]) >= Math.hypot(b2[0] - corner[0], b2[1] - corner[1]) ? b1 : b2;
  const aTrimEnd: 'start' | 'end' = aFar === a1 ? 'end' : 'start';
  const bTrimEnd: 'start' | 'end' = bFar === b1 ? 'end' : 'start';

  const da: Vec2 = [aFar[0] - corner[0], aFar[1] - corner[1]];
  const db: Vec2 = [bFar[0] - corner[0], bFar[1] - corner[1]];
  const lenA = Math.hypot(da[0], da[1]);
  const lenB = Math.hypot(db[0], db[1]);
  if (lenA < 1e-4 || lenB < 1e-4) return { entities, constraints, ok: false, error: 'Degenerate line.' };

  const ua: Vec2 = [da[0] / lenA, da[1] / lenA];
  const ub: Vec2 = [db[0] / lenB, db[1] / lenB];
  const dot = Math.max(-0.9999, Math.min(0.9999, ua[0] * ub[0] + ua[1] * ub[1]));
  const theta = Math.acos(dot);
  const halfTheta = theta / 2;
  const trimDist = radius / Math.tan(halfTheta);

  if (trimDist >= Math.min(lenA, lenB) * 0.98) {
    return { entities, constraints, ok: false, error: 'Fillet radius too large for selected segments.' };
  }

  const tA: Vec2 = [corner[0] + ua[0] * trimDist, corner[1] + ua[1] * trimDist];
  const tB: Vec2 = [corner[0] + ub[0] * trimDist, corner[1] + ub[1] * trimDist];

  const bisX = ua[0] + ub[0];
  const bisY = ua[1] + ub[1];
  const bisLen = Math.hypot(bisX, bisY) || 1;
  const centerDist = radius / Math.sin(halfTheta);
  const cx = corner[0] + (bisX / bisLen) * centerDist;
  const cy = corner[1] + (bisY / bisLen) * centerDist;

  const angA = Math.atan2(tA[1] - cy, tA[0] - cx);
  const angB = Math.atan2(tB[1] - cy, tB[0] - cx);
  const ccwDelta = (x: number, y: number) => ((y - x) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  let start_angle: number;
  let end_angle: number;
  let aArcEnd: 'start' | 'end';
  let bArcEnd: 'start' | 'end';

  if (ccwDelta(angA, angB) < Math.PI) {
    start_angle = angA;
    end_angle = angA + ccwDelta(angA, angB);
    aArcEnd = 'start';
    bArcEnd = 'end';
  } else {
    start_angle = angB;
    end_angle = angB + ccwDelta(angB, angA);
    aArcEnd = 'end';
    bArcEnd = 'start';
  }

  const arcId = nextSketchId('A');
  const arc: SketchEntity = {
    id: arcId,
    type: 'arc',
    construction: false,
    projected: false,
    fixed: false,
    cx,
    cy,
    r: radius,
    start_angle,
    end_angle,
  };

  const nextEntities = entities.map((e) => {
    if (e.id === la.id) {
      return aTrimEnd === 'end' ? { ...e, x2: tA[0], y2: tA[1] } : { ...e, x1: tA[0], y1: tA[1] };
    }
    if (e.id === lb.id) {
      return bTrimEnd === 'end' ? { ...e, x2: tB[0], y2: tB[1] } : { ...e, x1: tB[0], y1: tB[1] };
    }
    return e;
  });
  nextEntities.push(arc);

  // Remove old corner coincident constraint between la & lb if present
  const filteredCons = constraints.filter(
    (c) =>
      !(
        c.type === 'coincident' &&
        c.point_refs.some((p) => p.entity_id === la.id) &&
        c.point_refs.some((p) => p.entity_id === lb.id)
      )
  );

  const newCons: SketchConstraint[] = [
    {
      id: nextSketchId('C'),
      type: 'coincident',
      entity_ids: [],
      point_refs: [
        { entity_id: la.id, point_type: aTrimEnd },
        { entity_id: arcId, point_type: aArcEnd },
      ],
      driving: true,
    },
    {
      id: nextSketchId('C'),
      type: 'coincident',
      entity_ids: [],
      point_refs: [
        { entity_id: lb.id, point_type: bTrimEnd },
        { entity_id: arcId, point_type: bArcEnd },
      ],
      driving: true,
    },
    { id: nextSketchId('C'), type: 'tangent', entity_ids: [la.id, arcId], point_refs: [], driving: true },
    { id: nextSketchId('C'), type: 'tangent', entity_ids: [lb.id, arcId], point_refs: [], driving: true },
    { id: nextSketchId('D'), type: 'radius', entity_ids: [arcId], point_refs: [], value: radius, driving: true },
  ];

  return { entities: nextEntities, constraints: [...filteredCons, ...newCons], ok: true };
}

export function mirrorEntitiesAcrossLine(
  entities: SketchEntity[],
  targetIds: string[],
  axisLineId: string
): { entities: SketchEntity[]; constraints: SketchConstraint[] } {
  const axis = entities.find((e) => e.id === axisLineId && e.type === 'line');
  if (!axis) return { entities: [], constraints: [] };

  const ax1 = axis.x1 ?? 0;
  const ay1 = axis.y1 ?? 0;
  const dx = (axis.x2 ?? 0) - ax1;
  const dy = (axis.y2 ?? 0) - ay1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return { entities: [], constraints: [] };

  const reflectPt = (p: Vec2): Vec2 => {
    const t = ((p[0] - ax1) * dx + (p[1] - ay1) * dy) / lenSq;
    const projX = ax1 + t * dx;
    const projY = ay1 + t * dy;
    return [2 * projX - p[0], 2 * projY - p[1]];
  };

  const created: SketchEntity[] = [];
  const cons: SketchConstraint[] = [];

  for (const tid of targetIds) {
    if (tid === axisLineId) continue;
    const ent = entities.find((e) => e.id === tid);
    if (!ent) continue;

    if (ent.type === 'line') {
      const m1 = reflectPt([ent.x1 ?? 0, ent.y1 ?? 0]);
      const m2 = reflectPt([ent.x2 ?? 0, ent.y2 ?? 0]);
      const nid = nextSketchId('L');
      created.push({
        id: nid,
        type: 'line',
        construction: ent.construction,
        projected: false,
        fixed: false,
        x1: m1[0],
        y1: m1[1],
        x2: m2[0],
        y2: m2[1],
      });
      cons.push(
        {
          id: nextSketchId('C'),
          type: 'symmetric',
          entity_ids: [axisLineId],
          point_refs: [
            { entity_id: ent.id, point_type: 'start' },
            { entity_id: nid, point_type: 'start' },
          ],
          driving: true,
        },
        {
          id: nextSketchId('C'),
          type: 'symmetric',
          entity_ids: [axisLineId],
          point_refs: [
            { entity_id: ent.id, point_type: 'end' },
            { entity_id: nid, point_type: 'end' },
          ],
          driving: true,
        }
      );
    } else if (ent.type === 'circle') {
      const mc = reflectPt([ent.cx ?? 0, ent.cy ?? 0]);
      const nid = nextSketchId('CI');
      created.push({
        id: nid,
        type: 'circle',
        construction: ent.construction,
        projected: false,
        fixed: false,
        cx: mc[0],
        cy: mc[1],
        r: ent.r ?? 1,
      });
      cons.push(
        {
          id: nextSketchId('C'),
          type: 'symmetric',
          entity_ids: [axisLineId],
          point_refs: [
            { entity_id: ent.id, point_type: 'center' },
            { entity_id: nid, point_type: 'center' },
          ],
          driving: true,
        },
        { id: nextSketchId('C'), type: 'equal', entity_ids: [ent.id, nid], point_refs: [], driving: true }
      );
    } else if (ent.type === 'point') {
      const mp = reflectPt([ent.x ?? 0, ent.y ?? 0]);
      const nid = nextSketchId('P');
      created.push({
        id: nid,
        type: 'point',
        construction: ent.construction,
        projected: false,
        fixed: false,
        x: mp[0],
        y: mp[1],
      });
      cons.push({
        id: nextSketchId('C'),
        type: 'symmetric',
        entity_ids: [axisLineId],
        point_refs: [
          { entity_id: ent.id, point_type: 'point' },
          { entity_id: nid, point_type: 'point' },
        ],
        driving: true,
      });
    } else if (ent.type === 'arc') {
      const pts = getArcEndpoints(ent);
      const ms = reflectPt(pts.start);
      const me = reflectPt(pts.end);
      const mm = reflectPt(pts.mid);
      const arc = createArcFrom3Points(ms, me, mm, ent.construction);
      if (arc) created.push(arc);
    }
  }

  return { entities: created, constraints: cons };
}

export function cloneEntityTranslated(ent: SketchEntity, dx: number, dy: number): SketchEntity {
  const id = nextSketchId(ent.type === 'circle' ? 'CI' : ent.type[0].toUpperCase());
  if (ent.type === 'line') {
    return { ...ent, id, projected: false, fixed: false, x1: (ent.x1 ?? 0) + dx, y1: (ent.y1 ?? 0) + dy, x2: (ent.x2 ?? 0) + dx, y2: (ent.y2 ?? 0) + dy };
  }
  if (ent.type === 'circle' || ent.type === 'arc') {
    return { ...ent, id, projected: false, fixed: false, cx: (ent.cx ?? 0) + dx, cy: (ent.cy ?? 0) + dy };
  }
  if (ent.type === 'point') {
    return { ...ent, id, projected: false, fixed: false, x: (ent.x ?? 0) + dx, y: (ent.y ?? 0) + dy };
  }
  if (ent.type === 'spline' && ent.points) {
    return { ...ent, id, projected: false, fixed: false, points: ent.points.map(([x, y]) => [x + dx, y + dy]) };
  }
  return { ...ent, id, projected: false, fixed: false };
}

export function cloneEntityRotated(ent: SketchEntity, cx: number, cy: number, angleRad: number): SketchEntity {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const rot = (x: number, y: number): Vec2 => [
    cx + (x - cx) * cos - (y - cy) * sin,
    cy + (x - cx) * sin + (y - cy) * cos,
  ];
  const id = nextSketchId(ent.type === 'circle' ? 'CI' : ent.type[0].toUpperCase());
  if (ent.type === 'line') {
    const p1 = rot(ent.x1 ?? 0, ent.y1 ?? 0);
    const p2 = rot(ent.x2 ?? 0, ent.y2 ?? 0);
    return { ...ent, id, projected: false, fixed: false, x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] };
  }
  if (ent.type === 'circle') {
    const c = rot(ent.cx ?? 0, ent.cy ?? 0);
    return { ...ent, id, projected: false, fixed: false, cx: c[0], cy: c[1] };
  }
  if (ent.type === 'arc') {
    const c = rot(ent.cx ?? 0, ent.cy ?? 0);
    return {
      ...ent,
      id,
      projected: false,
      fixed: false,
      cx: c[0],
      cy: c[1],
      start_angle: (ent.start_angle ?? 0) + angleRad,
      end_angle: (ent.end_angle ?? 0) + angleRad,
    };
  }
  if (ent.type === 'point') {
    const p = rot(ent.x ?? 0, ent.y ?? 0);
    return { ...ent, id, projected: false, fixed: false, x: p[0], y: p[1] };
  }
  if (ent.type === 'spline' && ent.points) {
    return { ...ent, id, projected: false, fixed: false, points: ent.points.map(([x, y]) => rot(x, y)) };
  }
  return { ...ent, id, projected: false, fixed: false };
}

export const CONSTRAINT_GLYPH: Record<ConstraintType, string> = {
  coincident: '●',
  horizontal: 'H',
  vertical: 'V',
  parallel: '∥',
  perpendicular: '⊥',
  tangent: 'T',
  concentric: '◎',
  equal: '=',
  midpoint: 'M',
  symmetric: '⫯',
  fix: '⏚',
  distance: 'D',
  horizontal_distance: 'Dx',
  vertical_distance: 'Dy',
  radius: 'R',
  diameter: 'Ø',
  angle: '∠',
};

export function isDimensionConstraint(type: ConstraintType): boolean {
  return (
    type === 'distance' ||
    type === 'horizontal_distance' ||
    type === 'vertical_distance' ||
    type === 'radius' ||
    type === 'diameter' ||
    type === 'angle'
  );
}
