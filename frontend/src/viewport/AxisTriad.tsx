import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useCadStore } from '../state/useCadStore';
import { subscribeCameraQuaternion } from './cameraSync';

interface AxisDef {
  key: 'X' | 'Y' | 'Z';
  vec: THREE.Vector3;
  color: string;
  dir: [number, number, number];
  up: [number, number, number];
}

const AXES: AxisDef[] = [
  { key: 'X', vec: new THREE.Vector3(1, 0, 0), color: '#dc2626', dir: [1, 0, 0], up: [0, 0, 1] },
  { key: 'Y', vec: new THREE.Vector3(0, 1, 0), color: '#16a34a', dir: [0, 1, 0], up: [0, 0, 1] },
  { key: 'Z', vec: new THREE.Vector3(0, 0, 1), color: '#2563eb', dir: [0, 0, 1], up: [0, 1, 0] },
];

const CX = 44;
const CY = 44;
const ARM = 28;

export const AxisTriad: React.FC = () => {
  const issueCameraPreset = useCadStore((s) => s.issueCameraPreset);
  const groupRefs = useRef<Record<'X' | 'Y' | 'Z', SVGGElement | null>>({
    X: null,
    Y: null,
    Z: null,
  });
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const camOut = new THREE.Vector3();
    const rotMat = new THREE.Matrix4();

    return subscribeCameraQuaternion((q) => {
      rotMat.makeRotationFromQuaternion(q);
      camRight.setFromMatrixColumn(rotMat, 0);
      camUp.setFromMatrixColumn(rotMat, 1);
      camOut.setFromMatrixColumn(rotMat, 2);

      const projected = AXES.map((a) => ({
        axis: a,
        x: CX + a.vec.dot(camRight) * ARM,
        y: CY - a.vec.dot(camUp) * ARM,
        z: a.vec.dot(camOut),
      })).sort((a, b) => a.z - b.z);

      const svg = svgRef.current;
      for (const item of projected) {
        const g = groupRefs.current[item.axis.key];
        if (!g) continue;
        const line = g.querySelector('line');
        const circle = g.querySelector('circle');
        const text = g.querySelector('text');
        if (line) {
          line.setAttribute('x2', item.x.toFixed(2));
          line.setAttribute('y2', item.y.toFixed(2));
        }
        if (circle) {
          circle.setAttribute('cx', item.x.toFixed(2));
          circle.setAttribute('cy', item.y.toFixed(2));
        }
        if (text) {
          text.setAttribute('x', item.x.toFixed(2));
          text.setAttribute('y', (item.y + 3.1).toFixed(2));
        }
        g.style.opacity = item.z < -0.35 ? '0.55' : '1';
        if (svg) svg.appendChild(g);
      }
    });
  }, []);

  return (
    <div
      className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-col items-start"
      title="World Coordinate Triad (Z-Up) — click an axis to align camera"
    >
      <svg
        ref={svgRef}
        width={88}
        height={88}
        viewBox="0 0 88 88"
        className="overflow-visible"
      >
        <circle cx={CX} cy={CY} r={3} className="fill-cad-textMuted" />
        {AXES.map((a) => (
          <g
            key={a.key}
            ref={(el) => {
              groupRefs.current[a.key] = el;
            }}
            className="pointer-events-auto cursor-pointer"
            onClick={() => issueCameraPreset(a.dir, a.up)}
          >
            <line
              x1={CX}
              y1={CY}
              x2={CX}
              y2={CY}
              stroke={a.color}
              strokeWidth={2}
              strokeLinecap="round"
            />
            <circle cx={CX} cy={CY} r={7.5} fill={a.color} />
            <text
              x={CX}
              y={CY}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {a.key}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};
