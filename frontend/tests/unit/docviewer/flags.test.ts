import { describe, expect, it, vi, afterEach } from 'vitest';

describe('docviewer FE flags', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is on by default, like the API', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', '');
    const { isDocViewerAnnotationsEnabled } = await import('../../../src/features/docviewer/flags');
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
  });

  it('turns off when VITE_DOCVIEWER_ANNOTATIONS=false', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'false');
    const { isDocViewerAnnotationsEnabled } = await import('../../../src/features/docviewer/flags');
    expect(isDocViewerAnnotationsEnabled()).toBe(false);
  });

  it('enables when VITE_DOCVIEWER_ANNOTATIONS=true', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { isDocViewerAnnotationsEnabled } = await import('../../../src/features/docviewer/flags');
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
  });
});
