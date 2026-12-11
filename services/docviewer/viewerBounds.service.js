/**
 * Page / zoom helpers for DocViewer navigation (Phase 1 shell).
 * Pure functions — safe to unit test without DOM or PDF.js.
 */

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;
const DEFAULT_ZOOM = 1;

function clampPage(page, pageCount) {
  const count = Math.max(1, Number(pageCount) || 1);
  const raw = Number(page);
  if (!Number.isFinite(raw)) return 1;
  return Math.min(count, Math.max(1, Math.round(raw)));
}

function clampZoom(zoom) {
  const raw = Number(zoom);
  if (!Number.isFinite(raw)) return DEFAULT_ZOOM;
  const stepped = Math.round(raw / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(stepped.toFixed(2))));
}

function zoomIn(zoom) {
  return clampZoom((Number(zoom) || DEFAULT_ZOOM) + ZOOM_STEP);
}

function zoomOut(zoom) {
  return clampZoom((Number(zoom) || DEFAULT_ZOOM) - ZOOM_STEP);
}

function rotateClockwise(degrees) {
  const raw = Number(degrees) || 0;
  return ((raw % 360) + 450) % 360;
}

module.exports = {
  MIN_ZOOM,
  MAX_ZOOM,
  ZOOM_STEP,
  DEFAULT_ZOOM,
  clampPage,
  clampZoom,
  zoomIn,
  zoomOut,
  rotateClockwise,
};
