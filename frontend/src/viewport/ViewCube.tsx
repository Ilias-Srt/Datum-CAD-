import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Home, Maximize2, Box, Grid } from 'lucide-react';
import { useCadStore } from '../state/useCadStore';
import { subscribeCameraQuaternion } from './cameraSync';

type Vec3 = [number, number, number];

interface FaceSpec {
  label: string;
  transform: string;
  dir: Vec3;
  up: Vec3;
  // Sub-regions for edges & corners on this face (3x3 interactive grid!)
  grid: Array<{
    title: string;
    dir: Vec3;
    up?: Vec3;
    isCenter?: boolean;
  }>;
}

const HALF = 34; // 68px cube

const CUBE_FACES: FaceSpec[] = [
  {
    label: 'FRONT',
    transform: `translateZ(${HALF}px)`,
    dir: [0, -1, 0],
    up: [0, 0, 1],
    grid: [
      { title: 'Front-Top-Left', dir: [-1, -1, 1] },
      { title: 'Front-Top', dir: [0, -1, 1] },
      { title: 'Front-Top-Right', dir: [1, -1, 1] },
      { title: 'Front-Left', dir: [-1, -1, 0] },
      { title: 'Front', dir: [0, -1, 0], up: [0, 0, 1], isCenter: true },
      { title: 'Front-Right', dir: [1, -1, 0] },
      { title: 'Front-Bottom-Left', dir: [-1, -1, -1] },
      { title: 'Front-Bottom', dir: [0, -1, -1] },
      { title: 'Front-Bottom-Right', dir: [1, -1, -1] },
    ],
  },
  {
    label: 'BACK',
    transform: `rotateY(180deg) translateZ(${HALF}px)`,
    dir: [0, 1, 0],
    up: [0, 0, 1],
    grid: [
      { title: 'Back-Top-Right', dir: [1, 1, 1] },
      { title: 'Back-Top', dir: [0, 1, 1] },
      { title: 'Back-Top-Left', dir: [-1, 1, 1] },
      { title: 'Back-Right', dir: [1, 1, 0] },
      { title: 'Back', dir: [0, 1, 0], up: [0, 0, 1], isCenter: true },
      { title: 'Back-Left', dir: [-1, 1, 0] },
      { title: 'Back-Bottom-Right', dir: [1, 1, -1] },
      { title: 'Back-Bottom', dir: [0, 1, -1] },
      { title: 'Back-Bottom-Left', dir: [-1, 1, -1] },
    ],
  },
  {
    label: 'RIGHT',
    transform: `rotateY(90deg) translateZ(${HALF}px)`,
    dir: [1, 0, 0],
    up: [0, 0, 1],
    grid: [
      { title: 'Front-Top-Right', dir: [1, -1, 1] },
      { title: 'Right-Top', dir: [1, 0, 1] },
      { title: 'Back-Top-Right', dir: [1, 1, 1] },
      { title: 'Front-Right', dir: [1, -1, 0] },
      { title: 'Right', dir: [1, 0, 0], up: [0, 0, 1], isCenter: true },
      { title: 'Back-Right', dir: [1, 1, 0] },
      { title: 'Front-Bottom-Right', dir: [1, -1, -1] },
      { title: 'Right-Bottom', dir: [1, 0, -1] },
      { title: 'Back-Bottom-Right', dir: [1, 1, -1] },
    ],
  },
  {
    label: 'LEFT',
    transform: `rotateY(-90deg) translateZ(${HALF}px)`,
    dir: [-1, 0, 0],
    up: [0, 0, 1],
    grid: [
      { title: 'Back-Top-Left', dir: [-1, 1, 1] },
      { title: 'Left-Top', dir: [-1, 0, 1] },
      { title: 'Front-Top-Left', dir: [-1, -1, 1] },
      { title: 'Back-Left', dir: [-1, 1, 0] },
      { title: 'Left', dir: [-1, 0, 0], up: [0, 0, 1], isCenter: true },
      { title: 'Front-Left', dir: [-1, -1, 0] },
      { title: 'Back-Bottom-Left', dir: [-1, 1, -1] },
      { title: 'Left-Bottom', dir: [-1, 0, -1] },
      { title: 'Front-Bottom-Left', dir: [-1, -1, -1] },
    ],
  },
  {
    label: 'TOP',
    transform: `rotateX(90deg) translateZ(${HALF}px)`,
    dir: [0, 0, 1],
    up: [0, 1, 0],
    grid: [
      { title: 'Back-Top-Left', dir: [-1, 1, 1] },
      { title: 'Back-Top', dir: [0, 1, 1] },
      { title: 'Back-Top-Right', dir: [1, 1, 1] },
      { title: 'Left-Top', dir: [-1, 0, 1] },
      { title: 'Top', dir: [0, 0, 1], up: [0, 1, 0], isCenter: true },
      { title: 'Right-Top', dir: [1, 0, 1] },
      { title: 'Front-Top-Left', dir: [-1, -1, 1] },
      { title: 'Front-Top', dir: [0, -1, 1] },
      { title: 'Front-Top-Right', dir: [1, -1, 1] },
    ],
  },
  {
    label: 'BOTTOM',
    transform: `rotateX(-90deg) translateZ(${HALF}px)`,
    dir: [0, 0, -1],
    up: [0, -1, 0],
    grid: [
      { title: 'Front-Bottom-Left', dir: [-1, -1, -1] },
      { title: 'Front-Bottom', dir: [0, -1, -1] },
      { title: 'Front-Bottom-Right', dir: [1, -1, -1] },
      { title: 'Left-Bottom', dir: [-1, 0, -1] },
      { title: 'Bottom', dir: [0, 0, -1], up: [0, -1, 0], isCenter: true },
      { title: 'Right-Bottom', dir: [1, 0, -1] },
      { title: 'Back-Bottom-Left', dir: [-1, 1, -1] },
      { title: 'Back-Bottom', dir: [0, 1, -1] },
      { title: 'Back-Bottom-Right', dir: [1, 1, -1] },
    ],
  },
];

