import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  buildPlaneFromFace,
  buildPlaneFromOrigin,
  planeUvToWorld,
  sampleEntityPolyline,
} from '../modes/sketch/sketchMath';
import { entityKey, useCadStore } from '../state/useCadStore';
import type {
  DisplayStyle,
  OriginEntityId,
  PartResponse,
  SelectedEntity,
  SelectionFilter,
  TessellatedBody,
  ThemeMode,
} from '../types/cad';
import type { DragHandleSpec, TopologyRef, WorkPlaneData } from '../types/features';
import type { PbrAppearance } from '../types/materials';
import type { SketchDocument, SketchPlane } from '../types/sketch';
import { publishCameraQuaternion } from './cameraSync';
import { notifySketchProjectionChanged, registerSketchBridge } from './sketchPlaneBridge';

interface FaceRenderEntry {
  faceId: string;
  bodyId: string;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseAppearance: PbrAppearance;
}

interface EdgeRenderEntry {
  edgeId: string;
  bodyId: string;
  line: THREE.Line;
  lineMat: THREE.LineBasicMaterial;
  hiddenLine: THREE.Line;
  hiddenMat: THREE.LineBasicMaterial;
  hitMesh: THREE.Mesh;
}

interface VertexRenderEntry {
  vertexId: string;
  bodyId: string;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

interface OriginRenderEntry {
  id: OriginEntityId;
  mesh: THREE.Mesh;
  border?: THREE.LineSegments;
  baseColor: number;
  baseOpacity: number;
}

interface CameraAnimation {
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromUp: THREE.Vector3;
  toUp: THREE.Vector3;
  fromOrthoSize: number;
  toOrthoSize: number;
}

const LIGHT_PALETTE = {
  faceBase: 0xcbd2dc,
  faceHover: 0x60a5fa,
  faceSelected: 0x2563eb,
  faceFeatureHover: 0x93c5fd,
  edgeBase: 0x1c2430,
  edgeHidden: 0x64748b,
  edgeHover: 0x3b82f6,
  edgeSelected: 0x1d4ed8,
  vertexBase: 0x334155,
  vertexHover: 0x3b82f6,
  vertexSelected: 0x2563eb,
  gridMajor: 0xc5cedb,
  gridMinor: 0xdce2ec,
};

const DARK_PALETTE = {
  faceBase: 0x9aa6b8,
  faceHover: 0x60a5fa,
  faceSelected: 0x3b82f6,
  faceFeatureHover: 0x60a5fa,
  edgeBase: 0x0f141c,
  edgeHidden: 0x94a3b8,
  edgeHover: 0x60a5fa,
  edgeSelected: 0x93c5fd,
  vertexBase: 0xcbd5e1,
  vertexHover: 0x60a5fa,
  vertexSelected: 0x3b82f6,
  gridMajor: 0x2c3444,
  gridMinor: 0x212734,
};

const HOME_DIRECTION = new THREE.Vector3(0.72, -0.78, 0.56).normalize();
const WORLD_Z_UP = new THREE.Vector3(0, 0, 1);

function createStudioEnvironment(renderer: THREE.WebGLRenderer, theme: ThemeMode): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(theme === 'light' ? 0xeef2f7 : 0x1c212c);

  const panels: Array<{ pos: [number, number, number]; scale: [number, number, number]; color: number }> =
    theme === 'light'
      ? [
          { pos: [0, 0, 12], scale: [18, 18, 0.5], color: 0xffffff },
          { pos: [12, -10, 6], scale: [10, 10, 0.5], color: 0xfffbf4 },
          { pos: [-12, 8, 4], scale: [12, 8, 0.5], color: 0xe6effc },
          { pos: [0, 12, -6], scale: [14, 8, 0.5], color: 0xd9e1ec },
        ]
      : [
          { pos: [0, 0, 12], scale: [16, 16, 0.5], color: 0x7c8aa3 },
          { pos: [12, -10, 6], scale: [10, 10, 0.5], color: 0xcbd5e1 },
          { pos: [-12, 8, 4], scale: [10, 8, 0.5], color: 0x4b6387 },
          { pos: [0, 12, -6], scale: [12, 8, 0.5], color: 0x242b38 },
        ];

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  for (const p of panels) {
    const mat = new THREE.MeshBasicMaterial({ color: p.color });
    const mesh = new THREE.Mesh(boxGeo, mat);
    mesh.position.set(...p.pos);
    mesh.scale.set(...p.scale);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }

  const renderTarget = pmrem.fromScene(envScene, 0.04);
  boxGeo.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
      obj.material.dispose();
    }
  });
  pmrem.dispose();
  return renderTarget.texture;
}

function createEdgeHitGeometry(points: number[], radius: number): THREE.BufferGeometry {
  const count = Math.floor(points.length / 3);
  if (count < 2) return new THREE.BufferGeometry();

  if (count === 2) {
    const start = new THREE.Vector3(points[0], points[1], points[2]);
    const end = new THREE.Vector3(points[3], points[4], points[5]);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 1e-5) return new THREE.BufferGeometry();
    const cyl = new THREE.CylinderGeometry(radius, radius, len, 6, 1, false);
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    cyl.applyMatrix4(mat);
    return cyl;
  }

  const curvePath = new THREE.CurvePath<THREE.Vector3>();
  let prev = new THREE.Vector3(points[0], points[1], points[2]);
  for (let i = 1; i < count; i++) {
    const curr = new THREE.Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
    if (curr.distanceToSquared(prev) > 1e-8) {
      curvePath.add(new THREE.LineCurve3(prev, curr));
      prev = curr;
    }
  }
  if (curvePath.curves.length === 0) return new THREE.BufferGeometry();
  const tubularSegments = Math.min(Math.max(count * 2, 16), 96);
  return new THREE.TubeGeometry(curvePath, tubularSegments, radius, 6, false);
}

function disposeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else if (obj.material) {
          obj.material.dispose();
        }
      }
    });
  }
}

function buildSketchPlaneMatrix(plane: SketchPlane): THREE.Matrix4 {
  const u = new THREE.Vector3(...plane.u_axis).normalize();
  const v = new THREE.Vector3(...plane.v_axis).normalize();
  const n = new THREE.Vector3(...plane.normal).normalize();
  const o = new THREE.Vector3(...plane.origin);
  const m = new THREE.Matrix4().makeBasis(u, v, n);
  m.setPosition(o);
  return m;
}

function build3DSketchGroup(sk: SketchDocument, theme: ThemeMode, isActive: boolean): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `Sketch3D_${sk.id}`;

  const normalOffset = isActive ? 0.14 : 0.1;
  const nVec = new THREE.Vector3(...sk.plane.normal).normalize().multiplyScalar(normalOffset);

  // 1. Closed watertight profiles (subtle translucent cobalt fill in 3D!)
  const planeMat = buildSketchPlaneMatrix(sk.plane);
  for (const prof of sk.profiles) {
    if (prof.outer.length < 3) continue;
    const shape = new THREE.Shape(prof.outer.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const hole of prof.holes) {
      if (hole.length >= 3) {
        shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
      }
    }
    const geo = new THREE.ShapeGeometry(shape);
    geo.applyMatrix4(planeMat);
    geo.translate(nVec.x, nVec.y, nVec.z);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      transparent: true,
      opacity: isActive ? 0.13 : 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;
    grp.add(mesh);
  }

  // 2. Sketch curve polylines
  for (const ent of sk.entities) {
    const status = sk.entity_status?.[ent.id] ?? 'under';
    let colorHex = 0x2563eb;
    if (ent.projected) {
      colorHex = 0x9333ea;
    } else if (ent.construction) {
      colorHex = 0xd97706;
    } else if (status === 'over') {
      colorHex = 0xdc2626;
    } else if (status === 'fully' || status === 'fixed') {
      colorHex = theme === 'light' ? 0x141923 : 0xe8edf5;
    }

    if (ent.type === 'point') {
      const w = planeUvToWorld(sk.plane, ent.x ?? 0, ent.y ?? 0);
      const ptGeo = new THREE.SphereGeometry(0.65, 10, 8);
      const ptMat = new THREE.MeshBasicMaterial({ color: colorHex });
      const ptMesh = new THREE.Mesh(ptGeo, ptMat);
      ptMesh.position.set(w[0] + nVec.x, w[1] + nVec.y, w[2] + nVec.z);
      grp.add(ptMesh);
      continue;
    }

    const poly = sampleEntityPolyline(ent, 48);
    if (poly.length < 2) continue;
    const pts3 = poly.map(([u, v]) => {
      const w = planeUvToWorld(sk.plane, u, v);
      return new THREE.Vector3(w[0] + nVec.x, w[1] + nVec.y, w[2] + nVec.z);
    });
    const geo = new THREE.BufferGeometry().setFromPoints(pts3);
    const mat = ent.construction
      ? new THREE.LineDashedMaterial({
          color: colorHex,
          dashSize: 2.5,
          gapSize: 1.5,
          transparent: true,
          opacity: isActive ? 0.85 : 0.65,
        })
      : new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: isActive ? 0.96 : 0.82,
        });
    const line = new THREE.Line(geo, mat);
    if (ent.construction) line.computeLineDistances();
    line.renderOrder = 5;
    grp.add(line);
  }

  return grp;
}

