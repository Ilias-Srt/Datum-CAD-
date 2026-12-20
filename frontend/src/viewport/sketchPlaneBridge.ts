export interface SketchProjectionBridge {
  screenToPlane: (clientX: number, clientY: number) => [number, number] | null;
  planeToScreen: (u: number, v: number) => [number, number] | null;
  getPixelsPerMm: () => number;
  getViewportRect: () => DOMRect | null;
}

let activeBridge: SketchProjectionBridge | null = null;
const projectionListeners = new Set<() => void>();

export function registerSketchBridge(bridge: SketchProjectionBridge | null): void {
  activeBridge = bridge;
  notifySketchProjectionChanged();
}

export function getSketchBridge(): SketchProjectionBridge | null {
  return activeBridge;
}

export function notifySketchProjectionChanged(): void {
  projectionListeners.forEach((fn) => fn());
}

export function subscribeSketchProjection(fn: () => void): () => void {
  projectionListeners.add(fn);
  return () => {
    projectionListeners.delete(fn);
  };
}
