import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useCadStore } from '../state/useCadStore';
import type { MateConnectorRef } from '../types/assembly';
import type { TessellatedBody, ThemeMode } from '../types/cad';
import { publishCameraQuaternion } from './cameraSync';

const HOME_DIR = new THREE.Vector3(0.74, -0.78, 0.54).normalize();
const WORLD_Z_UP = new THREE.Vector3(0, 0, 1);

function buildOrthonormalFrame(zRaw: [number, number, number]): {
  x: [number, number, number];
  y: [number, number, number];
  z: [number, number, number];
} {
  const z = new THREE.Vector3(...zRaw).normalize();
  const ref = Math.abs(z.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const x = new THREE.Vector3().crossVectors(ref, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  return {
    x: [x.x, x.y, x.z],
    y: [y.x, y.y, y.z],
    z: [z.x, z.y, z.z],
  };
}

function disposeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      }
    });
  }
}

function createStudioEnv(renderer: THREE.WebGLRenderer, theme: ThemeMode): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(theme === 'light' ? 0xeef2f7 : 0x1c212c);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const panels =
    theme === 'light'
      ? [
          { p: [0, 0, 12], s: [18, 18, 0.5], c: 0xffffff },
          { p: [12, -10, 6], s: [10, 10, 0.5], c: 0xfffbf4 },
          { p: [-12, 8, 4], s: [12, 8, 0.5], c: 0xe6effc },
        ]
      : [
          { p: [0, 0, 12], s: [16, 16, 0.5], c: 0x7c8aa3 },
          { p: [12, -10, 6], s: [10, 10, 0.5], c: 0xcbd5e1 },
        ];
  for (const pl of panels) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: pl.c }));
    m.position.set(pl.p[0], pl.p[1], pl.p[2]);
    m.scale.set(pl.s[0], pl.s[1], pl.s[2]);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  }
  const rt = pmrem.fromScene(envScene, 0.04);
  geo.dispose();
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) o.material.dispose();
  });
  pmrem.dispose();
  return rt.texture;
}

function buildConnectorTriad(
  originWorld: THREE.Vector3,
  xW: THREE.Vector3,
  yW: THREE.Vector3,
  zW: THREE.Vector3,
  accentHex: number
): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(originWorld);
  const len = 14;

  const mkLine = (dir: THREE.Vector3, col: number) => {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      dir.clone().normalize().multiplyScalar(len),
    ]);
    const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, depthTest: false }));
    ln.renderOrder = 35;
    return ln;
  };
  g.add(mkLine(xW, 0xef4444));
  g.add(mkLine(yW, 0x10b981));
  g.add(mkLine(zW, 0x2563eb));

  const ringGeo = new THREE.TorusGeometry(3.2, 0.45, 8, 24);
  const basis = new THREE.Matrix4().makeBasis(xW.clone().normalize(), yW.clone().normalize(), zW.clone().normalize());
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({ color: accentHex, depthTest: false })
  );
  ring.quaternion.setFromRotationMatrix(basis);
  ring.renderOrder = 36;
  g.add(ring);
  return g;
}

