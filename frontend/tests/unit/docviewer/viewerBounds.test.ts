import { describe, expect, it } from 'vitest';
import {
  clampPage,
  clampZoom,
  zoomIn,
  zoomOut,
  rotateClockwise,
  MIN_ZOOM,
  MAX_ZOOM,
} from '../../../src/features/docviewer/viewerBounds';

describe('docviewer viewerBounds FE (DV-1-01)', () => {
  it('clamps page and zoom', () => {
    expect(clampPage(-1, 10)).toBe(1);
    expect(clampPage(12, 10)).toBe(10);
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(zoomIn(1)).toBe(1.25);
    expect(zoomOut(1)).toBe(0.75);
    expect(rotateClockwise(90)).toBe(180);
  });
});
