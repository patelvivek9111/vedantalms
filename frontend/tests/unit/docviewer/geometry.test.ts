import { describe, expect, it } from 'vitest';
import {
  normalizeArea,
  normalizePoint,
  clientToArea,
  normalizeQuads,
  normalizeDraw,
  areaToQuads,
  selectionToHighlightQuads,
  straightenStroke,
  DEFAULT_HIGHLIGHT_LINE_HEIGHT,
} from '../../../src/features/docviewer/geometry';

describe('docviewer FE geometry (DV-2-01 / DV-4-03)', () => {
  it('normalizes point and area', () => {
    expect(normalizePoint({ x: 2, y: -1 })).toEqual({ x: 1, y: 0 });
    expect(normalizeArea({ x: 0.4, y: 0.4, w: -0.1, h: 0.2 })).toEqual({
      x: 0.3,
      y: 0.4,
      w: 0.1,
      h: 0.2,
    });
    expect(clientToArea({ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.6 })).toEqual({
      x: 0.2,
      y: 0.2,
      w: 0.3,
      h: 0.4,
    });
  });

  it('DV-4-03 normalizes highlight/strikeout quads and draw points', () => {
    expect(normalizeQuads({ quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }] })).toEqual({
      quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }],
    });
    expect(areaToQuads({ x: 0.2, y: 0.3, w: 0.4, h: 0.05 })).toEqual({
      quads: [{ x: 0.2, y: 0.3, w: 0.4, h: 0.05 }],
    });
    expect(
      normalizeDraw({
        points: [
          { x: 0.1, y: 0.1 },
          { x: 2, y: -1 },
        ],
      })
    ).toEqual({
      points: [
        { x: 0.1, y: 0.1 },
        { x: 1, y: 0 },
      ],
    });
  });

  it('builds a single thin highlighter strip for same-line drags', () => {
    const { quads } = selectionToHighlightQuads({ x: 0.2, y: 0.4 }, { x: 0.55, y: 0.41 });
    expect(quads).toHaveLength(1);
    expect(quads[0].w).toBeCloseTo(0.35, 3);
    expect(quads[0].h).toBeCloseTo(DEFAULT_HIGHLIGHT_LINE_HEIGHT, 3);
    expect(quads[0].h).toBeLessThan(0.04);
  });

  it('splits tall highlight drags into multiple line bands', () => {
    const { quads } = selectionToHighlightQuads({ x: 0.15, y: 0.2 }, { x: 0.7, y: 0.32 });
    expect(quads.length).toBeGreaterThan(1);
    for (const q of quads) {
      expect(q.h).toBeLessThanOrEqual(DEFAULT_HIGHLIGHT_LINE_HEIGHT + 0.001);
      expect(q.w).toBeGreaterThan(0);
    }
  });

  it('straightens freehand strokes to first→last and keeps stroke size', () => {
    expect(
      straightenStroke([
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.25 },
        { x: 0.4, y: 0.12 },
      ])
    ).toEqual([
      { x: 0.1, y: 0.1 },
      { x: 0.4, y: 0.12 },
    ]);
    expect(
      normalizeDraw({
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
        ],
        size: 18,
        straight: true,
      })
    ).toEqual({
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      size: 18,
      straight: true,
    });
  });
});

