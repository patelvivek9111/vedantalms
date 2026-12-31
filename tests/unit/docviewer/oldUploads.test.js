jest.mock('../../../utils/cloudinary', () => ({
  isCloudinaryConfigured: jest.fn(() => true),
  getSignedCloudinaryUrl: jest.fn(() => 'https://signed.example/file'),
  getPrivateDownloadUrl: jest.fn(() => 'https://private.example/file'),
}));
const cloud = require('../../../utils/cloudinary');
const { readStoredContent } = require('../../../services/fileStorage.service');

const url = 'https://res.cloudinary.com/demo/image/upload/v1763689234/lms/files-1763689234116-123547927_pwuq3f.pdf';
const asset = { provider: 'cloudinary', originalName: 'homework.pdf', metadata: { providerUrl: url } };
const answer = (ok) => ({ ok, arrayBuffer: async () => Buffer.from('%PDF-1.4') });

describe('PDFs uploaded before the move to R2', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; cloud.isCloudinaryConfigured.mockReturnValue(true); });

  it('opens at its plain address when the account allows it', async () => {
    global.fetch = jest.fn(async () => answer(true));
    expect(String(await readStoredContent(asset))).toBe('%PDF-1.4');
    expect(global.fetch.mock.calls).toEqual([[url]]);
  });

  it('falls back to signed addresses when the plain one is refused', async () => {
    global.fetch = jest.fn(async (u) => answer(u.includes('private')));
    expect(String(await readStoredContent(asset))).toBe('%PDF-1.4');
    expect(global.fetch.mock.calls.map(([u]) => new URL(u).host)).toEqual(['res.cloudinary.com', 'signed.example', 'private.example']);
  });

  it('says so plainly when no address works', async () => {
    cloud.isCloudinaryConfigured.mockReturnValue(false);
    global.fetch = jest.fn(async () => { throw new Error('offline'); });
    await expect(readStoredContent(asset)).rejects.toThrow('could not be fetched');
  });

  it('asks for the original file by its real id', () => {
    const { getPrivateDownloadUrl, cloudinary } = jest.requireActual('../../../utils/cloudinary');
    cloudinary.config({ cloud_name: 'demo', api_key: 'k', api_secret: 's' });
    const image = new URL(getPrivateDownloadUrl(url)).searchParams;
    expect([image.get('public_id'), image.get('format')]).toEqual(['lms/files-1763689234116-123547927_pwuq3f', 'pdf']);
    const raw = getPrivateDownloadUrl(url.replace('/image/', '/raw/'));
    expect(raw).toContain('/raw/download');
    expect(new URL(raw).searchParams.get('public_id')).toBe('lms/files-1763689234116-123547927_pwuq3f.pdf');
  });
});
