const {
  normalizePoint,
  normalizeArea,
  normalizeGeometry,
  normalizeQuads,
  normalizeDraw,
  assertSupportedType,
  normalizeColor,
  clamp01,
} = require('../../../services/docviewer/geometry.service');

describe('docviewer geometry (DV-2-01 / DV-4-03)', () => {
  it('clamps point into [0,1]', () => {
    expect(normalizePoint({ x: -1, y: 2 })).toEqual({ x: 0, y: 1 });
    expect(normalizePoint({ x: 0.25, y: 0.75 })).toEqual({ x: 0.25, y: 0.75 });
  });

  it('normalizes area including negative drag', () => {
    expect(normalizeArea({ x: 0.5, y: 0.5, w: -0.2, h: -0.1 })).toEqual({
      x: 0.3,
      y: 0.4,
      w: 0.2,
      h: 0.1,
    });
    expect(normalizeArea({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 })).toEqual({
      x: 0.9,
      y: 0.9,
      w: 0.1,
      h: 0.1,
    });
  });

  it('routes by type and rejects unsupported types', () => {
    expect(normalizeGeometry('point', { x: 0.1, y: 0.2 })).toEqual({ x: 0.1, y: 0.2 });
    expect(() => assertSupportedType('student_annotation')).toThrow(/Unsupported/);
    expect(normalizeColor('red')).toBe('Red');
    expect(clamp01(2)).toBe(1);
  });

  it('DV-4-03 normalizes highlight/strikeout quads and draw points', () => {
    expect(
      normalizeQuads({ quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }] })
    ).toEqual({
      quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }],
    });
    expect(normalizeGeometry('highlight', { x: 0.2, y: 0.3, w: 0.4, h: 0.05 })).toEqual({
      quads: [{ x: 0.2, y: 0.3, w: 0.4, h: 0.05 }],
    });
    expect(
      normalizeGeometry('highlight', {
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.4, y: 0.25 },
        ],
        size: 18,
      })
    ).toEqual({
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.25 },
      ],
      size: 18,
    });
    expect(normalizeGeometry('strikeout', { quads: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }] })).toEqual({
      quads: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
    });
    expect(
      normalizeDraw({
        points: [
          { x: 0.1, y: 0.1 },
          { x: 1.5, y: -0.2 },
        ],
        size: 3,
      })
    ).toEqual({
      points: [
        { x: 0.1, y: 0.1 },
        { x: 1, y: 0 },
      ],
      size: 3,
    });
    expect(() => assertSupportedType('highlight')).not.toThrow();
    expect(() => assertSupportedType('draw')).not.toThrow();
  });
});

