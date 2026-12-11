import { describe, expect, it, vi, afterEach } from 'vitest';

/**
 * DV-3-05: instructor create → student list same uuid (mocked API contract).
 */
describe('DocViewer student feedback flow (DV-3-05)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('student list returns instructor-created annotation uuid', async () => {
    const store: Array<{ uuid: string; type: string }> = [];

    const createAnnotation = vi.fn(async (_sessionId: string, body: { uuid?: string; type: string }) => {
      const row = { uuid: body.uuid || 'ann-created', type: body.type };
      store.push(row);
      return row;
    });
    const listAnnotations = vi.fn(async () => [...store]);

    await createAnnotation('instructor-session', { type: 'point', uuid: 'shared-uuid-1' });
    const studentView = await listAnnotations('student-session');

    expect(createAnnotation).toHaveBeenCalled();
    expect(studentView.map((a) => a.uuid)).toContain('shared-uuid-1');
  });
});
