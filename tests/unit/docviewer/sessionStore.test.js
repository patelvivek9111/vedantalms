const sessionStore = require('../../../services/docviewer/sessionStore');

describe('docviewer sessionStore (scale)', () => {
  beforeEach(() => {
    sessionStore._resetSessionsForTests();
  });

  it('stores and loads sessions via shared store (Map fallback without Redis)', async () => {
    const session = {
      id: 'sess-scale-1',
      userId: 'u1',
      fileAssetId: 'f1',
      expiresAt: Date.now() + 60_000,
    };
    await sessionStore.setSession(session.id, session);
    const loaded = await sessionStore.getSession(session.id);
    expect(loaded).toMatchObject({ id: 'sess-scale-1', userId: 'u1' });
  });

  it('returns null for expired sessions', async () => {
    await sessionStore.setSession('expired', {
      id: 'expired',
      expiresAt: Date.now() - 1000,
    });
    expect(await sessionStore.getSession('expired')).toBeNull();
  });

  it('deletes sessions', async () => {
    await sessionStore.setSession('del-me', {
      id: 'del-me',
      expiresAt: Date.now() + 60_000,
    });
    await sessionStore.deleteSession('del-me');
    expect(await sessionStore.getSession('del-me')).toBeNull();
  });
});
