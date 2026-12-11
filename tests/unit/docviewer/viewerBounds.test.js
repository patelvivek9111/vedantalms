const {
  clampPage,
  clampZoom,
  zoomIn,
  zoomOut,
  rotateClockwise,
  MIN_ZOOM,
  MAX_ZOOM,
} = require('../../../services/docviewer/viewerBounds.service');

describe('docviewer viewerBounds (DV-1-01)', () => {
  it('clamps page within 1..pageCount', () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(99, 5)).toBe(5);
    expect(clampPage(3, 5)).toBe(3);
    expect(clampPage(NaN, 5)).toBe(1);
  });

  it('clamps zoom within bounds', () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(zoomIn(1)).toBe(1.25);
    expect(zoomOut(1)).toBe(0.75);
  });

  it('rotates clockwise by 90 degrees', () => {
    expect(rotateClockwise(0)).toBe(90);
    expect(rotateClockwise(270)).toBe(0);
    expect(rotateClockwise(360)).toBe(90);
  });
});
