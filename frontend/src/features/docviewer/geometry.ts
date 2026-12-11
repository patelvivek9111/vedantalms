export const NAMED_COLORS = [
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
] as const;

export type NamedColor = (typeof NAMED_COLORS)[number];

export const COLOR_HEX: Record<NamedColor, string> = {
  Red: '#EE0612',
  Orange: '#F97316',
  Yellow: '#EAB308',
  Brown: '#92400E',
  Green: '#16A34A',
  'Dark Blue': '#1E3A8A',
  Blue: '#2563EB',
  Pink: '#EC4899',
  Purple: '#7C3AED',
  'Dark Gray': '#374151',
};

export type PointGeometry = { x: number; y: number };
export type AreaGeometry = { x: number; y: number; w: number; h: number };
export type QuadsGeometry = { quads: AreaGeometry[] };
/** Freehand stroke used by Draw and Highlight (Highlight may also be legacy quads). */
export type DrawGeometry = { points: PointGeometry[]; size?: number; straight?: boolean };
export type FreetextGeometry = PointGeometry & { w?: number; h?: number; size?: number };

/** Stroke width UI defaults (CSS px at a ~800px-tall page render). */
export const DEFAULT_DRAW_SIZE = 2;
export const DEFAULT_HIGHLIGHT_SIZE = 18;
export const MIN_STROKE_SIZE = 1;
export const MAX_STROKE_SIZE = 40;

/** Pause while holding to snap the stroke to a straight line (Apple Notes-style). */
export const STRAIGHTEN_HOLD_MS = 480;

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

export function normalizePoint(geometry: Partial<PointGeometry>): PointGeometry {
  return { x: clamp01(Number(geometry.x)), y: clamp01(Number(geometry.y)) };
}

export function normalizeArea(geometry: Partial<AreaGeometry>): AreaGeometry {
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

export function normalizeQuads(geometry: { quads?: AreaGeometry[] } & Partial<AreaGeometry>): QuadsGeometry {
  let quads = Array.isArray(geometry.quads) ? geometry.quads : [];
  if (!quads.length && (geometry.x != null || geometry.w != null)) {
    quads = [geometry as AreaGeometry];
  }
  return { quads: quads.map((q) => normalizeArea(q)).slice(0, 50) };
}

export function clampStrokeSize(size: number, fallback: number = DEFAULT_DRAW_SIZE): number {
  const n = Number(size);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_STROKE_SIZE, Math.max(MIN_STROKE_SIZE, Math.round(n)));
}

export function normalizeDraw(
  geometry: { points?: PointGeometry[]; size?: number; straight?: boolean }
): DrawGeometry {
  const raw = Array.isArray(geometry.points) ? geometry.points : [];
  const out: DrawGeometry = { points: raw.slice(0, 2000).map((p) => normalizePoint(p)) };
  if (geometry.size != null) out.size = clampStrokeSize(geometry.size);
  if (geometry.straight === true) out.straight = true;
  return out;
}

/** Snap a freehand path to a straight segment from first → last point. */
export function straightenStroke(points: PointGeometry[]): PointGeometry[] {
  if (!Array.isArray(points) || points.length < 2) return points || [];
  return [normalizePoint(points[0]), normalizePoint(points[points.length - 1])];
}

/** Convert stored stroke size (px @ ~800px page) into rendered CSS pixels. */
export function strokeWidthPx(size: number | undefined, pageHeight: number, fallback: number): number {
  const base = clampStrokeSize(size ?? fallback, fallback);
  const scale = Math.max(1, pageHeight) / 800;
  return Math.max(1, base * scale);
}

export function normalizeFreetext(
  geometry: Partial<FreetextGeometry>
): FreetextGeometry {
  const base = normalizePoint(geometry);
  const out: FreetextGeometry = { ...base };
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
  if (geometry.size != null && Number.isFinite(Number(geometry.size))) {
    out.size = Math.min(48, Math.max(8, Number(geometry.size)));
  }
  return out;
}

/** Convert client offset inside page box → page-relative [0,1]. */
export function clientToPagePoint(
  clientX: number,
  clientY: number,
  pageRect: DOMRect
): PointGeometry {
  const x = (clientX - pageRect.left) / Math.max(1, pageRect.width);
  const y = (clientY - pageRect.top) / Math.max(1, pageRect.height);
  return normalizePoint({ x, y });
}

export function clientToArea(start: PointGeometry, end: PointGeometry): AreaGeometry {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const w = Math.abs(end.x - start.x);
  const h = Math.abs(end.y - start.y);
  return normalizeArea({ x, y, w, h });
}

export function areaToQuads(area: AreaGeometry): QuadsGeometry {
  return { quads: [area] };
}

/** Default highlight stroke height as a fraction of page height (~16pt on US Letter). */
export const DEFAULT_HIGHLIGHT_LINE_HEIGHT = 0.02;

/**
 * Build iOS/Preview-style highlighter bands from a drag.
 * Single-line drags become one rounded strip; multi-line drags become
 * first/middle/last line quads (not one tall box).
 */
export function selectionToHighlightQuads(
  start: PointGeometry,
  end: PointGeometry,
  lineHeight: number = DEFAULT_HIGHLIGHT_LINE_HEIGHT
): QuadsGeometry {
  const lh = Math.min(0.08, Math.max(0.012, Number(lineHeight) || DEFAULT_HIGHLIGHT_LINE_HEIGHT));
  const x1 = clamp01(Number(start.x));
  const y1 = clamp01(Number(start.y));
  const x2 = clamp01(Number(end.x));
  const y2 = clamp01(Number(end.y));

  const topY = Math.min(y1, y2);
  const bottomY = Math.max(y1, y2);
  const leftX = Math.min(x1, x2);
  const rightX = Math.max(x1, x2);
  const spanW = rightX - leftX;

  // Click / tiny drag — ignore
  if (spanW < 0.004 && bottomY - topY < lh * 0.35) {
    return { quads: [] };
  }

  // Same line: thin highlighter stroke centered on the drag midline
  if (bottomY - topY < lh * 0.85) {
    const midY = (y1 + y2) / 2;
    const y = clamp01(midY - lh / 2);
    const h = Math.min(lh, 1 - y);
    const x = leftX;
    const w = Math.max(spanW, 0.004);
    return { quads: [normalizeArea({ x, y, w, h })] };
  }

  // Multi-line: classic text-selection shape inside the drag bounds
  const startIsTop = y1 <= y2;
  const firstLineLeft = startIsTop ? x1 : x2;
  const lastLineRight = startIsTop ? x2 : x1;

  const quads: AreaGeometry[] = [];
  let lineTop = topY;
  let remaining = bottomY - topY;
  let lineIndex = 0;
  const maxLines = 50;

  while (remaining > lh * 0.25 && quads.length < maxLines) {
    const h = Math.min(lh, remaining);
    const isFirst = lineIndex === 0;
    const isLast = remaining <= lh * 1.15;
    let x: number;
    let w: number;

    if (isFirst && isLast) {
      x = leftX;
      w = spanW;
    } else if (isFirst) {
      x = clamp01(firstLineLeft);
      w = Math.max(0.004, rightX - x);
    } else if (isLast) {
      x = leftX;
      w = Math.max(0.004, lastLineRight - leftX);
    } else {
      x = leftX;
      w = spanW;
    }

    if (w >= 0.004 && h >= lh * 0.25) {
      quads.push(normalizeArea({ x, y: lineTop, w, h }));
    }

    lineTop += h;
    remaining -= h;
    lineIndex += 1;
    if (isLast) break;
  }

  return { quads: quads.slice(0, 50) };
}
