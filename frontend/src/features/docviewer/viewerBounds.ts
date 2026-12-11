export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;
export const ZOOM_STEP = 0.25;
export const DEFAULT_ZOOM = 1;

export function clampPage(page: number, pageCount: number): number {
  const count = Math.max(1, Number(pageCount) || 1);
  const raw = Number(page);
  if (!Number.isFinite(raw)) return 1;
  return Math.min(count, Math.max(1, Math.round(raw)));
}

export function clampZoom(zoom: number): number {
  const raw = Number(zoom);
  if (!Number.isFinite(raw)) return DEFAULT_ZOOM;
  const stepped = Math.round(raw / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(stepped.toFixed(2))));
}

export function zoomIn(zoom: number): number {
  return clampZoom((Number(zoom) || DEFAULT_ZOOM) + ZOOM_STEP);
}

export function zoomOut(zoom: number): number {
  return clampZoom((Number(zoom) || DEFAULT_ZOOM) - ZOOM_STEP);
}

export function rotateClockwise(degrees: number): number {
  const raw = Number(degrees) || 0;
  return ((raw % 360) + 450) % 360;
}