export const AssemblyViewport: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const assembly = useCadStore((s) => s.assembly);
  const theme = useCadStore((s) => s.theme);
  const displayStyle = useCadStore((s) => s.displayStyle);
  const projectionMode = useCadStore((s) => s.projectionMode);
  const selectedInstanceId = useCadStore((s) => s.selectedInstanceId);
  const isolatedInstanceId = useCadStore((s) => s.isolatedInstanceId);
  const assemblyToolMode = useCadStore((s) => s.assemblyToolMode);
  const activeRelationDialog = useCadStore((s) => s.activeRelationDialog);
  const showCenterOfMass = useCadStore((s) => s.showCenterOfMass);
  const showPrincipalAxes = useCadStore((s) => s.showPrincipalAxes);
  const cameraCommand = useCadStore((s) => s.cameraCommand);

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    envTex: THREE.Texture | null;
    compRoot: THREE.Group;
    trailsGroup: THREE.Group;
    interferenceGroup: THREE.Group;
    mateGroup: THREE.Group;
    gizmoGroup: THREE.Group;
    comGroup: THREE.Group;
    compGroups: Map<string, THREE.Group>;
    pickableFaces: THREE.Object3D[];
    gizmoAxes: THREE.Object3D[];
    target: THREE.Vector3;
    orthoHalfHeight: number;
    hasFramed: boolean;
    syncProj: () => void;
    frameAll: (dir?: THREE.Vector3, up?: THREE.Vector3) => void;
  } | null>(null);

  // Initialize Three.js WebGL context once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const perspCam = new THREE.PerspectiveCamera(34, w / h, 0.2, 6000);
    perspCam.up.copy(WORLD_Z_UP);

    const orthoCam = new THREE.OrthographicCamera(-90 * (w / h), 90 * (w / h), 90, -90, 0.1, 6000);
    orthoCam.up.copy(WORLD_Z_UP);

    const target = new THREE.Vector3(0, 8, 32);
    const initPos = target.clone().addScaledVector(HOME_DIR, 260);
    perspCam.position.copy(initPos);
    perspCam.lookAt(target);
    orthoCam.position.copy(initPos);
    orthoCam.lookAt(target);

    scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c4d4, 0.8));
    const key = new THREE.DirectionalLight(0xfffdf8, 1.15);
    key.position.set(180, -220, 260);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fill.position.set(-200, -90, 130);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xe2e8f0, 0.48);
    rim.position.set(-40, 220, 120);
    scene.add(rim);

    const initTheme = useCadStore.getState().theme;
    const envTex = createStudioEnv(renderer, initTheme);
    scene.environment = envTex;

    const grid = new THREE.GridHelper(320, 32, 0xc5cedb, 0xdce2ec);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(0, 0, -0.2);
    const gmats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gmats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.36;
      m.depthWrite = false;
    });
    scene.add(grid);

    const compRoot = new THREE.Group();
    const trailsGroup = new THREE.Group();
    const interferenceGroup = new THREE.Group();
    const mateGroup = new THREE.Group();
    const gizmoGroup = new THREE.Group();
    const comGroup = new THREE.Group();
    scene.add(compRoot, trailsGroup, interferenceGroup, mateGroup, gizmoGroup, comGroup);

    const engine = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      activeCam: useCadStore.getState().projectionMode === 'orthographic' ? orthoCam : perspCam,
      envTex,
      compRoot,
      trailsGroup,
      interferenceGroup,
      mateGroup,
      gizmoGroup,
      comGroup,
      compGroups: new Map<string, THREE.Group>(),
      pickableFaces: [] as THREE.Object3D[],
      gizmoAxes: [] as THREE.Object3D[],
      target,
      orthoHalfHeight: 95,
      hasFramed: false,
      syncProj: () => {
        const cw = Math.max(container.clientWidth, 1);
        const ch = Math.max(container.clientHeight, 1);
        const asp = cw / ch;
        perspCam.aspect = asp;
        perspCam.updateProjectionMatrix();
        orthoCam.left = -engine.orthoHalfHeight * asp;
        orthoCam.right = engine.orthoHalfHeight * asp;
        orthoCam.top = engine.orthoHalfHeight;
        orthoCam.bottom = -engine.orthoHalfHeight;
        orthoCam.updateProjectionMatrix();
      },
      frameAll: (dir?: THREE.Vector3, up?: THREE.Vector3) => {
        const box = new THREE.Box3().setFromObject(engine.compRoot);
        if (box.isEmpty()) box.set(new THREE.Vector3(-60, -40, 0), new THREE.Vector3(60, 40, 80));
        const sphere = new THREE.Sphere();
        box.getBoundingSphere(sphere);
        const rad = Math.max(sphere.radius, 25);
        const c = sphere.center;
        const d = (dir ? dir.clone() : engine.activeCam.position.clone().sub(engine.target)).normalize();
        if (d.lengthSq() < 1e-5) d.copy(HOME_DIR);
        const u = up ? up.clone().normalize() : WORLD_Z_UP.clone();
        const dist = (rad / Math.sin(THREE.MathUtils.degToRad(perspCam.fov * 0.5))) * 1.2;
        engine.target.copy(c);
        engine.orthoHalfHeight = rad * 1.3;
        const pos = c.clone().addScaledVector(d, dist);
        perspCam.position.copy(pos);
        perspCam.up.copy(u);
        perspCam.lookAt(c);
        orthoCam.position.copy(pos);
        orthoCam.up.copy(u);
        orthoCam.lookAt(c);
        engine.syncProj();
        publishCameraQuaternion(engine.activeCam.quaternion);
      },
    };
    engineRef.current = engine;
    publishCameraQuaternion(engine.activeCam.quaternion);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    let mode: 'none' | 'orbit' | 'pan' | 'gizmo' | 'drag_kinematic' | 'free_rotate' = 'none';
    let lastX = 0;
    let lastY = 0;
    let startX = 0;
    let startY = 0;
    let moved = false;

    let activeGizmoAxis = new THREE.Vector3(1, 0, 0);
    let gizmoInstId = '';
    let gizmoStartPos = new THREE.Vector3();
    let gizmoStartT = 0;

    let dragInstId = '';
    let dragPlane = new THREE.Plane();
    let dragOffset = new THREE.Vector3();
    let lastDragSend = 0;

    let rotInstId = '';
    let rotBaseQuat = new THREE.Quaternion();

    const getNdc = (cx: number, cy: number) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.x = ((cx - r.left) / r.width) * 2 - 1;
      ndc.y = -((cy - r.top) / r.height) * 2 + 1;
    };

    const projectAxis = (cx: number, cy: number, orig: THREE.Vector3, dir: THREE.Vector3): number | null => {
      getNdc(cx, cy);
      raycaster.setFromCamera(ndc, engine.activeCam);
      const w0 = raycaster.ray.origin.clone().sub(orig);
      const b = dir.dot(raycaster.ray.direction);
      const d = dir.dot(w0);
      const e = raycaster.ray.direction.dot(w0);
      const denom = 1 - b * b;
      if (Math.abs(denom) < 1e-6) return null;
      return (d - b * e) / denom;
    };

    const syncInactive = () => {
      const src = engine.activeCam;
      const dst = src === perspCam ? orthoCam : perspCam;
      dst.position.copy(src.position);
      dst.up.copy(src.up);
      dst.lookAt(engine.target);
      publishCameraQuaternion(src.quaternion);
    };

    const onPointerDown = (ev: PointerEvent) => {
      renderer.domElement.setPointerCapture(ev.pointerId);
      startX = ev.clientX;
      startY = ev.clientY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      moved = false;

      const isMid = ev.button === 1;
      const isRight = ev.button === 2;
      const isLeft = ev.button === 0;

      if ((isMid && ev.shiftKey) || (isRight && ev.shiftKey) || ev.buttons === 6) {
        mode = 'pan';
        return;
      }
      if (isMid || isRight || (isLeft && ev.altKey)) {
        mode = 'orbit';
        return;
      }

      if (!isLeft) return;
      const state = useCadStore.getState();

      // 1. Check Free-Move Gizmo Axes
      if (state.assemblyToolMode === 'free_move' && engine.gizmoAxes.length > 0 && state.selectedInstanceId) {
        getNdc(ev.clientX, ev.clientY);
        raycaster.setFromCamera(ndc, engine.activeCam);
        const hits = raycaster.intersectObjects(engine.gizmoAxes, true);
        if (hits.length > 0) {
          const axisVec = hits[0].object.userData.axisVec as [number, number, number] | undefined;
          const comp = state.assembly?.components.find((c) => c.instance_id === state.selectedInstanceId);
          if (axisVec && comp) {
            activeGizmoAxis.set(...axisVec).normalize();
            gizmoInstId = comp.instance_id;
            gizmoStartPos.set(...comp.position);
            const t0 = projectAxis(ev.clientX, ev.clientY, gizmoStartPos, activeGizmoAxis);
            if (t0 !== null) {
              gizmoStartT = t0;
              mode = 'gizmo';
              return;
            }
          }
        }
      }

      // 2. Interactive Drag-to-Test Kinematic Motion or Free Rotate
      if (state.assemblyToolMode === 'drag_motion' || state.assemblyToolMode === 'free_rotate') {
        getNdc(ev.clientX, ev.clientY);
        raycaster.setFromCamera(ndc, engine.activeCam);
        const hits = raycaster.intersectObjects(engine.pickableFaces, false);
        if (hits.length > 0) {
          const instId = hits[0].object.userData.instanceId as string;
          const comp = state.assembly?.components.find((c) => c.instance_id === instId);
          if (comp && !comp.grounded) {
            state.setSelectedInstanceId(instId);
            if (state.assemblyToolMode === 'free_rotate') {
              rotInstId = instId;
              rotBaseQuat.set(...comp.quaternion);
              mode = 'free_rotate';
              return;
            }
            dragInstId = instId;
            const camDir = new THREE.Vector3();
            engine.activeCam.getWorldDirection(camDir);
            dragPlane.setFromNormalAndCoplanarPoint(camDir, hits[0].point);
            dragOffset.set(...comp.position).sub(hits[0].point);
            mode = 'drag_kinematic';
            return;
          }
        }
      }

      mode = 'none';
    };

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;

      if (mode === 'orbit') {
        const cam = engine.activeCam;
        const off = cam.position.clone().sub(engine.target);
        const qYaw = new THREE.Quaternion().setFromAxisAngle(WORLD_Z_UP, -dx * 0.0068);
        off.applyQuaternion(qYaw);
        cam.up.applyQuaternion(qYaw).normalize();
        const right = new THREE.Vector3().crossVectors(off.clone().negate().normalize(), cam.up).normalize();
        if (right.lengthSq() > 1e-6) {
          const qPitch = new THREE.Quaternion().setFromAxisAngle(right, -dy * 0.0068);
          off.applyQuaternion(qPitch);
          cam.up.applyQuaternion(qPitch).normalize();
        }
        cam.position.copy(engine.target).add(off);
        cam.lookAt(engine.target);
        syncInactive();
        return;
      }

      if (mode === 'pan') {
        const cam = engine.activeCam;
        const rect = renderer.domElement.getBoundingClientRect();
        const viewH = Math.max(rect.height, 1);
        const wpp =
          cam instanceof THREE.PerspectiveCamera
            ? (2 * cam.position.distanceTo(engine.target) * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / viewH
            : (engine.orthoHalfHeight * 2) / viewH;
        const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
        const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
        const delta = right.multiplyScalar(-dx * wpp).addScaledVector(up, dy * wpp);
        cam.position.add(delta);
        engine.target.add(delta);
        cam.lookAt(engine.target);
        syncInactive();
        return;
      }

      if (mode === 'gizmo' && gizmoInstId) {
        const tCur = projectAxis(ev.clientX, ev.clientY, gizmoStartPos, activeGizmoAxis);
        if (tCur !== null) {
          const next = gizmoStartPos.clone().addScaledVector(activeGizmoAxis, tCur - gizmoStartT);
          const now = performance.now();
          if (now - lastDragSend > 45) {
            lastDragSend = now;
            void useCadStore.getState().updateAssemblyComponent(gizmoInstId, {
              position: [Number(next.x.toFixed(2)), Number(next.y.toFixed(2)), Number(next.z.toFixed(2))],
            });
          }
        }
        return;
      }

      if (mode === 'free_rotate' && rotInstId) {
        const totalDx = ev.clientX - startX;
        const totalDy = ev.clientY - startY;
        const qZ = new THREE.Quaternion().setFromAxisAngle(WORLD_Z_UP, totalDx * 0.01);
        const camRight = new THREE.Vector3().setFromMatrixColumn(engine.activeCam.matrixWorld, 0).normalize();
        const qX = new THREE.Quaternion().setFromAxisAngle(camRight, totalDy * 0.01);
        const qNext = qZ.multiply(qX).multiply(rotBaseQuat).normalize();
        const now = performance.now();
        if (now - lastDragSend > 55) {
          lastDragSend = now;
          void useCadStore.getState().updateAssemblyComponent(rotInstId, {
            quaternion: [qNext.x, qNext.y, qNext.z, qNext.w],
          });
        }
        return;
      }

      if (mode === 'drag_kinematic' && dragInstId) {
        getNdc(ev.clientX, ev.clientY);
        raycaster.setFromCamera(ndc, engine.activeCam);
        const hitPt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(dragPlane, hitPt)) {
          const targetP = hitPt.add(dragOffset);
          const now = performance.now();
          if (now - lastDragSend > 45) {
            lastDragSend = now;
            void useCadStore.getState().dragAssemblyComponent(dragInstId, [targetP.x, targetP.y, targetP.z]);
          }
        }
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (renderer.domElement.hasPointerCapture(ev.pointerId)) {
        renderer.domElement.releasePointerCapture(ev.pointerId);
      }
      const wasClick = !moved && ev.button === 0 && !ev.altKey;
      mode = 'none';
      if (!wasClick) return;

      getNdc(ev.clientX, ev.clientY);
      raycaster.setFromCamera(ndc, engine.activeCam);
      const hits = raycaster.intersectObjects(engine.pickableFaces, false);
      const state = useCadStore.getState();

      if (hits.length === 0) {
        if (state.assemblyToolMode !== 'picking_mate') {
          state.setSelectedInstanceId(null);
        }
        return;
      }

      const ud = hits[0].object.userData;
      const instId = ud.instanceId as string;
      const faceId = ud.faceId as string;
      const partId = ud.partId as string;

      if (state.assemblyToolMode === 'picking_mate' && state.activeRelationDialog) {
        const body = state.assembly?.part_geometries[partId];
        const face = body?.faces.find((f) => f.face_id === faceId);
        if (face) {
          const meta = face.metadata;
          const zDir: [number, number, number] =
            meta.surface_type === 'cylinder' || meta.surface_type === 'cone'
              ? meta.axis ?? [0, 0, 1]
              : meta.normal ?? [0, 0, 1];
          const origin: [number, number, number] =
            meta.surface_type === 'cylinder' || meta.surface_type === 'cone'
              ? meta.origin ?? meta.center
              : meta.center;
          const frame = buildOrthonormalFrame(zDir);
          const conn: MateConnectorRef = {
            instance_id: instId,
            ref_kind: 'face',
            ref_id: faceId,
            origin,
            x_axis: frame.x,
            y_axis: frame.y,
            z_axis: frame.z,
          };
          state.assignMateConnectorPick(conn);
        }
        return;
      }

      state.setSelectedInstanceId(instId);
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const cam = engine.activeCam;
      const factor = ev.deltaY > 0 ? 1.12 : 1 / 1.12;
      if (cam instanceof THREE.PerspectiveCamera) {
        const off = cam.position.clone().sub(engine.target);
        const dist = THREE.MathUtils.clamp(off.length() * factor, 10, 2600);
        off.setLength(dist);
        cam.position.copy(engine.target).add(off);
        cam.lookAt(engine.target);
        engine.orthoHalfHeight = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      } else {
        engine.orthoHalfHeight = THREE.MathUtils.clamp(engine.orthoHalfHeight * factor, 4, 1500);
        engine.syncProj();
      }
      syncInactive();
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
      const st = useCadStore.getState();
      if (st.workspaceMode !== 'assembly') return;
      const k = ev.key.toLowerCase();
      if (k === 'g') {
        ev.preventDefault();
        st.setAssemblyToolMode('free_move');
      } else if (k === 'r') {
        ev.preventDefault();
        st.setAssemblyToolMode('free_rotate');
      } else if (k === 'f') {
        ev.preventDefault();
        engine.frameAll();
      } else if (ev.key === 'Escape') {
        if (st.activeRelationDialog) st.closeRelationDialog();
        else st.setAssemblyToolMode('select');
      }
    };

    const onContext = (e: MouseEvent) => e.preventDefault();

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown);

    const ro = new ResizeObserver(() => {
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      renderer.setSize(cw, ch);
      engine.syncProj();
    });
    ro.observe(container);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      renderer.render(scene, engine.activeCam);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      disposeGroup(compRoot);
      disposeGroup(trailsGroup);
      disposeGroup(interferenceGroup);
      disposeGroup(mateGroup);
      disposeGroup(gizmoGroup);
      disposeGroup(comGroup);
      engine.envTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
      engineRef.current = null;
    };
  }, []);

  const sectionAnalysis = useCadStore((s) => s.sectionAnalysis);

  // Live 3D Section Clipping Plane in Assembly Viewport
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

  // Structural geometry key — NEVER changes during Drive/Drag/Explode so meshes stay on GPU at 60 FPS!
  const geomStructureKey = assembly
    ? `${assembly.assembly_id}|${Object.keys(assembly.part_geometries).join(',')}|${assembly.components
        .map((c) => `${c.instance_id}:${c.part_id}:${c.visible}:${c.suppressed}:${c.transparent}:${c.grounded}`)
        .join(';')}|${assembly.interferences.length}`
    : '';

  // Heavy Geometry Build Effect (runs ONLY when parts/visibility/selection/style change — NOT on pose ticks!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !assembly) return;

    disposeGroup(engine.compRoot);
    disposeGroup(engine.interferenceGroup);
    engine.compGroups.clear();
    engine.pickableFaces = [];

    const ef = assembly.explode_factor;

    const addBodyToGroup = (
      grp: THREE.Group,
      body: TessellatedBody,
      instId: string,
      partId: string,
      isSelected: boolean,
      isGhost: boolean,
      isFaded: boolean
    ) => {
      const baseApp = body.appearance ?? { color: '#cbd2dc', metalness: 0.45, roughness: 0.4, opacity: 1.0 };
      const showFaces = displayStyle !== 'wireframe';
      const showEdges = displayStyle !== 'shaded';

      for (const face of body.faces) {
        const fApp = face.appearance ?? baseApp;
        const opacity = isFaded ? 0.14 : isGhost ? 0.25 : displayStyle === 'hidden_edges' ? 0.72 : fApp.opacity;
        const transparent = opacity < 0.99;

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(face.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(face.normals, 3));
        geo.setIndex(face.indices);
        geo.computeBoundingSphere();

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(isSelected ? '#3b82f6' : fApp.color),
          metalness: fApp.metalness,
          roughness: fApp.roughness,
          opacity,
          transparent,
          depthWrite: !transparent,
          emissive: isSelected ? new THREE.Color('#1d4ed8') : new THREE.Color(0x000000),
          emissiveIntensity: isSelected ? 0.18 : 0,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1.2,
          polygonOffsetUnits: 1.2,
        });

        const mesh = new THREE.Mesh(geo, mat);
        mesh.visible = showFaces;
        mesh.userData = { instanceId: instId, faceId: face.face_id, partId };
        grp.add(mesh);
        if (!isFaded) engine.pickableFaces.push(mesh);
      }

      if (showEdges) {
        for (const edge of body.edges) {
          if (edge.points.length < 6) continue;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(edge.points, 3));
          const ln = new THREE.Line(
            geo,
            new THREE.LineBasicMaterial({
              color: isSelected ? 0x1d4ed8 : theme === 'light' ? 0x1c2430 : 0x0f141c,
              transparent: true,
              opacity: isFaded ? 0.14 : isGhost ? 0.3 : 0.85,
            })
          );
          ln.renderOrder = 2;
          grp.add(ln);
        }
      }
    };

    for (const comp of assembly.components) {
      if (comp.suppressed || !comp.visible) continue;
      const body = assembly.part_geometries[comp.part_id];
      if (!body) continue;

      const isSel = selectedInstanceId === comp.instance_id;
      const isFaded = isolatedInstanceId !== null && isolatedInstanceId !== comp.instance_id;

      const grp = new THREE.Group();
      const ex = comp.position[0] + comp.explode_offset[0] * ef;
      const ey = comp.position[1] + comp.explode_offset[1] * ef;
      const ez = comp.position[2] + comp.explode_offset[2] * ef;
      grp.position.set(ex, ey, ez);
      grp.quaternion.set(comp.quaternion[0], comp.quaternion[1], comp.quaternion[2], comp.quaternion[3]);

      addBodyToGroup(grp, body, comp.instance_id, comp.part_id, isSel, comp.transparent, isFaded);
      engine.compRoot.add(grp);
      engine.compGroups.set(comp.instance_id, grp);
    }

    // Crimson Translucent Interference Volumes
    for (const pair of assembly.interferences) {
      for (const face of pair.mesh.faces) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(face.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(face.normals, 3));
        geo.setIndex(face.indices);
        const mat = new THREE.MeshBasicMaterial({
          color: 0xdc2626,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthTest: false,
        });
        const m = new THREE.Mesh(geo, mat);
        m.renderOrder = 28;
        engine.interferenceGroup.add(m);
      }
    }

    if (!engine.hasFramed && assembly.components.length > 0) {
      engine.hasFramed = true;
      engine.frameAll(HOME_DIR, WORLD_Z_UP);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    geomStructureKey,
    assembly?.part_geometries,
    displayStyle,
    theme,
    selectedInstanceId,
    isolatedInstanceId,
  ]);

  // Ultra-Fast Pose, Explode Trail, Gizmo & Mate Connector Effect (<0.1ms per Drive/Drag frame!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !assembly) return;

    disposeGroup(engine.trailsGroup);
    disposeGroup(engine.mateGroup);
    disposeGroup(engine.gizmoGroup);
    engine.gizmoAxes = [];

    const ef = assembly.explode_factor;

    for (const comp of assembly.components) {
      if (comp.suppressed || !comp.visible) continue;
      const ex = comp.position[0] + comp.explode_offset[0] * ef;
      const ey = comp.position[1] + comp.explode_offset[1] * ef;
      const ez = comp.position[2] + comp.explode_offset[2] * ef;

      const grp = engine.compGroups.get(comp.instance_id);
      if (grp) {
        grp.position.set(ex, ey, ez);
        grp.quaternion.set(comp.quaternion[0], comp.quaternion[1], comp.quaternion[2], comp.quaternion[3]);
      }

      // Dashed Explode Trail Line
      if (ef > 0.01 && Math.hypot(...comp.explode_offset) > 0.5) {
        const trailGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(...comp.position),
          new THREE.Vector3(ex, ey, ez),
        ]);
        const trail = new THREE.Line(
          trailGeo,
          new THREE.LineDashedMaterial({ color: 0xd97706, dashSize: 3.5, gapSize: 2.5, transparent: true, opacity: 0.78 })
        );
        trail.computeLineDistances();
        engine.trailsGroup.add(trail);
      }

      // Free-Move Triad Gizmo on Selected Component
      const isSel = selectedInstanceId === comp.instance_id;
      if (isSel && assemblyToolMode === 'free_move' && !comp.grounded) {
        const gAnchor = new THREE.Group();
        gAnchor.position.set(ex, ey, ez);
        const axes: Array<{ v: [number, number, number]; col: number }> = [
          { v: [1, 0, 0], col: 0xef4444 },
          { v: [0, 1, 0], col: 0x10b981 },
          { v: [0, 0, 1], col: 0x2563eb },
        ];
        for (const ax of axes) {
          const dir = new THREE.Vector3(...ax.v);
          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.9, 0.9, 34, 10),
            new THREE.MeshBasicMaterial({ color: ax.col, depthTest: false })
          );
          shaft.position.copy(dir.clone().multiplyScalar(17));
          shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          shaft.userData = { axisVec: ax.v };
          shaft.renderOrder = 25;

          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(3.0, 8.5, 14),
            new THREE.MeshBasicMaterial({ color: ax.col, depthTest: false })
          );
          cone.position.copy(dir.clone().multiplyScalar(36));
          cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          cone.userData = { axisVec: ax.v };
          cone.renderOrder = 26;

          gAnchor.add(shaft, cone);
          engine.gizmoAxes.push(shaft, cone);
        }
        engine.gizmoGroup.add(gAnchor);
      }
    }

    // Mate Connector Triads when Joint / Constraint dialog is open
    if (activeRelationDialog) {
      const renderConn = (conn: MateConnectorRef | null, hex: number) => {
        if (!conn) return;
        const comp = assembly.components.find((c) => c.instance_id === conn.instance_id);
        if (!comp) return;
        const q = new THREE.Quaternion(...comp.quaternion);
        const p = new THREE.Vector3(
          comp.position[0] + comp.explode_offset[0] * ef,
          comp.position[1] + comp.explode_offset[1] * ef,
          comp.position[2] + comp.explode_offset[2] * ef
        );
        const oW = new THREE.Vector3(...conn.origin).applyQuaternion(q).add(p);
        const xW = new THREE.Vector3(...conn.x_axis).applyQuaternion(q);
        const yW = new THREE.Vector3(...conn.y_axis).applyQuaternion(q);
        const zW = new THREE.Vector3(...conn.z_axis).applyQuaternion(q);
        engine.mateGroup.add(buildConnectorTriad(oW, xW, yW, zW, hex));
      };
      renderConn(activeRelationDialog.connectorA, 0x2563eb);
      renderConn(activeRelationDialog.connectorB, 0x10b981);
    }
  }, [assembly?.components, assembly?.explode_factor, selectedInstanceId, assemblyToolMode, activeRelationDialog]);

  // Assembly Center of Mass 3D Target Marker
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    disposeGroup(engine.comGroup);

    const phys = assembly?.physical_properties;
    if (!showCenterOfMass || !phys || phys.mass_g <= 0) return;

    const marker = new THREE.Group();
    marker.position.set(...phys.center_of_mass);
    const radius = 4.2;
    const yMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, depthTest: false });
    const bMat = new THREE.MeshBasicMaterial({ color: 0x111827, transparent: true, opacity: 0.92, depthTest: false });
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const phiStart = ix === 0 ? (iy === 0 ? 0 : Math.PI * 0.5) : iy === 0 ? Math.PI * 1.5 : Math.PI;
          const oct = new THREE.Mesh(
            new THREE.SphereGeometry(radius, 12, 8, phiStart, Math.PI * 0.5, iz === 0 ? 0 : Math.PI * 0.5, Math.PI * 0.5),
            (ix + iy + iz) % 2 === 0 ? yMat : bMat
          );
          oct.renderOrder = 32;
          marker.add(oct);
        }
      }
    }
    const arm = radius * 2.8;
    const cGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-arm, 0, 0), new THREE.Vector3(arm, 0, 0),
      new THREE.Vector3(0, -arm, 0), new THREE.Vector3(0, arm, 0),
      new THREE.Vector3(0, 0, -arm), new THREE.Vector3(0, 0, arm),
    ]);
    const cross = new THREE.LineSegments(cGeo, new THREE.LineBasicMaterial({ color: 0x111827, depthTest: false }));
    cross.renderOrder = 31;
    marker.add(cross);

    if (showPrincipalAxes && phys.principal_axes.length === 3) {
      const pCols = [0xe11d48, 0x059669, 0x2563eb];
      phys.principal_axes.forEach((ax, i) => {
        const d = new THREE.Vector3(...ax).normalize().multiplyScalar(48);
        const ln = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([d.clone().negate(), d]),
          new THREE.LineDashedMaterial({ color: pCols[i], dashSize: 3.5, gapSize: 2, depthTest: false })
        );
        ln.computeLineDistances();
        ln.renderOrder = 30;
        marker.add(ln);
      });
    }
    engine.comGroup.add(marker);
  }, [assembly?.physical_properties, showCenterOfMass, showPrincipalAxes]);

  // Projection & Theme updates
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.envTex) engine.envTex.dispose();
    engine.envTex = createStudioEnv(engine.renderer, theme);
    engine.scene.environment = engine.envTex;
  }, [theme]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const next = projectionMode === 'orthographic' ? engine.orthoCam : engine.perspCam;
    if (engine.activeCam !== next) {
      next.position.copy(engine.activeCam.position);
      next.up.copy(engine.activeCam.up);
      next.lookAt(engine.target);
      engine.activeCam = next;
      engine.syncProj();
      publishCameraQuaternion(next.quaternion);
    }
  }, [projectionMode]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !cameraCommand) return;
    if (cameraCommand.type === 'fit') engine.frameAll();
    else if (cameraCommand.type === 'home') engine.frameAll(HOME_DIR, WORLD_Z_UP);
    else if (cameraCommand.type === 'preset' && cameraCommand.direction) {
      engine.frameAll(
        new THREE.Vector3(...cameraCommand.direction),
        cameraCommand.up ? new THREE.Vector3(...cameraCommand.up) : undefined
      );
    }
  }, [cameraCommand]);

  return (
    <div
      ref={containerRef}
      className={`cad-viewport-bg relative h-full w-full overflow-hidden ${
        assemblyToolMode === 'drag_motion' ? 'cursor-grab' : 'cursor-crosshair'
      }`}
      aria-label="3D OpenCASCADE Assembly Viewport"
    />
  );
};