function computeDragHandleSpec(
  part: PartResponse | null,
  dlg: { featureType: string; params: Record<string, unknown> } | null
): DragHandleSpec | null {
  if (!part || !dlg) return null;
  const ft = dlg.featureType;
  const p = dlg.params;

  if (ft === 'extrude') {
    const sk = part.sketches.find((s) => s.id === p.sketch_id);
    if (!sk) return null;
    const extent = String(p.extent_type ?? 'distance');
    if (extent === 'through_all' || extent === 'to_face') return null;
    const dirSign = Number(p.direction ?? 1) >= 0 ? 1 : -1;
    const val = Number(p.distance ?? 20);
    if (!Number.isFinite(val)) return null;
    return {
      origin: sk.plane.origin,
      direction: [sk.plane.normal[0] * dirSign, sk.plane.normal[1] * dirSign, sk.plane.normal[2] * dirSign],
      value: val,
      paramKey: 'distance',
      min: 0.5,
      max: 300,
      label: `${val.toFixed(1)} mm`,
    };
  }

  if (ft === 'work_plane' && String(p.mode ?? 'offset') === 'offset') {
    const baseRef = p.base_ref as TopologyRef | undefined;
    let origin: [number, number, number] = [0, 0, 0];
    let normal: [number, number, number] = [0, 0, 1];
    if (baseRef?.kind === 'origin') {
      if (baseRef.entity_id === 'PLANE_XZ') normal = [0, -1, 0];
      else if (baseRef.entity_id === 'PLANE_YZ') normal = [1, 0, 0];
    } else if (baseRef?.kind === 'face') {
      const f = part.bodies[0]?.faces.find((x) => x.face_id === baseRef.entity_id);
      if (f) {
        origin = f.metadata.center;
        normal = f.metadata.normal ?? [0, 0, 1];
      }
    } else if (baseRef?.kind === 'work_plane') {
      const wp = part.work_planes.find((x) => x.id === baseRef.entity_id);
      if (wp) {
        origin = wp.origin;
        normal = wp.normal;
      }
    }
    const val = Number(p.offset ?? 25);
    if (!Number.isFinite(val)) return null;
    return {
      origin,
      direction: normal,
      value: val,
      paramKey: 'offset',
      min: -200,
      max: 200,
      label: `${val.toFixed(1)} mm`,
    };
  }

  if (ft === 'hole' && String(p.depth_mode ?? 'through_all') === 'blind') {
    const faceRef = p.face_ref as TopologyRef | undefined;
    const f = faceRef ? part.bodies[0]?.faces.find((x) => x.face_id === faceRef.entity_id) : null;
    if (!f || !f.metadata.normal) return null;
    const val = Number(p.depth ?? 18);
    if (!Number.isFinite(val)) return null;
    return {
      origin: f.metadata.center,
      direction: [-f.metadata.normal[0], -f.metadata.normal[1], -f.metadata.normal[2]],
      value: val,
      paramKey: 'depth',
      min: 1,
      max: 200,
      label: `${val.toFixed(1)} mm`,
    };
  }

  return null;
}

