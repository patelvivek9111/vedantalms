import { describe, expect, it, vi, afterEach } from 'vitest';

describe('docviewer FE flags', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is disabled by default', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', '');
    const { isDocViewerAnnotationsEnabled } = await import('../../../src/features/docviewer/flags');
    expect(isDocViewerAnnotationsEnabled()).toBe(false);
  });

  it('enables when VITE_DOCVIEWER_ANNOTATIONS=true', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { isDocViewerAnnotationsEnabled } = await import('../../../src/features/docviewer/flags');
    expect(isDocViewerAnnotationsEnabled()).toBe(true);
  });
});