export const ViewCube: React.FC = () => {
  const cubeRef = useRef<HTMLDivElement | null>(null);
  const issueCameraPreset = useCadStore((s) => s.issueCameraPreset);
  const issueCameraHome = useCadStore((s) => s.issueCameraHome);
  const issueCameraFit = useCadStore((s) => s.issueCameraFit);
  const projectionMode = useCadStore((s) => s.projectionMode);
  const toggleProjectionMode = useCadStore((s) => s.toggleProjectionMode);
  const theme = useCadStore((s) => s.theme);

  useEffect(() => {
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const camOut = new THREE.Vector3();
    const rotMat = new THREE.Matrix4();

    return subscribeCameraQuaternion((q) => {
      const el = cubeRef.current;
      if (!el) return;

      rotMat.makeRotationFromQuaternion(q);
      camRight.setFromMatrixColumn(rotMat, 0);
      camUp.setFromMatrixColumn(rotMat, 1);
      camOut.setFromMatrixColumn(rotMat, 2);

      // Exact Z-up CAD world -> CSS3D view matrix (column-major for CSS matrix3d)
      const m = [
        camRight.x, -camUp.x, camOut.x, 0,
        -camRight.z, camUp.z, -camOut.z, 0,
        -camRight.y, camUp.y, -camOut.y, 0,
        0, 0, 0, 1,
      ].map((v) => (Math.abs(v) < 1e-6 ? 0 : Number(v.toFixed(6))));

      el.style.transform = `matrix3d(${m.join(',')})`;
    });
  }, []);

  const isDark = theme === 'dark';

  return (
    <div className="pointer-events-none absolute right-3.5 top-3.5 z-20 flex flex-col items-end gap-1.5">
      <div className="pointer-events-auto relative flex flex-col items-center">
        {/* Top utility strip: Home + Fit All */}
        <div className="mb-1 flex w-full items-center justify-between px-0.5">
          <button
            type="button"
            onClick={issueCameraHome}
            title="Home Isometric View (Home)"
            className="flex h-6 w-6 items-center justify-center rounded border border-cad-border bg-cad-panel/90 text-cad-textMuted shadow-sm backdrop-blur-sm transition hover:border-cad-accent hover:text-cad-accent"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={issueCameraFit}
            title="Fit All (F)"
            className="flex h-6 w-6 items-center justify-center rounded border border-cad-border bg-cad-panel/90 text-cad-textMuted shadow-sm backdrop-blur-sm transition hover:border-cad-accent hover:text-cad-accent"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>

        {/* 3D Interactive Inventor-style ViewCube */}
        <div
          className="relative flex items-center justify-center"
          style={{ width: 108, height: 108, perspective: 360 }}
        >
          <div
            ref={cubeRef}
            className="relative"
            style={{
              width: HALF * 2,
              height: HALF * 2,
              transformStyle: 'preserve-3d',
            }}
          >
            {CUBE_FACES.map((face) => (
              <div
                key={face.label}
                className="absolute inset-0 grid select-none"
                style={{
                  transform: face.transform,
                  backfaceVisibility: 'hidden',
                  gridTemplateColumns: '12px 1fr 12px',
                  gridTemplateRows: '12px 1fr 12px',
                  backgroundColor: isDark ? 'rgba(36, 42, 54, 0.94)' : 'rgba(248, 250, 252, 0.95)',
                  border: isDark ? '1px solid #475569' : '1px solid #94a3b8',
                  boxShadow: isDark
                    ? 'inset 0 0 0 1px rgba(255,255,255,0.04)'
                    : 'inset 0 0 0 1px rgba(255,255,255,0.75)',
                }}
              >
                {face.grid.map((cell, idx) => (
                  <button
                    key={`${face.label}-${idx}`}
                    type="button"
                    title={`View: ${cell.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      issueCameraPreset(cell.dir, cell.up);
                    }}
                    className={`flex items-center justify-center border-0 p-0 transition-colors ${
                      cell.isCenter
                        ? 'font-mono text-[9.5px] font-semibold tracking-wider text-cad-text hover:bg-cad-accent hover:text-white'
                        : 'hover:bg-cad-accent/70'
                    }`}
                  >
                    {cell.isCenter ? face.label : ''}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Orthographic / Perspective Toggle Pill */}
        <button
          type="button"
          onClick={toggleProjectionMode}
          title="Switch Camera Projection (Perspective / Orthographic)"
          className="mt-0.5 flex items-center gap-1.5 rounded border border-cad-border bg-cad-panel/90 px-2 py-0.5 text-[10px] font-medium text-cad-textMuted shadow-sm backdrop-blur-sm transition hover:border-cad-accent hover:text-cad-accent"
        >
          {projectionMode === 'orthographic' ? (
            <>
              <Grid className="h-3 w-3 text-cad-accent" />
              <span>Ortho</span>
            </>
          ) : (
            <>
              <Box className="h-3 w-3 text-cad-accent" />
              <span>Persp</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