export const CadViewport: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const part = useCadStore((s) => s.part);
  const theme = useCadStore((s) => s.theme);
  const displayStyle = useCadStore((s) => s.displayStyle);
  const projectionMode = useCadStore((s) => s.projectionMode);
  const showOriginPlanes = useCadStore((s) => s.showOriginPlanes);
  const showOriginAxes = useCadStore((s) => s.showOriginAxes);
  const showVertices = useCadStore((s) => s.showVertices);
  const bodyVisibility = useCadStore((s) => s.bodyVisibility);
  const sketchVisibility = useCadStore((s) => s.sketchVisibility);
  const selectedEntities = useCadStore((s) => s.selectedEntities);
  const hoveredEntity = useCadStore((s) => s.hoveredEntity);
  const hoveredFeatureFaceIds = useCadStore((s) => s.hoveredFeatureFaceIds);
  const cameraCommand = useCadStore((s) => s.cameraCommand);

  const sketchMode = useCadStore((s) => s.sketchMode);
  const activeSketch = useCadStore((s) => s.activeSketch);
  const sketchShowGrid = useCadStore((s) => s.sketchShowGrid);
  const sketchPeek3D = useCadStore((s) => s.sketchPeek3D);

  const activeFeatureDialog = useCadStore((s) => s.activeFeatureDialog);
  const featurePreview = useCadStore((s) => s.featurePreview);
  const showWorkGeometry = useCadStore((s) => s.showWorkGeometry);
  const showCenterOfMass = useCadStore((s) => s.showCenterOfMass);
  const showPrincipalAxes = useCadStore((s) => s.showPrincipalAxes);

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    envTex: THREE.Texture | null;
    bodyRoot: THREE.Group;
    originPlanesGroup: THREE.Group;
    originAxesGroup: THREE.Group;
    workGeoGroup: THREE.Group;
    previewGroup: THREE.Group;
    dragHandleGroup: THREE.Group;
    comGroup: THREE.Group;
    refMeshGroup: THREE.Group;
    measureGroup: THREE.Group;
    dragHandleMesh: THREE.Mesh | null;
    dragHandleSpec: DragHandleSpec | null;
    workPickables: THREE.Object3D[];
    sketches3DGroup: THREE.Group;
    sketchGridGroup: THREE.Group;
    gridHelper: THREE.GridHelper | null;
    lights: {
      hemi: THREE.HemisphereLight;
      key: THREE.DirectionalLight;
      fill: THREE.DirectionalLight;
      rim: THREE.DirectionalLight;
    };
    faces: Map<string, FaceRenderEntry>;
    edges: Map<string, EdgeRenderEntry>;
    vertices: Map<string, VertexRenderEntry>;
    origins: Map<OriginEntityId, OriginRenderEntry>;
    bodyGroups: Map<string, THREE.Group>;
    target: THREE.Vector3;
    orthoHalfHeight: number;
    modelBounds: THREE.Box3;
    animation: CameraAnimation | null;
    hasInitialFramed: boolean;
    hitMaterial: THREE.MeshBasicMaterial;
    syncCameraProjection: () => void;
    frameBounds: (direction?: THREE.Vector3, up?: THREE.Vector3, animate?: boolean, customTarget?: THREE.Vector3) => void;
    updateHighlights: () => void;
    applyDisplayStyle: () => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const perspCam = new THREE.PerspectiveCamera(34, width / height, 0.2, 5000);
    perspCam.up.copy(WORLD_Z_UP);

    const orthoHalfHeight = 80;
    const aspect = width / height;
    const orthoCam = new THREE.OrthographicCamera(
      -orthoHalfHeight * aspect,
      orthoHalfHeight * aspect,
      orthoHalfHeight,
      -orthoHalfHeight,
      0.1,
      5000
    );
    orthoCam.up.copy(WORLD_Z_UP);

    const target = new THREE.Vector3(0, 0, 22);
    const initialPos = target.clone().addScaledVector(HOME_DIRECTION, 230);
    perspCam.position.copy(initialPos);
    perspCam.lookAt(target);
    orthoCam.position.copy(initialPos);
    orthoCam.lookAt(target);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xb8c4d4, 0.78);
    hemi.position.set(0, 0, 300);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffdf8, 1.15);
    key.position.set(160, -210, 240);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fill.position.set(-200, -90, 120);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xe2e8f0, 0.48);
    rim.position.set(-40, 220, 110);
    scene.add(rim);

    const initTheme = useCadStore.getState().theme;
    const envTex = createStudioEnvironment(renderer, initTheme);
    scene.environment = envTex;

    const bodyRoot = new THREE.Group();
    bodyRoot.name = 'BodiesRoot';
    scene.add(bodyRoot);

    const originPlanesGroup = new THREE.Group();
    originPlanesGroup.name = 'OriginPlanes';
    scene.add(originPlanesGroup);

    const originAxesGroup = new THREE.Group();
    originAxesGroup.name = 'OriginAxes';
    scene.add(originAxesGroup);

    const workGeoGroup = new THREE.Group();
    workGeoGroup.name = 'WorkGeometry';
    scene.add(workGeoGroup);

    const refMeshGroup = new THREE.Group();
    refMeshGroup.name = 'ReferenceMeshes';
    scene.add(refMeshGroup);

    const measureGroup = new THREE.Group();
    measureGroup.name = 'MeasureCallout3D';
    scene.add(measureGroup);

    const previewGroup = new THREE.Group();
    previewGroup.name = 'FeaturePreview';
    scene.add(previewGroup);

    const dragHandleGroup = new THREE.Group();
    dragHandleGroup.name = 'DragHandle3D';
    scene.add(dragHandleGroup);

    const comGroup = new THREE.Group();
    comGroup.name = 'CenterOfMass3D';
    scene.add(comGroup);

    const sketches3DGroup = new THREE.Group();
    sketches3DGroup.name = 'Sketches3D';
    scene.add(sketches3DGroup);

    const sketchGridGroup = new THREE.Group();
    sketchGridGroup.name = 'ActiveSketchGrid';
    scene.add(sketchGridGroup);

    const pal = initTheme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
    const gridHelper = new THREE.GridHelper(260, 26, pal.gridMajor, pal.gridMinor);
    gridHelper.rotation.x = Math.PI / 2;
    gridHelper.position.set(0, 0, -0.15);
    const gridMats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = initTheme === 'light' ? 0.42 : 0.35;
      m.depthWrite = false;
    });
    scene.add(gridHelper);

    const origins = new Map<OriginEntityId, OriginRenderEntry>();
    const planeSize = 90;
    const planeSpecs: Array<{
      id: OriginEntityId;
      rot: [number, number, number];
      color: number;
    }> = [
      { id: 'PLANE_XY', rot: [0, 0, 0], color: 0x3b82f6 },
      { id: 'PLANE_XZ', rot: [Math.PI / 2, 0, 0], color: 0x10b981 },
      { id: 'PLANE_YZ', rot: [0, Math.PI / 2, 0], color: 0xef4444 },
    ];

    for (const spec of planeSpecs) {
      const planeGeo = new THREE.PlaneGeometry(planeSize, planeSize);
      const planeMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const planeMesh = new THREE.Mesh(planeGeo, planeMat);
      planeMesh.rotation.set(...spec.rot);
      planeMesh.userData = { kind: 'origin', id: spec.id };

      const edgesGeo = new THREE.EdgesGeometry(planeGeo);
      const borderMat = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.34,
      });
      const border = new THREE.LineSegments(edgesGeo, borderMat);
      planeMesh.add(border);

      originPlanesGroup.add(planeMesh);
      origins.set(spec.id, {
        id: spec.id,
        mesh: planeMesh,
        border,
        baseColor: spec.color,
        baseOpacity: 0.06,
      });
    }

    const axisLen = 58;
    const axisSpecs: Array<{ id: OriginEntityId; dir: THREE.Vector3; color: number }> = [
      { id: 'AXIS_X', dir: new THREE.Vector3(1, 0, 0), color: 0xdc2626 },
      { id: 'AXIS_Y', dir: new THREE.Vector3(0, 1, 0), color: 0x16a34a },
      { id: 'AXIS_Z', dir: new THREE.Vector3(0, 0, 1), color: 0x2563eb },
    ];
    for (const a of axisSpecs) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        a.dir.clone().multiplyScalar(axisLen),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: a.color,
        transparent: true,
        opacity: 0.78,
      });
      const line = new THREE.Line(geo, mat);
      line.userData = { kind: 'origin', id: a.id };
      originAxesGroup.add(line);
    }

    const centerPtGeo = new THREE.SphereGeometry(1.1, 16, 12);
    const centerPtMat = new THREE.MeshBasicMaterial({ color: 0xd97706 });
    const centerPt = new THREE.Mesh(centerPtGeo, centerPtMat);
    centerPt.userData = { kind: 'origin', id: 'ORIGIN_PT' };
    originAxesGroup.add(centerPt);

    const hitMaterial = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });

    const engine = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      activeCam: useCadStore.getState().projectionMode === 'orthographic' ? orthoCam : perspCam,
      envTex,
      bodyRoot,
      originPlanesGroup,
      originAxesGroup,
      workGeoGroup,
      previewGroup,
      dragHandleGroup,
      comGroup,
      refMeshGroup,
      measureGroup,
      dragHandleMesh: null as THREE.Mesh | null,
      dragHandleSpec: null as DragHandleSpec | null,
      workPickables: [] as THREE.Object3D[],
      sketches3DGroup,
      sketchGridGroup,
      gridHelper,
      lights: { hemi, key, fill, rim },
      faces: new Map<string, FaceRenderEntry>(),
      edges: new Map<string, EdgeRenderEntry>(),
      vertices: new Map<string, VertexRenderEntry>(),
      origins,
      bodyGroups: new Map<string, THREE.Group>(),
      target,
      orthoHalfHeight,
      modelBounds: new THREE.Box3(new THREE.Vector3(-55, -36, 0), new THREE.Vector3(55, 36, 64)),
      animation: null as CameraAnimation | null,
      hasInitialFramed: false,
      hitMaterial,
      syncCameraProjection: () => {
        const w = Math.max(container.clientWidth, 1);
        const h = Math.max(container.clientHeight, 1);
        const asp = w / h;
        perspCam.aspect = asp;
        perspCam.updateProjectionMatrix();

        const hh = engine.orthoHalfHeight;
        orthoCam.left = -hh * asp;
        orthoCam.right = hh * asp;
        orthoCam.top = hh;
        orthoCam.bottom = -hh;
        orthoCam.updateProjectionMatrix();
        notifySketchProjectionChanged();
      },
      frameBounds: (
        direction?: THREE.Vector3,
        up?: THREE.Vector3,
        animate = true,
        customTarget?: THREE.Vector3
      ) => {
        const bounds = engine.modelBounds.isEmpty()
          ? new THREE.Box3(new THREE.Vector3(-50, -50, 0), new THREE.Vector3(50, 50, 50))
          : engine.modelBounds;
        const sphere = new THREE.Sphere();
        bounds.getBoundingSphere(sphere);
        const radius = Math.max(sphere.radius, 12);
        const center = customTarget ? customTarget.clone() : sphere.center.clone();

        const fovRad = THREE.MathUtils.degToRad(perspCam.fov);
        const aspectRatio = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
        const halfFovH = Math.atan(Math.tan(fovRad / 2) * aspectRatio);
        const minHalfFov = Math.min(fovRad / 2, halfFovH);
        const fitDist = (radius / Math.sin(minHalfFov)) * 1.18;

        const dir = direction
          ? direction.clone().normalize()
          : engine.activeCam.position.clone().sub(engine.target).normalize();
        if (dir.lengthSq() < 1e-6) dir.copy(HOME_DIRECTION);

        let targetUp = up ? up.clone().normalize() : WORLD_Z_UP.clone();
        if (Math.abs(dir.dot(targetUp)) > 0.995) {
          targetUp = Math.abs(dir.z) > 0.9 ? new THREE.Vector3(0, dir.z > 0 ? 1 : -1, 0) : WORLD_Z_UP.clone();
        }

        const toPos = center.clone().addScaledVector(dir, fitDist);
        const toOrthoHalf = radius * 1.28;

        if (!animate) {
          engine.animation = null;
          engine.target.copy(center);
          engine.orthoHalfHeight = toOrthoHalf;
          perspCam.position.copy(toPos);
          perspCam.up.copy(targetUp);
          perspCam.lookAt(center);
          orthoCam.position.copy(toPos);
          orthoCam.up.copy(targetUp);
          orthoCam.lookAt(center);
          engine.syncCameraProjection();
          publishCameraQuaternion(engine.activeCam.quaternion);
          return;
        }

        engine.animation = {
          startTime: performance.now(),
          duration: 320,
          fromPos: engine.activeCam.position.clone(),
          toPos,
          fromTarget: engine.target.clone(),
          toTarget: center,
          fromUp: engine.activeCam.up.clone().normalize(),
          toUp: targetUp,
          fromOrthoSize: engine.orthoHalfHeight,
          toOrthoSize: toOrthoHalf,
        };
      },
      updateHighlights: () => {
        const state = useCadStore.getState();
        const palette = state.theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
        const selectedKeys = new Set(state.selectedEntities.map(entityKey));
        const selectedBodyIds = new Set(
          state.selectedEntities.filter((e) => e.kind === 'body').map((e) => e.bodyId)
        );
        const hoveredKey = state.hoveredEntity ? entityKey(state.hoveredEntity) : null;
        const hoveredBodyId = state.hoveredEntity?.kind === 'body' ? state.hoveredEntity.bodyId : null;
        const featHoverSet = new Set(state.hoveredFeatureFaceIds);
        const pickingPlane = state.sketchMode === 'picking_plane';

        engine.faces.forEach((entry) => {
          const fKey = `face:${entry.bodyId}:${entry.faceId}`;
          const isSel = selectedKeys.has(fKey) || selectedBodyIds.has(entry.bodyId);
          const isHov = hoveredKey === fKey || hoveredBodyId === entry.bodyId;
          const isFeatHov = featHoverSet.has(entry.faceId);

          if (isSel) {
            entry.material.color.setHex(palette.faceSelected);
            entry.material.emissive.setHex(0x1d4ed8);
            entry.material.emissiveIntensity = 0.22;
          } else if (isHov) {
            entry.material.color.setHex(pickingPlane ? 0x10b981 : palette.faceHover);
            entry.material.emissive.setHex(pickingPlane ? 0x059669 : 0x2563eb);
            entry.material.emissiveIntensity = 0.18;
          } else if (isFeatHov) {
            entry.material.color.setHex(palette.faceFeatureHover);
            entry.material.emissive.setHex(0x3b82f6);
            entry.material.emissiveIntensity = 0.16;
          } else {
            entry.material.color.set(entry.baseAppearance.color);
            entry.material.metalness = entry.baseAppearance.metalness;
            entry.material.roughness = entry.baseAppearance.roughness;
            entry.material.emissive.setHex(0x000000);
            entry.material.emissiveIntensity = 0;
          }
        });

        const showNormalEdges =
          state.displayStyle === 'shaded_edges' ||
          state.displayStyle === 'wireframe' ||
          state.displayStyle === 'hidden_edges';

        engine.edges.forEach((entry) => {
          const eKey = `edge:${entry.bodyId}:${entry.edgeId}`;
          const isSel = selectedKeys.has(eKey);
          const isHov = hoveredKey === eKey;

          if (isSel) {
            entry.lineMat.color.setHex(palette.edgeSelected);
            entry.lineMat.opacity = 1;
            entry.line.visible = true;
            entry.line.renderOrder = 10;
          } else if (isHov) {
            entry.lineMat.color.setHex(state.sketchTool === 'project' ? 0x9333ea : palette.edgeHover);
            entry.lineMat.opacity = 1;
            entry.line.visible = true;
            entry.line.renderOrder = 9;
          } else {
            entry.lineMat.color.setHex(palette.edgeBase);
            entry.lineMat.opacity = state.displayStyle === 'wireframe' ? 0.95 : 0.85;
            entry.line.visible = showNormalEdges;
            entry.line.renderOrder = 2;
          }
        });

        const showVerts = state.showVertices || state.selectionFilter === 'vertices';
        engine.vertices.forEach((entry) => {
          const vKey = `vertex:${entry.bodyId}:${entry.vertexId}`;
          const isSel = selectedKeys.has(vKey);
          const isHov = hoveredKey === vKey;
          entry.mesh.visible = showVerts || isSel || isHov;
          if (isSel) {
            entry.material.color.setHex(palette.vertexSelected);
            entry.mesh.scale.setScalar(1.45);
          } else if (isHov) {
            entry.material.color.setHex(palette.vertexHover);
            entry.mesh.scale.setScalar(1.3);
          } else {
            entry.material.color.setHex(palette.vertexBase);
            entry.mesh.scale.setScalar(1.0);
          }
        });

        engine.origins.forEach((entry) => {
          const oKey = `origin:${entry.id}`;
          const isSel = selectedKeys.has(oKey);
          const isHov = hoveredKey === oKey;
          const mat = entry.mesh.material as THREE.MeshBasicMaterial;
          const bMat = entry.border?.material as THREE.LineBasicMaterial | undefined;
          if (isSel) {
            mat.color.setHex(0x2563eb);
            mat.opacity = 0.22;
            if (bMat) {
              bMat.color.setHex(0x2563eb);
              bMat.opacity = 0.95;
            }
          } else if (isHov) {
            mat.color.setHex(pickingPlane ? 0x10b981 : 0x60a5fa);
            mat.opacity = pickingPlane ? 0.24 : 0.16;
            if (bMat) {
              bMat.color.setHex(pickingPlane ? 0x059669 : 0x60a5fa);
              bMat.opacity = 0.9;
            }
          } else {
            mat.color.setHex(entry.baseColor);
            mat.opacity = pickingPlane ? 0.12 : entry.baseOpacity;
            if (bMat) {
              bMat.color.setHex(entry.baseColor);
              bMat.opacity = pickingPlane ? 0.6 : 0.34;
            }
          }
        });
      },
      applyDisplayStyle: () => {
        const style: DisplayStyle = useCadStore.getState().displayStyle;
        const themeMode = useCadStore.getState().theme;
        const palette = themeMode === 'light' ? LIGHT_PALETTE : DARK_PALETTE;

        engine.faces.forEach((entry) => {
          const baseOp = entry.baseAppearance.opacity;
          if (style === 'wireframe') {
            entry.mesh.visible = false;
          } else if (style === 'hidden_edges') {
            entry.mesh.visible = true;
            entry.material.transparent = true;
            entry.material.opacity = Math.min(0.72, baseOp);
            entry.material.depthWrite = baseOp >= 0.99;
          } else {
            entry.mesh.visible = true;
            const isTranslucent = baseOp < 0.99;
            entry.material.transparent = isTranslucent;
            entry.material.opacity = baseOp;
            entry.material.depthWrite = !isTranslucent;
          }
          entry.material.needsUpdate = true;
        });

        engine.edges.forEach((entry) => {
          entry.hiddenLine.visible = style === 'hidden_edges';
          entry.hiddenMat.color.setHex(palette.edgeHidden);
          entry.hiddenMat.opacity = themeMode === 'light' ? 0.28 : 0.34;
        });

        engine.updateHighlights();
      },
    };

    engineRef.current = engine;
    publishCameraQuaternion(engine.activeCam.quaternion);

    // Register 60fps Sketch Plane projection bridge for SketchOverlay
    const bridgeRaycaster = new THREE.Raycaster();
    registerSketchBridge({
      screenToPlane: (clientX: number, clientY: number): [number, number] | null => {
        const sk = useCadStore.getState().activeSketch;
        if (!sk) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const ndc = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        bridgeRaycaster.setFromCamera(ndc, engine.activeCam);
        const normal = new THREE.Vector3(...sk.plane.normal).normalize();
        const origin = new THREE.Vector3(...sk.plane.origin);
        const plane3 = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
        const hit = new THREE.Vector3();
        if (!bridgeRaycaster.ray.intersectPlane(plane3, hit)) return null;
        const rel = hit.sub(origin);
        const uAxis = new THREE.Vector3(...sk.plane.u_axis).normalize();
        const vAxis = new THREE.Vector3(...sk.plane.v_axis).normalize();
        return [rel.dot(uAxis), rel.dot(vAxis)];
      },
      planeToScreen: (u: number, v: number): [number, number] | null => {
        const sk = useCadStore.getState().activeSketch;
        if (!sk) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        const w = planeUvToWorld(sk.plane, u, v);
        const p = new THREE.Vector3(w[0], w[1], w[2]);
        p.project(engine.activeCam);
        return [((p.x + 1) * 0.5) * rect.width, ((-p.y + 1) * 0.5) * rect.height];
      },
      getPixelsPerMm: (): number => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.height <= 0) return 4;
        if (engine.activeCam instanceof THREE.OrthographicCamera) {
          return rect.height / (engine.orthoHalfHeight * 2);
        }
        const dist = engine.activeCam.position.distanceTo(engine.target);
        const worldH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(engine.perspCam.fov / 2));
        return rect.height / Math.max(worldH, 1e-4);
      },
      getViewportRect: () => renderer.domElement.getBoundingClientRect(),
    });

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

    type DragMode = 'none' | 'orbit' | 'pan' | 'handle';
    let dragMode: DragMode = 'none';
    let dragStartX = 0;
    let dragStartY = 0;
    let lastX = 0;
    let lastY = 0;
    let movedDuringPointer = false;
    let lastHoverTime = 0;
    let handleDragStartT = 0;
    let handleDragStartVal = 0;

    const projectRayOntoAxis = (clientX: number, clientY: number, origin: THREE.Vector3, dir: THREE.Vector3): number | null => {
      getNdc(clientX, clientY);
      raycaster.setFromCamera(pointerNdc, engine.activeCam);
      const rO = raycaster.ray.origin;
      const rD = raycaster.ray.direction;
      const w0 = rO.clone().sub(origin);
      const a = dir.dot(dir);
      const b = dir.dot(rD);
      const c = rD.dot(rD);
      const d = dir.dot(w0);
      const e = rD.dot(w0);
      const denom = a * c - b * b;
      if (Math.abs(denom) < 1e-6) return null;
      return (c * d - b * e) / denom;
    };

    const getNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const pickAtPointer = (
      clientX: number,
      clientY: number
    ): { entity: SelectedEntity | null; hitPoint: THREE.Vector3 | null } => {
      getNdc(clientX, clientY);
      raycaster.setFromCamera(pointerNdc, engine.activeCam);

      const state = useCadStore.getState();
      const filter: SelectionFilter =
        state.sketchMode === 'picking_plane'
          ? 'faces'
          : state.sketchMode === 'editing' && state.sketchTool === 'project'
          ? 'smart'
          : state.selectionFilter;

      const visibleFaceMeshes: THREE.Object3D[] = [];
      const visibleEdgeHitMeshes: THREE.Object3D[] = [];
      const visibleVertexMeshes: THREE.Object3D[] = [];

      engine.bodyGroups.forEach((grp, bId) => {
        if (!grp.visible) return;
        engine.faces.forEach((f) => {
          if (f.bodyId === bId) visibleFaceMeshes.push(f.mesh);
        });
        engine.edges.forEach((e) => {
          if (e.bodyId === bId) visibleEdgeHitMeshes.push(e.hitMesh);
        });
        engine.vertices.forEach((v) => {
          if (v.bodyId === bId) visibleVertexMeshes.push(v.mesh);
        });
      });

      const originMeshes: THREE.Object3D[] =
        state.showOriginPlanes || state.sketchMode === 'picking_plane'
          ? Array.from(engine.origins.values()).map((o) => o.mesh)
          : [];

      const workMeshes: THREE.Object3D[] =
        state.showWorkGeometry || state.sketchMode === 'picking_plane' ? engine.workPickables : [];

      if (filter === 'vertices' || (filter === 'smart' && state.showVertices && state.sketchMode === 'none')) {
        const vHits = raycaster.intersectObjects(visibleVertexMeshes, false);
        if (vHits.length > 0) {
          const ud = vHits[0].object.userData;
          return {
            entity: { kind: 'vertex', bodyId: ud.bodyId, id: ud.vertexId },
            hitPoint: vHits[0].point.clone(),
          };
        }
        if (filter === 'vertices') return { entity: null, hitPoint: null };
      }

      const faceHits =
        state.displayStyle !== 'wireframe'
          ? raycaster.intersectObjects(visibleFaceMeshes, false)
          : [];
      const nearestFaceDist = faceHits.length > 0 ? faceHits[0].distance : Infinity;

      if (filter === 'edges' || filter === 'smart') {
        const edgeHits = raycaster.intersectObjects(visibleEdgeHitMeshes, false);
        if (edgeHits.length > 0) {
          const bestEdge = edgeHits[0];
          const tolerance = Math.max(nearestFaceDist * 0.015, 2.2);
          if (filter === 'edges' || bestEdge.distance <= nearestFaceDist + tolerance) {
            const ud = bestEdge.object.userData;
            return {
              entity: { kind: 'edge', bodyId: ud.bodyId, id: ud.edgeId },
              hitPoint: bestEdge.point.clone(),
            };
          }
        }
        if (filter === 'edges') return { entity: null, hitPoint: null };
      }

      if (faceHits.length > 0) {
        const hit = faceHits[0];
        const ud = hit.object.userData;
        if (filter === 'bodies') {
          return {
            entity: { kind: 'body', bodyId: ud.bodyId, id: ud.bodyId },
            hitPoint: hit.point.clone(),
          };
        }
        if (filter === 'faces' || filter === 'smart') {
          return {
            entity: { kind: 'face', bodyId: ud.bodyId, id: ud.faceId },
            hitPoint: hit.point.clone(),
          };
        }
      }

      if (workMeshes.length > 0 && (filter === 'smart' || filter === 'faces')) {
        const wHits = raycaster.intersectObjects(workMeshes, false);
        if (wHits.length > 0) {
          const ud = wHits[0].object.userData;
          if (ud.kind === 'work_plane' || ud.kind === 'work_axis' || ud.kind === 'work_point') {
            return {
              entity: { kind: ud.kind, id: ud.id as string },
              hitPoint: wHits[0].point.clone(),
            };
          }
        }
      }

      if (originMeshes.length > 0 && (filter === 'smart' || filter === 'faces')) {
        const oHits = raycaster.intersectObjects(originMeshes, false);
        if (oHits.length > 0) {
          const ud = oHits[0].object.userData;
          return {
            entity: { kind: 'origin', id: ud.id as OriginEntityId },
            hitPoint: oHits[0].point.clone(),
          };
        }
      }

      const planePt = new THREE.Vector3();
      const intersected = raycaster.ray.intersectPlane(groundPlane, planePt);
      return { entity: null, hitPoint: intersected ? planePt : null };
    };

    const syncInactiveCamera = () => {
      const src = engine.activeCam;
      const dst = src === perspCam ? orthoCam : perspCam;
      dst.position.copy(src.position);
      dst.up.copy(src.up);
      dst.lookAt(engine.target);
      publishCameraQuaternion(src.quaternion);
      notifySketchProjectionChanged();
    };

    const orbitCamera = (deltaX: number, deltaY: number) => {
      engine.animation = null;
      const cam = engine.activeCam;
      const offset = cam.position.clone().sub(engine.target);
      const dist = offset.length();
      if (dist < 1e-5) return;

      const rotSpeed = 0.0068;
      const qYaw = new THREE.Quaternion().setFromAxisAngle(WORLD_Z_UP, -deltaX * rotSpeed);
      offset.applyQuaternion(qYaw);
      cam.up.applyQuaternion(qYaw).normalize();

      const forward = offset.clone().negate().normalize();
      const right = new THREE.Vector3().crossVectors(forward, cam.up).normalize();
      if (right.lengthSq() > 1e-6) {
        const qPitch = new THREE.Quaternion().setFromAxisAngle(right, -deltaY * rotSpeed);
        const nextOffset = offset.clone().applyQuaternion(qPitch);
        const nextUp = cam.up.clone().applyQuaternion(qPitch).normalize();
        if (nextOffset.lengthSq() > 1e-6) {
          offset.copy(nextOffset);
          cam.up.copy(nextUp);
        }
      }

      cam.position.copy(engine.target).add(offset);
      cam.lookAt(engine.target);
      syncInactiveCamera();
    };

    const panCamera = (deltaX: number, deltaY: number) => {
      engine.animation = null;
      const cam = engine.activeCam;
      const rect = renderer.domElement.getBoundingClientRect();
      const viewH = Math.max(rect.height, 1);

      let worldPerPx: number;
      if (cam instanceof THREE.PerspectiveCamera) {
        const dist = cam.position.distanceTo(engine.target);
        worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / viewH;
      } else {
        worldPerPx = (engine.orthoHalfHeight * 2) / viewH;
      }

      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();

      const panOffset = new THREE.Vector3()
        .addScaledVector(right, -deltaX * worldPerPx)
        .addScaledVector(up, deltaY * worldPerPx);

      cam.position.add(panOffset);
      engine.target.add(panOffset);
      cam.lookAt(engine.target);
      syncInactiveCamera();
    };

    const onPointerDown = (ev: PointerEvent) => {
      renderer.domElement.setPointerCapture(ev.pointerId);
      dragStartX = ev.clientX;
      dragStartY = ev.clientY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      movedDuringPointer = false;

      const state = useCadStore.getState();
      const isMiddle = ev.button === 1;
      const isRight = ev.button === 2;
      const isLeft = ev.button === 0;

      // In Sketch Mode (with orbit locked unless 3D Peek is enabled), Middle/Right drag smoothly PANS
      if (state.sketchMode === 'editing' && !state.sketchPeek3D) {
        if (isMiddle || isRight) {
          dragMode = 'pan';
        } else {
          dragMode = 'none';
        }
        return;
      }

      // Check 3D drag-arrow handle hit first on left-click
      if (isLeft && !ev.altKey && engine.dragHandleMesh && engine.dragHandleSpec) {
        getNdc(ev.clientX, ev.clientY);
        raycaster.setFromCamera(pointerNdc, engine.activeCam);
        const hHits = raycaster.intersectObject(engine.dragHandleMesh, true);
        if (hHits.length > 0) {
          const spec = engine.dragHandleSpec;
          const orig = new THREE.Vector3(...spec.origin);
          const dir = new THREE.Vector3(...spec.direction).normalize();
          const t0 = projectRayOntoAxis(ev.clientX, ev.clientY, orig, dir);
          if (t0 !== null) {
            handleDragStartT = t0;
            handleDragStartVal = spec.value;
            dragMode = 'handle';
            return;
          }
        }
      }

      if ((isMiddle && ev.shiftKey) || (isRight && ev.shiftKey) || ev.buttons === 6) {
        dragMode = 'pan';
      } else if (isMiddle || isRight || (isLeft && ev.altKey)) {
        dragMode = 'orbit';
      } else {
        dragMode = 'none';
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;

      if (Math.hypot(ev.clientX - dragStartX, ev.clientY - dragStartY) > 4) {
        movedDuringPointer = true;
      }

      if (dragMode === 'handle' && engine.dragHandleSpec) {
        const spec = engine.dragHandleSpec;
        const orig = new THREE.Vector3(...spec.origin);
        const dir = new THREE.Vector3(...spec.direction).normalize();
        const tCur = projectRayOntoAxis(ev.clientX, ev.clientY, orig, dir);
        if (tCur !== null) {
          const rawVal = handleDragStartVal + (tCur - handleDragStartT);
          const snapped = Math.round(rawVal * 2) / 2;
          const clamped = THREE.MathUtils.clamp(snapped, spec.min, spec.max);
          if (Math.abs(clamped - spec.value) >= 0.4) {
            useCadStore.getState().updateFeatureDialogParams({ [spec.paramKey]: clamped });
          }
        }
        return;
      }

      if (dragMode === 'orbit') {
        orbitCamera(dx, dy);
        return;
      }
      if (dragMode === 'pan') {
        panCamera(dx, dy);
        return;
      }

      const now = performance.now();
      if (now - lastHoverTime < 22) return;
      lastHoverTime = now;

      const { entity, hitPoint } = pickAtPointer(ev.clientX, ev.clientY);
      const store = useCadStore.getState();

      if (hitPoint) {
        store.setCursorCoords([hitPoint.x, hitPoint.y, hitPoint.z]);
      } else {
        store.setCursorCoords(null);
      }

      const prevKey = store.hoveredEntity ? entityKey(store.hoveredEntity) : null;
      const nextKey = entity ? entityKey(entity) : null;
      if (prevKey !== nextKey) {
        store.setHoveredEntity(entity);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (renderer.domElement.hasPointerCapture(ev.pointerId)) {
        renderer.domElement.releasePointerCapture(ev.pointerId);
      }
      const wasClick = !movedDuringPointer && ev.button === 0 && !ev.altKey;
      dragMode = 'none';

      if (!wasClick) return;

      const state = useCadStore.getState();
      const { entity } = pickAtPointer(ev.clientX, ev.clientY);

      // 1. Picking a plane to start a 2D Sketch (Origin Plane, Planar Face, OR Work Plane!)
      if (state.sketchMode === 'picking_plane') {
        if (!entity) return;
        if (entity.kind === 'origin' && entity.id.startsWith('PLANE_')) {
          state.enterSketchOnPlane(buildPlaneFromOrigin(entity.id));
          return;
        }
        if (entity.kind === 'work_plane') {
          const wp = state.part?.work_planes.find((w) => w.id === entity.id);
          if (wp) {
            state.enterSketchOnPlane({
              plane_id: wp.id,
              name: wp.name,
              source_kind: 'workplane',
              source_id: wp.id,
              origin: wp.origin,
              normal: wp.normal,
              u_axis: wp.u_axis,
              v_axis: wp.v_axis,
            });
          }
          return;
        }
        if (entity.kind === 'face') {
          const body = state.part?.bodies.find((b) => b.body_id === entity.bodyId);
          const face = body?.faces.find((f) => f.face_id === entity.id);
          if (face && face.metadata.surface_type === 'plane') {
            state.enterSketchOnPlane(buildPlaneFromFace(face.metadata));
          } else {
            state.showToast('Please select a planar face, Work Plane, or Origin Plane.');
          }
          return;
        }
        state.showToast('Select an Origin Plane, Work Plane, or planar face on the 3D model.');
        return;
      }

      // 2. Project Geometry inside active Sketch Mode
      if (state.sketchMode === 'editing' && state.sketchTool === 'project') {
        if (entity && (entity.kind === 'edge' || entity.kind === 'face')) {
          void state.project3DTargetToSketch(entity.kind, entity.id);
        } else {
          state.showToast('Click any 3D edge or face on the model to project it onto the sketch.');
        }
        return;
      }

      // 3. Picking references while a Stage 3 Feature Dialog is open
      if (state.sketchMode === 'none' && state.activeFeatureDialog) {
        if (entity) {
          state.appendSelectedEntityToFeatureDialog(entity);
          state.selectEntity(entity, true, null);
        }
        return;
      }

      // 4. Standard 3D B-Rep inspection picking + Context Mini-Toolbar anchor
      if (state.sketchMode === 'none') {
        const rect = renderer.domElement.getBoundingClientRect();
        const localPos: [number, number] = [ev.clientX - rect.left, ev.clientY - rect.top];
        state.selectEntity(entity, ev.shiftKey, entity ? localPos : null);
      }
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      engine.animation = null;
      const cam = engine.activeCam;
      const zoomFactor = ev.deltaY > 0 ? 1.12 : 1 / 1.12;

      getNdc(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNdc, cam);
      const camDir = new THREE.Vector3();
      cam.getWorldDirection(camDir);
      const focusPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, engine.target);
      const cursorWorld = new THREE.Vector3();
      const hasCursorWorld = raycaster.ray.intersectPlane(focusPlane, cursorWorld) !== null;

      if (cam instanceof THREE.PerspectiveCamera) {
        const offset = cam.position.clone().sub(engine.target);
        const newDist = THREE.MathUtils.clamp(offset.length() * zoomFactor, 6, 2200);
        const actualRatio = newDist / Math.max(offset.length(), 1e-5);
        offset.multiplyScalar(actualRatio);

        if (hasCursorWorld) {
          const shift = cursorWorld.clone().sub(engine.target).multiplyScalar(1 - actualRatio);
          engine.target.add(shift);
        }
        cam.position.copy(engine.target).add(offset);
        cam.lookAt(engine.target);
        engine.orthoHalfHeight = newDist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      } else {
        const nextHalf = THREE.MathUtils.clamp(engine.orthoHalfHeight * zoomFactor, 3, 1200);
        const actualRatio = nextHalf / engine.orthoHalfHeight;
        if (hasCursorWorld) {
          const shift = cursorWorld.clone().sub(engine.target).multiplyScalar(1 - actualRatio);
          engine.target.add(shift);
          cam.position.add(shift);
        }
        engine.orthoHalfHeight = nextHalf;
        engine.syncCameraProjection();
      }
      syncInactiveCamera();
    };

    const onContextMenu = (ev: MouseEvent) => ev.preventDefault();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const state = useCadStore.getState();

      // Global Undo / Redo (Ctrl+Z / Ctrl+Y)
      if ((ev.ctrlKey || ev.metaKey) && state.sketchMode === 'none') {
        if (ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
          ev.preventDefault();
          void state.undoPart();
          return;
        }
        if (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey)) {
          ev.preventDefault();
          void state.redoPart();
          return;
        }
      }

      // Stage 3 3D Feature Hotkeys (in 3D Part mode)
      if (state.sketchMode === 'none' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        const k = ev.key.toLowerCase();
        if (k === 'e') {
          ev.preventDefault();
          state.openFeatureDialog('extrude');
          return;
        }
        if (k === 'r') {
          ev.preventDefault();
          state.openFeatureDialog('revolve');
          return;
        }
        if (k === 'h') {
          ev.preventDefault();
          state.openFeatureDialog('hole');
          return;
        }
        if (k === 'f') {
          ev.preventDefault();
          const hasSelectedEdge = state.selectedEntities.some((e) => e.kind === 'edge');
          if (hasSelectedEdge && !ev.shiftKey) {
            state.openFeatureDialog('fillet');
          } else {
            engine.frameBounds(undefined, undefined, true);
          }
          return;
        }
      }

      if (ev.key === 'f' || ev.key === 'F') {
        ev.preventDefault();
        engine.frameBounds(undefined, undefined, true);
      } else if (ev.key === 'Home' && state.sketchMode === 'none') {
        ev.preventDefault();
        engine.frameBounds(HOME_DIRECTION, WORLD_Z_UP, true);
      } else if (ev.key === 'Escape') {
        if (state.activeFeatureDialog) {
          state.closeFeatureDialog();
        } else if (state.sketchMode === 'picking_plane') {
          state.cancelSketchPlanePick();
        } else if (state.sketchMode === 'none') {
          state.clearSelection();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      renderer.setSize(w, h);
      engine.syncCameraProjection();
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const renderLoop = (now: number) => {
      rafId = requestAnimationFrame(renderLoop);

      if (engine.animation) {
        const anim = engine.animation;
        const rawT = Math.min((now - anim.startTime) / anim.duration, 1);
        const t = 1 - Math.pow(1 - rawT, 3);

        engine.target.lerpVectors(anim.fromTarget, anim.toTarget, t);

        const fromOff = anim.fromPos.clone().sub(anim.fromTarget);
        const toOff = anim.toPos.clone().sub(anim.toTarget);
        const fromLen = fromOff.length();
        const toLen = toOff.length();
        const fromDir = fromOff.clone().normalize();
        const toDir = toOff.clone().normalize();

        const dot = THREE.MathUtils.clamp(fromDir.dot(toDir), -1, 1);
        const interpDir = new THREE.Vector3();
        if (dot < -0.999) {
          const midAxis = anim.fromUp.clone().normalize();
          interpDir.copy(fromDir).applyAxisAngle(midAxis, Math.PI * t);
        } else {
          const q = new THREE.Quaternion().setFromUnitVectors(fromDir, toDir);
          const qStep = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), q, t);
          interpDir.copy(fromDir).applyQuaternion(qStep).normalize();
        }

        const interpLen = THREE.MathUtils.lerp(fromLen, toLen, t);
        const interpPos = engine.target.clone().addScaledVector(interpDir, interpLen);
        const interpUp = anim.fromUp.clone().lerp(anim.toUp, t).normalize();

        engine.orthoHalfHeight = THREE.MathUtils.lerp(anim.fromOrthoSize, anim.toOrthoSize, t);

        perspCam.position.copy(interpPos);
        perspCam.up.copy(interpUp);
        perspCam.lookAt(engine.target);

        orthoCam.position.copy(interpPos);
        orthoCam.up.copy(interpUp);
        orthoCam.lookAt(engine.target);
        engine.syncCameraProjection();
        publishCameraQuaternion(engine.activeCam.quaternion);

        if (rawT >= 1) {
          engine.animation = null;
        }
      }

      renderer.render(scene, engine.activeCam);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      registerSketchBridge(null);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);

      disposeGroup(bodyRoot);
      disposeGroup(originPlanesGroup);
      disposeGroup(originAxesGroup);
      disposeGroup(workGeoGroup);
      disposeGroup(previewGroup);
      disposeGroup(dragHandleGroup);
      disposeGroup(comGroup);
      disposeGroup(sketches3DGroup);
      disposeGroup(sketchGridGroup);
      if (engine.envTex) engine.envTex.dispose();
      hitMaterial.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  // Rebuild Three.js B-Rep meshes when OpenCASCADE PartResponse updates
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !part) return;

    disposeGroup(engine.bodyRoot);
    engine.faces.clear();
    engine.edges.clear();
    engine.vertices.clear();
    engine.bodyGroups.clear();

    const palette = useCadStore.getState().theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
    const totalBounds = new THREE.Box3();

    const buildBody = (body: TessellatedBody) => {
      const bGroup = new THREE.Group();
      bGroup.name = body.body_id;

      const bMin = new THREE.Vector3(...body.bounding_box.min);
      const bMax = new THREE.Vector3(...body.bounding_box.max);
      totalBounds.expandByPoint(bMin);
      totalBounds.expandByPoint(bMax);

      const diag = Math.max(bMin.distanceTo(bMax), 10);
      const hitTubeRadius = Math.max(diag * 0.0068, 0.72);
      const vertexRadius = Math.max(diag * 0.0085, 0.95);

      const bodyDefaultApp: PbrAppearance = body.appearance ?? {
        color: `#${palette.faceBase.toString(16).padStart(6, '0')}`,
        metalness: 0.36,
        roughness: 0.42,
        opacity: 1.0,
      };

      for (const face of body.faces) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(face.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(face.normals, 3));
        geo.setIndex(face.indices);
        geo.computeBoundingSphere();

        const resolvedApp: PbrAppearance = face.appearance ?? bodyDefaultApp;
        const isTranslucent = resolvedApp.opacity < 0.99;

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(resolvedApp.color),
          metalness: resolvedApp.metalness,
          roughness: resolvedApp.roughness,
          opacity: resolvedApp.opacity,
          transparent: isTranslucent,
          depthWrite: !isTranslucent,
          envMapIntensity: 0.92,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1.2,
          polygonOffsetUnits: 1.2,
        });

        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { kind: 'face', bodyId: body.body_id, faceId: face.face_id };
        bGroup.add(mesh);

        engine.faces.set(`${body.body_id}:${face.face_id}`, {
          faceId: face.face_id,
          bodyId: body.body_id,
          mesh,
          material: mat,
          baseAppearance: resolvedApp,
        });
      }

      for (const edge of body.edges) {
        if (edge.points.length < 6) continue;
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(edge.points, 3));

        const lineMat = new THREE.LineBasicMaterial({
          color: palette.edgeBase,
          transparent: true,
          opacity: 0.86,
        });
        const line = new THREE.Line(lineGeo, lineMat);
        line.renderOrder = 2;
        bGroup.add(line);

        const hiddenMat = new THREE.LineBasicMaterial({
          color: palette.edgeHidden,
          transparent: true,
          opacity: 0.28,
          depthTest: false,
          depthWrite: false,
        });
        const hiddenLine = new THREE.Line(lineGeo.clone(), hiddenMat);
        hiddenLine.visible = false;
        hiddenLine.renderOrder = 1;
        bGroup.add(hiddenLine);

        const hitGeo = createEdgeHitGeometry(edge.points, hitTubeRadius);
        const hitMesh = new THREE.Mesh(hitGeo, engine.hitMaterial);
        hitMesh.userData = { kind: 'edge', bodyId: body.body_id, edgeId: edge.edge_id };
        bGroup.add(hitMesh);

        engine.edges.set(`${body.body_id}:${edge.edge_id}`, {
          edgeId: edge.edge_id,
          bodyId: body.body_id,
          line,
          lineMat,
          hiddenLine,
          hiddenMat,
          hitMesh,
        });
      }

      const sharedSphere = new THREE.SphereGeometry(vertexRadius, 12, 10);
      for (const v of body.vertices) {
        const vMat = new THREE.MeshBasicMaterial({ color: palette.vertexBase });
        const vMesh = new THREE.Mesh(sharedSphere.clone(), vMat);
        vMesh.position.set(v.position[0], v.position[1], v.position[2]);
        vMesh.visible = false;
        vMesh.userData = { kind: 'vertex', bodyId: body.body_id, vertexId: v.vertex_id };
        bGroup.add(vMesh);

        engine.vertices.set(`${body.body_id}:${v.vertex_id}`, {
          vertexId: v.vertex_id,
          bodyId: body.body_id,
          mesh: vMesh,
          material: vMat,
        });
      }
      sharedSphere.dispose();

      engine.bodyGroups.set(body.body_id, bGroup);
      engine.bodyRoot.add(bGroup);
    };

    part.bodies.forEach(buildBody);
    if (!totalBounds.isEmpty()) {
      engine.modelBounds.copy(totalBounds);
    }

    engine.applyDisplayStyle();

    if (!engine.hasInitialFramed) {
      engine.hasInitialFramed = true;
      engine.frameBounds(HOME_DIRECTION, WORLD_Z_UP, false);
    }
  }, [part as PartResponse | null]);

  // Render saved 3D sketches (and active sketch in 3D for 3D Peek + profile fills!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    disposeGroup(engine.sketches3DGroup);

    // Saved sketches (excluding currently edited one)
    for (const sk of part?.sketches ?? []) {
      if (activeSketch && sk.id === activeSketch.id) continue;
      if (sketchVisibility[sk.id] === false) continue;
      engine.sketches3DGroup.add(build3DSketchGroup(sk, theme, false));
    }

    // Active sketch in 3D (visible during 3D Peek & provides exact 3D profile fills)
    if (sketchMode === 'editing' && activeSketch) {
      engine.sketches3DGroup.add(build3DSketchGroup(activeSketch, theme, true));
    }
  }, [part?.sketches, activeSketch, sketchMode, sketchVisibility, theme]);

  // Render Work Geometry (Work Planes, Work Axes, Work Points)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    disposeGroup(engine.workGeoGroup);
    engine.workPickables = [];

    const visible = showWorkGeometry || sketchMode === 'picking_plane';
    engine.workGeoGroup.visible = visible;
    if (!part) return;

    const addWorkPlaneMesh = (wp: WorkPlaneData, isPreview: boolean) => {
      const geo = new THREE.PlaneGeometry(wp.size || 84, wp.size || 84);
      const mat = new THREE.MeshBasicMaterial({
        color: isPreview ? 0x10b981 : 0xd97706,
        transparent: true,
        opacity: isPreview ? 0.18 : 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const u = new THREE.Vector3(...wp.u_axis).normalize();
      const v = new THREE.Vector3(...wp.v_axis).normalize();
      const n = new THREE.Vector3(...wp.normal).normalize();
      const basis = new THREE.Matrix4().makeBasis(u, v, n);
      mesh.quaternion.setFromRotationMatrix(basis);
      mesh.position.set(...wp.origin);
      mesh.userData = { kind: 'work_plane', id: wp.id };

      const borderGeo = new THREE.EdgesGeometry(geo);
      const border = new THREE.LineSegments(
        borderGeo,
        new THREE.LineBasicMaterial({
          color: isPreview ? 0x059669 : 0xd97706,
          transparent: true,
          opacity: 0.78,
        })
      );
      mesh.add(border);
      return mesh;
    };

    for (const wp of part.work_planes ?? []) {
      const mesh = addWorkPlaneMesh(wp, false);
      engine.workGeoGroup.add(mesh);
      engine.workPickables.push(mesh);
    }

    for (const wa of part.work_axes ?? []) {
      const o = new THREE.Vector3(...wa.origin);
      const d = new THREE.Vector3(...wa.direction).normalize().multiplyScalar((wa.length || 90) * 0.5);
      const geo = new THREE.BufferGeometry().setFromPoints([o.clone().sub(d), o.clone().add(d)]);
      const mat = new THREE.LineDashedMaterial({ color: 0xd97706, dashSize: 4, gapSize: 2 });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      line.userData = { kind: 'work_axis', id: wa.id };
      engine.workGeoGroup.add(line);
      engine.workPickables.push(line);
    }

    for (const wpt of part.work_points ?? []) {
      const geo = new THREE.SphereGeometry(1.5, 14, 12);
      const mat = new THREE.MeshBasicMaterial({ color: 0xd97706 });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...wpt.position);
      m.userData = { kind: 'work_point', id: wpt.id };
      engine.workGeoGroup.add(m);
      engine.workPickables.push(m);
    }
  }, [part?.work_planes, part?.work_axes, part?.work_points, showWorkGeometry, sketchMode]);

  // Render Real-Time OpenCASCADE Feature Preview + Interactive 3D Drag Arrow Handle
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    disposeGroup(engine.previewGroup);
    disposeGroup(engine.dragHandleGroup);
    engine.dragHandleMesh = null;
    engine.dragHandleSpec = null;

    if (!activeFeatureDialog) return;

    if (featurePreview && featurePreview.valid) {
      const previewColor =
        featurePreview.operation === 'cut'
          ? 0xef4444
          : featurePreview.operation === 'intersect'
          ? 0x3b82f6
          : 0x10b981;

      for (const body of featurePreview.bodies) {
        for (const face of body.faces) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(face.positions, 3));
          geo.setAttribute('normal', new THREE.Float32BufferAttribute(face.normals, 3));
          geo.setIndex(face.indices);
          const mat = new THREE.MeshStandardMaterial({
            color: previewColor,
            transparent: true,
            opacity: 0.36,
            roughness: 0.45,
            metalness: 0.1,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.renderOrder = 6;
          engine.previewGroup.add(mesh);
        }
        for (const edge of body.edges) {
          if (edge.points.length < 6) continue;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(edge.points, 3));
          const line = new THREE.Line(
            geo,
            new THREE.LineBasicMaterial({ color: previewColor, transparent: true, opacity: 0.85 })
          );
          line.renderOrder = 7;
          engine.previewGroup.add(line);
        }
      }

      for (const wp of featurePreview.work_planes) {
        const geo = new THREE.PlaneGeometry(wp.size || 84, wp.size || 84);
        const mat = new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const basis = new THREE.Matrix4().makeBasis(
          new THREE.Vector3(...wp.u_axis).normalize(),
          new THREE.Vector3(...wp.v_axis).normalize(),
          new THREE.Vector3(...wp.normal).normalize()
        );
        mesh.quaternion.setFromRotationMatrix(basis);
        mesh.position.set(...wp.origin);
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x059669 })));
        engine.previewGroup.add(mesh);
      }
    }

    const spec = computeDragHandleSpec(part, activeFeatureDialog);
    if (spec) {
      engine.dragHandleSpec = spec;
      const orig = new THREE.Vector3(...spec.origin);
      const dir = new THREE.Vector3(...spec.direction).normalize();
      const tipPos = orig.clone().addScaledVector(dir, spec.value);

      const handleGroup = new THREE.Group();
      const shaftLen = Math.max(Math.abs(spec.value), 12);
      const shaftDir = spec.value >= 0 ? dir : dir.clone().negate();

      const shaftGeo = new THREE.CylinderGeometry(0.7, 0.7, shaftLen, 10);
      const shaftMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      const mid = orig.clone().addScaledVector(shaftDir, shaftLen * 0.5);
      shaft.position.copy(mid);
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shaftDir);
      shaft.renderOrder = 20;
      handleGroup.add(shaft);

      const coneGeo = new THREE.ConeGeometry(3.2, 9.0, 14);
      const coneMat = new THREE.MeshBasicMaterial({ color: 0xd97706, depthTest: false });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.copy(tipPos).addScaledVector(shaftDir, 4.5);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shaftDir);
      cone.renderOrder = 21;
      handleGroup.add(cone);

      engine.dragHandleGroup.add(handleGroup);
      engine.dragHandleMesh = cone;
    }
  }, [activeFeatureDialog, featurePreview, part]);

  // Render Authentic Yellow & Black 3D Center of Mass (CoM) Target + Principal Axes Triad (X-Ray)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    disposeGroup(engine.comGroup);

    const phys = part?.physical_properties;
    if (!showCenterOfMass || !phys || phys.mass_g <= 0) return;

    const com = new THREE.Vector3(...phys.center_of_mass);
    const diag = Math.max(
      Math.hypot(
        phys.bounding_box_size_mm[0],
        phys.bounding_box_size_mm[1],
        phys.bounding_box_size_mm[2]
      ),
      30
    );
    const radius = Math.max(diag * 0.032, 3.2);

    const marker = new THREE.Group();
    marker.position.copy(com);

    // Classic 8 alternating yellow (#facc15) & black (#111827) CAD Center-of-Mass octants
    const yellowMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });
    const blackMat = new THREE.MeshBasicMaterial({
      color: 0x111827,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });

    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const phiStart = ix === 0 ? (iy === 0 ? 0 : Math.PI * 0.5) : iy === 0 ? Math.PI * 1.5 : Math.PI;
          const thetaStart = iz === 0 ? 0 : Math.PI * 0.5;
          const octGeo = new THREE.SphereGeometry(
            radius,
            12,
            8,
            phiStart,
            Math.PI * 0.5,
            thetaStart,
            Math.PI * 0.5
          );
          const isYellow = (ix + iy + iz) % 2 === 0;
          const octMesh = new THREE.Mesh(octGeo, isYellow ? yellowMat : blackMat);
          octMesh.renderOrder = 32;
          marker.add(octMesh);
        }
      }
    }

    // Precision crosshair extensions protruding from the CoM marker
    const arm = radius * 2.6;
    const crossGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-arm, 0, 0),
      new THREE.Vector3(arm, 0, 0),
      new THREE.Vector3(0, -arm, 0),
      new THREE.Vector3(0, arm, 0),
      new THREE.Vector3(0, 0, -arm),
      new THREE.Vector3(0, 0, arm),
    ]);
    const crossLines = new THREE.LineSegments(
      crossGeo,
      new THREE.LineBasicMaterial({
        color: 0x111827,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
      })
    );
    crossLines.renderOrder = 31;
    marker.add(crossLines);

    // Optional Principal Inertia Axes Triad (I1, I2, I3) through CoM
    if (showPrincipalAxes && phys.principal_axes.length === 3) {
      const pLen = diag * 0.34;
      const pColors = [0xe11d48, 0x059669, 0x2563eb];
      phys.principal_axes.forEach((ax, idx) => {
        const dir = new THREE.Vector3(...ax).normalize().multiplyScalar(pLen);
        const geo = new THREE.BufferGeometry().setFromPoints([dir.clone().negate(), dir]);
        const mat = new THREE.LineDashedMaterial({
          color: pColors[idx],
          dashSize: 3.5,
          gapSize: 2.0,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        });
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        line.renderOrder = 30;
        marker.add(line);
      });
    }

    engine.comGroup.add(marker);
  }, [showCenterOfMass, showPrincipalAxes, part?.physical_properties]);

  // Render adaptive millimeter grid on active Sketch Plane
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    disposeGroup(engine.sketchGridGroup);

    if (sketchMode !== 'editing' || !activeSketch || !sketchShowGrid) return;

    const plane = activeSketch.plane;
    const planeMat = buildSketchPlaneMatrix(plane);
    const nOff = new THREE.Vector3(...plane.normal).normalize().multiplyScalar(0.06);

    const halfExtent = 140;
    const step = 10;
    const minorVerts: number[] = [];
    const majorVerts: number[] = [];

    for (let v = -halfExtent; v <= halfExtent; v += step) {
      const targetArr = v % 50 === 0 ? majorVerts : minorVerts;
      targetArr.push(-halfExtent, v, 0, halfExtent, v, 0);
      targetArr.push(v, -halfExtent, 0, v, halfExtent, 0);
    }

    const minorGeo = new THREE.BufferGeometry();
    minorGeo.setAttribute('position', new THREE.Float32BufferAttribute(minorVerts, 3));
    minorGeo.applyMatrix4(planeMat);
    minorGeo.translate(nOff.x, nOff.y, nOff.z);
    const minorMat = new THREE.LineBasicMaterial({
      color: theme === 'light' ? 0x94a3b8 : 0x475569,
      transparent: true,
      opacity: theme === 'light' ? 0.28 : 0.25,
    });
    engine.sketchGridGroup.add(new THREE.LineSegments(minorGeo, minorMat));

    const majorGeo = new THREE.BufferGeometry();
    majorGeo.setAttribute('position', new THREE.Float32BufferAttribute(majorVerts, 3));
    majorGeo.applyMatrix4(planeMat);
    majorGeo.translate(nOff.x, nOff.y, nOff.z);
    const majorMat = new THREE.LineBasicMaterial({
      color: theme === 'light' ? 0x64748b : 0x64748b,
      transparent: true,
      opacity: theme === 'light' ? 0.48 : 0.45,
    });
    engine.sketchGridGroup.add(new THREE.LineSegments(majorGeo, majorMat));

    // Sketch Plane U (red) & V (green) centerlines
    const uGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-halfExtent, 0, 0),
      new THREE.Vector3(halfExtent, 0, 0),
    ]);
    uGeo.applyMatrix4(planeMat);
    uGeo.translate(nOff.x, nOff.y, nOff.z);
    engine.sketchGridGroup.add(
      new THREE.Line(uGeo, new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 }))
    );

    const vGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -halfExtent, 0),
      new THREE.Vector3(0, halfExtent, 0),
    ]);
    vGeo.applyMatrix4(planeMat);
    vGeo.translate(nOff.x, nOff.y, nOff.z);
    engine.sketchGridGroup.add(
      new THREE.Line(vGeo, new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.55 }))
    );
  }, [sketchMode, activeSketch?.plane.plane_id, sketchShowGrid, theme]);

  // Theme updates
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (engine.envTex) engine.envTex.dispose();
    const nextEnv = createStudioEnvironment(engine.renderer, theme);
    engine.envTex = nextEnv;
    engine.scene.environment = nextEnv;

    if (theme === 'light') {
      engine.lights.hemi.intensity = 0.78;
      engine.lights.key.intensity = 1.15;
      engine.lights.fill.intensity = 0.55;
      engine.lights.rim.intensity = 0.48;
    } else {
      engine.lights.hemi.intensity = 0.62;
      engine.lights.key.intensity = 1.25;
      engine.lights.fill.intensity = 0.65;
      engine.lights.rim.intensity = 0.62;
    }

    if (engine.gridHelper) {
      engine.scene.remove(engine.gridHelper);
      engine.gridHelper.geometry.dispose();
      const oldMats = Array.isArray(engine.gridHelper.material)
        ? engine.gridHelper.material
        : [engine.gridHelper.material];
      oldMats.forEach((m) => m.dispose());
    }
    const pal = theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
    const grid = new THREE.GridHelper(260, 26, pal.gridMajor, pal.gridMinor);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(0, 0, -0.15);
    const gmats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gmats.forEach((m) => {
      m.transparent = true;
      m.opacity = theme === 'light' ? 0.42 : 0.35;
      m.depthWrite = false;
    });
    engine.gridHelper = grid;
    engine.scene.add(grid);

    engine.applyDisplayStyle();
  }, [theme]);

  useEffect(() => {
    engineRef.current?.applyDisplayStyle();
  }, [displayStyle]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const prevCam = engine.activeCam;
    const nextCam = projectionMode === 'orthographic' ? engine.orthoCam : engine.perspCam;
    if (prevCam !== nextCam) {
      const dist = prevCam.position.distanceTo(engine.target);
      if (nextCam === engine.orthoCam) {
        engine.orthoHalfHeight = dist * Math.tan(THREE.MathUtils.degToRad(engine.perspCam.fov / 2));
      } else {
        const desiredDist = engine.orthoHalfHeight / Math.tan(THREE.MathUtils.degToRad(engine.perspCam.fov / 2));
        const dir = prevCam.position.clone().sub(engine.target).normalize();
        nextCam.position.copy(engine.target).addScaledVector(dir, desiredDist);
      }
      if (nextCam === engine.orthoCam) {
        nextCam.position.copy(prevCam.position);
      }
      nextCam.up.copy(prevCam.up);
      nextCam.lookAt(engine.target);
      engine.activeCam = nextCam;
      engine.syncCameraProjection();
      publishCameraQuaternion(engine.activeCam.quaternion);
    }
  }, [projectionMode]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.originPlanesGroup.visible = showOriginPlanes || sketchMode === 'picking_plane';
    engine.originAxesGroup.visible = showOriginAxes;
    if (engine.gridHelper) {
      engine.gridHelper.visible = sketchMode !== 'editing';
    }
    engine.bodyGroups.forEach((grp, bId) => {
      grp.visible = bodyVisibility[bId] !== false;
    });
    engine.updateHighlights();
  }, [showOriginPlanes, showOriginAxes, bodyVisibility, sketchMode]);

  const referenceMeshes = useCadStore((s) => s.referenceMeshes);
  const sectionAnalysis = useCadStore((s) => s.sectionAnalysis);
  const measureResult = useCadStore((s) => s.measureResult);
  const activeTool = useCadStore((s) => s.activeTool);

  // Live 3D Section Clipping Plane
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!sectionAnalysis.enabled) {
      engine.renderer.clippingPlanes = [];
      return;
    }
    const sign = sectionAnalysis.flipped ? -1 : 1;
    const normal =
      sectionAnalysis.plane === 'xy'
        ? new THREE.Vector3(0, 0, -sign)
        : sectionAnalysis.plane === 'xz'
        ? new THREE.Vector3(0, -sign, 0)
        : new THREE.Vector3(-sign, 0, 0);
    const plane = new THREE.Plane(normal, sign * sectionAnalysis.offset);
    engine.renderer.clippingPlanes = [plane];
  }, [sectionAnalysis]);

  // 3D Precision Measure Dimension Callout Line & Witness Endpoints
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    while (engine.measureGroup.children.length > 0) {
      const ch = engine.measureGroup.children[0];
      engine.measureGroup.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.Line) {
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }
    }
    if (activeTool !== 'Measure' || !measureResult || !measureResult.point_a || !measureResult.point_b) {
      return;
    }
    const pA = new THREE.Vector3(...measureResult.point_a);
    const pB = new THREE.Vector3(...measureResult.point_b);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([pA, pB]);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false });
    const line = new THREE.Line(lineGeo, lineMat);
    line.renderOrder = 999;
    engine.measureGroup.add(line);

    const sphereGeo = new THREE.SphereGeometry(1.4, 16, 16);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
    const mA = new THREE.Mesh(sphereGeo, sphereMat);
    mA.position.copy(pA);
    mA.renderOrder = 1000;
    const mB = new THREE.Mesh(sphereGeo.clone(), sphereMat.clone());
    mB.position.copy(pB);
    mB.renderOrder = 1000;
    engine.measureGroup.add(mA, mB);
  }, [activeTool, measureResult]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    while (engine.refMeshGroup.children.length > 0) {
      const ch = engine.refMeshGroup.children[0];
      engine.refMeshGroup.remove(ch);
      if (ch instanceof THREE.Mesh) {
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }
    }
    for (const rm of referenceMeshes) {
      if (!rm.visible || rm.positions.length < 9) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(rm.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(rm.normals, 3));
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.55,
        metalness: 0.1,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const wire = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xb45309, wireframe: true, transparent: true, opacity: 0.25 })
      );
      engine.refMeshGroup.add(mesh, wire);
    }
  }, [referenceMeshes]);

  useEffect(() => {
    engineRef.current?.updateHighlights();
  }, [selectedEntities, hoveredEntity, hoveredFeatureFaceIds, showVertices]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !cameraCommand) return;
    if (cameraCommand.type === 'fit') {
      engine.frameBounds(undefined, undefined, true);
    } else if (cameraCommand.type === 'home') {
      engine.frameBounds(HOME_DIRECTION, WORLD_Z_UP, true);
    } else if (cameraCommand.type === 'preset' && cameraCommand.direction) {
      const dir = new THREE.Vector3(...cameraCommand.direction);
      const up = cameraCommand.up ? new THREE.Vector3(...cameraCommand.up) : undefined;
      const customTarget =
        sketchMode === 'editing' && activeSketch
          ? new THREE.Vector3(...activeSketch.plane.origin)
          : undefined;
      engine.frameBounds(dir, up, true, customTarget);
    }
  }, [cameraCommand, sketchMode, activeSketch?.id]);

  // Let Project Geometry / 3D Peek cursor reflect active mode cleanly
  const cursorClass =
    sketchMode === 'picking_plane'
      ? 'cursor-pointer'
      : sketchMode === 'editing' && sketchPeek3D
      ? 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className={`cad-viewport-bg relative h-full w-full overflow-hidden ${cursorClass}`}
      aria-label="3D OpenCASCADE CAD Viewport"
    />
  );
};
