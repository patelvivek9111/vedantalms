const {
  parseBool,
  isDocViewerAnnotationsEnabled,
} = require('../../../services/docviewer/flags.service');

describe('docviewer flags (DV-0-01)', () => {
  const original = process.env.DOCVIEWER_ANNOTATIONS_ENABLED;

  afterEach(() => {
    if (original === undefined) delete process.env.DOCVIEWER_ANNOTATIONS_ENABLED;
    else process.env.DOCVIEWER_ANNOTATIONS_ENABLED = original;
  });

  it('is on when the setting is missing or empty', () => {
    delete process.env.DOCVIEWER_ANNOTATIONS_ENABLED;
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
    process.env.DOCVIEWER_ANNOTATIONS_ENABLED = '';
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
  });

  it('parses true-ish values', () => {
    expect(parseBool('true')).toBe(true);
    expect(parseBool('1')).toBe(true);
    expect(parseBool('YES')).toBe(true);
    process.env.DOCVIEWER_ANNOTATIONS_ENABLED = 'true';
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
  });

  it('parses false-ish values', () => {
    expect(parseBool('false')).toBe(false);
    expect(parseBool('0')).toBe(false);
    process.env.DOCVIEWER_ANNOTATIONS_ENABLED = 'false';
    expect(isDocViewerAnnotationsEnabled()).toBe(false);
  });
});
