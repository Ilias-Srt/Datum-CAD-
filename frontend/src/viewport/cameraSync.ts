import * as THREE from 'three';

type CameraOrientationListener = (quaternion: THREE.Quaternion) => void;

const listeners = new Set<CameraOrientationListener>();
const latestQuaternion = new THREE.Quaternion();

export function publishCameraQuaternion(q: THREE.Quaternion): void {
  latestQuaternion.copy(q);
  listeners.forEach((fn) => fn(latestQuaternion));
}

export function subscribeCameraQuaternion(fn: CameraOrientationListener): () => void {
  listeners.add(fn);
  fn(latestQuaternion);
  return () => {
    listeners.delete(fn);
  };
}
