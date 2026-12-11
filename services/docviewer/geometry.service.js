/**
 * Page-relative geometry for DocViewer annotations.
 * Coordinates are normalized to [0,1] in page width/height space.
 */

const SUPPORTED_TYPES = new Set([
  'point',
  'area',
  'highlight',
  'strikeout',
  'freetext',
  'draw',
]);

/** @deprecated use SUPPORTED_TYPES — kept for older tests importing PHASE2_TYPES */
const PHASE2_TYPES = new Set(['point', 'area']);

const NAMED_COLORS = [
  'Red',
  'Orange',
  'Yellow',
  'Brown',
  'Green',
  'Dark Blue',
  'Blue',
  'Pink',
  'Purple',
  'Dark Gray',
];

function clamp01(n) {
  const raw = Number(n);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(1, Math.max(0, raw));
}

function round4(n) {
  return Math.round(n * 1e4) / 1e4;
}

function normalizePoint(geometry = {}) {
  return {
    x: clamp01(geometry.x),
    y: clamp01(geometry.y),
  };
}

function normalizeArea(geometry = {}) {
  let x = Number(geometry.x);
  let y = Number(geometry.y);
  let w = Number(geometry.w);
  let h = Number(geometry.h);
  if (!Number.isFinite(x)) x = 0;
  if (!Number.isFinite(y)) y = 0;
  if (!Number.isFinite(w)) w = 0;
  if (!Number.isFinite(h)) h = 0;

  if (w < 0) {
    x += w;
    w = Math.abs(w);
  }
  if (h < 0) {
    y += h;
    h = Math.abs(h);
  }
  x = clamp01(x);
  y = clamp01(y);
  w = Math.min(clamp01(w), 1 - x);
  h = Math.min(clamp01(h), 1 - y);
  return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) };
}

function normalizeQuad(q = {}) {
  return normalizeArea(q);
}

function normalizeQuads(geometry = {}) {
  let quads = Array.isArray(geometry.quads) ? geometry.quads : [];
  if (!quads.length && (geometry.x != null || geometry.w != null)) {
    quads = [geometry];
  }
  if (!quads.length) {
    const err = new Error('highlight/strikeout require at least one quad');
    err.statusCode = 400;
    throw err;
  }
  return { quads: quads.map(normalizeQuad).slice(0, 50) };
}

function normalizeFreetext(geometry = {}) {
  const base = normalizePoint(geometry);
  const out = { ...base };
  if (geometry.w != null || geometry.h != null) {
    const box = normalizeArea({
      x: base.x,
      y: base.y,
      w: geometry.w ?? 0.25,
      h: geometry.h ?? 0.05,
    });
    out.w = box.w;
    out.h = box.h;
  }
  if (geometry.size != null) {
    const size = Number(geometry.size);
    if (Number.isFinite(size)) out.size = Math.min(48, Math.max(8, size));
  }
  return out;
}

function clampStrokeSize(size, fallback = 2) {
  const n = Number(size);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(40, Math.max(1, Math.round(n)));
}

function normalizeDraw(geometry = {}) {
  const raw = Array.isArray(geometry.points) ? geometry.points : [];
  if (raw.length < 2) {
    const err = new Error('draw requires at least 2 points');
    err.statusCode = 400;
    throw err;
  }
  const out = { points: raw.slice(0, 2000).map((p) => normalizePoint(p)) };
  if (geometry.size != null) out.size = clampStrokeSize(geometry.size, 2);
  if (geometry.straight === true) out.straight = true;
  return out;
}

/**
 * Highlight: prefer freehand stroke points (marker ink).
 * Legacy quad-band highlights remain supported for older marks.
 */
function normalizeHighlight(geometry = {}) {
  const raw = Array.isArray(geometry.points) ? geometry.points : [];
  if (raw.length >= 2) {
    const out = { points: raw.slice(0, 2000).map((p) => normalizePoint(p)) };
    if (geometry.size != null) out.size = clampStrokeSize(geometry.size, 18);
    else out.size = 18;
    if (geometry.straight === true) out.straight = true;
    return out;
  }
  return normalizeQuads(geometry);
}

function normalizeGeometry(type, geometry) {
  switch (type) {
    case 'point':
      return normalizePoint(geometry);
    case 'area':
      return normalizeArea(geometry);
    case 'highlight':
      return normalizeHighlight(geometry);
    case 'strikeout':
      return normalizeQuads(geometry);
    case 'freetext':
      return normalizeFreetext(geometry);
    case 'draw':
      return normalizeDraw(geometry);
    default: {
      const err = new Error(`Unsupported annotation type: ${type}`);
      err.statusCode = 400;
      throw err;
    }
  }
}

function assertSupportedType(type) {
  if (!SUPPORTED_TYPES.has(type)) {
    const err = new Error(`Unsupported annotation type: ${type}`);
    err.statusCode = 400;
    throw err;
  }
}

/** @deprecated use assertSupportedType */
function assertPhase2Type(type) {
  assertSupportedType(type);
}

function normalizeColor(color) {
  const raw = String(color || 'Red').trim();
  const match = NAMED_COLORS.find((c) => c.toLowerCase() === raw.toLowerCase());
  return match || 'Red';
}

module.exports = {
  SUPPORTED_TYPES,
  PHASE2_TYPES,
  NAMED_COLORS,
  clamp01,
  normalizePoint,
  normalizeArea,
  normalizeQuads,
  normalizeFreetext,
  normalizeDraw,
  normalizeHighlight,
  normalizeGeometry,
  assertSupportedType,
  assertPhase2Type,
  normalizeColor,
};
