// Upload limits are set per school. The cache must not hand one school's limits to another.
jest.mock('../../../models/systemSettings.model', () => ({
  getSettings: jest.fn(async (id) => ({
    general: id === 'school-a' ? { maxFileSize: 1, allowedFileTypes: ['pdf'] } : { maxFileSize: 50, allowedFileTypes: ['pdf', 'png'] },
  })),
}));

const SystemSettings = require('../../../models/systemSettings.model');
const { runWithTenant } = require('../../../utils/tenantContext');
const { loadUploadSettings, clearUploadSettingsCache } = require('../../../utils/fileSettings');

describe('loadUploadSettings per school', () => {
  beforeEach(() => {
    clearUploadSettingsCache();
    SystemSettings.getSettings.mockClear();
  });

  it('keeps a separate cached copy for each school', async () => {
    const a = await runWithTenant({ rootAccountId: 'school-a' }, () => loadUploadSettings());
    const b = await runWithTenant({ rootAccountId: 'school-b' }, () => loadUploadSettings());
    expect(a.maxFileSizeBytes).toBe(1024 * 1024);
    expect(a.allowedMimeTypes).toEqual(['application/pdf']);
    expect(b.maxFileSizeBytes).toBe(50 * 1024 * 1024);
    expect(b.allowedMimeTypes).toEqual(['application/pdf', 'image/png']);

    // Served from the cache, still per school.
    const a2 = await runWithTenant({ rootAccountId: 'school-a' }, () => loadUploadSettings());
    expect(a2).toBe(a);
    expect(SystemSettings.getSettings).toHaveBeenCalledTimes(2);
  });

  it('reloads after the admin saves settings', async () => {
    await runWithTenant({ rootAccountId: 'school-a' }, () => loadUploadSettings());
    clearUploadSettingsCache();
    await runWithTenant({ rootAccountId: 'school-a' }, () => loadUploadSettings());
    expect(SystemSettings.getSettings).toHaveBeenCalledTimes(2);
  });
});
