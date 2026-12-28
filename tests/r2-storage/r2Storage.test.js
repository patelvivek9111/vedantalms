const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { Readable } = require('stream');

process.env.STORAGE_PROVIDER = 'r2';
// The setup file can load this module first, before the line above takes effect.
require('../../config/providers').PROVIDERS.storage = 'r2';
process.env.PREVIEW_STORAGE = 'r2';

// In-memory stand-in for the bucket. The Jest setup file loads the storage adapters before
// jest.mock() could apply, so the shared module object is patched instead.
const objects = new Map();
let corruptWrites = false;
const r2 = require('../../utils/r2');

function readObject(key) {
  if (!objects.has(key)) throw Object.assign(new Error('File not found in storage'), { statusCode: 404 });
  return objects.get(key);
}

Object.assign(r2, {
  isR2Configured: () => true,
  r2Bucket: () => 'test-bucket',
  putObject: async (key, body, { contentType } = {}) => {
    objects.set(key, { body: corruptWrites ? Buffer.from('damaged') : Buffer.from(body), contentType });
  },
  getObjectBuffer: async (key) => readObject(key).body,
  getObjectStream: async (key) => {
    const { body, contentType } = readObject(key);
    const stream = Readable.from([body]);
    stream.transformToByteArray = async () => body;
    return { stream, contentType, size: body.length };
  },
  objectExists: async (key) => objects.has(key),
  deleteObject: async (key) => objects.delete(key),
  deletePrefix: async (prefix) => {
    for (const key of [...objects.keys()]) if (key.startsWith(prefix)) objects.delete(key);
  },
});

const sharp = require('sharp');
const FileAsset = require('../../models/fileAsset.model');
const PreviewManifest = require('../../models/previewManifest.model');
const User = require('../../models/user.model');
const AccountBrand = require('../../models/accountBrand.model');
const { storeMulterFile, readStoredContent, deleteStoredBlob } = require('../../services/fileStorage.service');
const previewStorage = require('../../services/previewStorage.service');
const { processPreviewJob } = require('../../services/filePreviewJob.service');
const { quarantineBlob } = require('../../services/blobRetention.service');
const { verifyBlobExists } = require('../../services/fileIntegrity.service');
const { resolveProfilePictureUrl } = require('../../utils/profilePictureUrl');
const fileController = require('../../controllers/file.controller');
const {
  copyCloudinaryToR2,
  rollbackToCloudinary,
  findRemainingCloudinaryLinks,
} = require('../../services/r2Migration.service');

const CLOUD = 'https://res.cloudinary.com/demo';
const uploader = new mongoose.Types.ObjectId();
const realFetch = global.fetch;
let photo;

const app = express();
app.get('/api/files/:id/public', fileController.getPublicImage);
app.get('/stream/:id', async (req, res) => {
  const asset = await FileAsset.findById(req.params.id);
  await fileController.streamAssetToResponse(req, res, asset, { download: req.query.download === '1' });
});

function makeAsset(fields = {}) {
  const id = new mongoose.Types.ObjectId();
  return FileAsset.create({
    _id: id,
    storageKey: `key/${id}`,
    provider: 'r2',
    path: `key/${id}`,
    originalName: 'notes.txt',
    mimeType: 'text/plain',
    uploadedBy: uploader,
    category: 'assignment',
    ...fields,
  });
}

function serveFromCloudinary(files) {
  global.fetch = jest.fn(async (url) => {
    const body = files[url];
    return body ? new Response(body) : new Response('missing', { status: 404 });
  });
}

beforeAll(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'r2-storage-test' });
  photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: 'teal' } }).jpeg().toBuffer();
});

beforeEach(async () => {
  objects.clear();
  corruptWrites = false;
  await mongoose.connection.db.dropDatabase();
});

afterEach(() => {
  global.fetch = realFetch;
});

describe('files on R2', () => {
  test('an upload is stored under its tenant key and reads back unchanged', async () => {
    const body = Buffer.from('hello');
    const stored = await storeMulterFile(
      { originalname: 'a.txt', mimetype: 'text/plain', size: 5, buffer: body },
      { category: 'assignment', courseId: 'c1', rootAccountId: 'school1' }
    );
    expect(stored).toMatchObject({ provider: 'r2', bucket: 'test-bucket', providerUrl: null });
    expect(stored.path).toBe(stored.storageKey);
    expect(stored.path).toMatch(/^school1\/academic\/c1\/assignment\//);
    expect(await readStoredContent(stored)).toEqual(body);
  });

  test('streams through the API with the original file name', async () => {
    const asset = await makeAsset();
    objects.set(asset.path, { body: Buffer.from('hello'), contentType: 'text/plain' });
    const res = await request(app).get(`/stream/${asset._id}?download=1`);
    expect(res.status).toBe(200);
    expect(res.text).toBe('hello');
    expect(res.headers['content-disposition']).toContain('attachment; filename="notes.txt"');
    expect(res.headers['content-length']).toBe('5');
  });

  test('a missing object is a clean 404', async () => {
    const asset = await makeAsset();
    const res = await request(app).get(`/stream/${asset._id}?download=1`);
    expect(res.status).toBe(404);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(res.headers['content-type']).toContain('application/json');
    expect(await verifyBlobExists(asset)).toMatchObject({ ok: false });
  });

  test('PDF previews still work now that sharp is installed', async () => {
    const asset = await makeAsset({ originalName: 'a.pdf', mimeType: 'application/pdf' });
    objects.set(asset.path, { body: Buffer.from('%PDF-1.4 not really'), contentType: 'application/pdf' });
    expect((await processPreviewJob(asset._id)).status).toBe('ready');
    const manifest = await PreviewManifest.findOne({ fileAssetId: asset._id }).lean();
    expect(previewStorage.resolveSecurePreviewRef(manifest, 'content')).toEqual({
      type: 'r2',
      key: `previews/${asset._id}/preview`,
    });
  });

  test('deleting a file removes the object and its previews', async () => {
    const asset = await makeAsset();
    const other = await makeAsset();
    for (const key of [asset.path, `previews/${asset._id}/preview`, other.path]) {
      objects.set(key, { body: Buffer.from('x') });
    }
    await quarantineBlob(asset);
    expect([...objects.keys()]).toEqual([other.path]);
  });
});

describe('public images', () => {
  test('a profile picture is served resized without sign-in', async () => {
    const asset = await makeAsset({ category: 'profile', visibility: 'public', mimeType: 'image/jpeg' });
    objects.set(asset.path, { body: photo, contentType: 'image/jpeg' });
    const url = `/api/files/${asset._id}/public`;
    expect(await resolveProfilePictureUrl(url)).toContain(url);

    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect((await sharp(res.body).metadata()).width).toBe(320);
    expect(objects.has(`previews/${asset._id}/display`)).toBe(true);
    expect((await request(app).get(url)).body).toEqual(res.body);
  });

  test('an image that cannot be re-encoded is never opened as a page', async () => {
    const asset = await makeAsset({
      category: 'system',
      visibility: 'public',
      mimeType: 'image/x-icon',
      metadata: { brandingKind: 'favicon' },
    });
    objects.set(asset.path, { body: Buffer.from('<script>1</script>') });
    const res = await request(app).get(`/api/files/${asset._id}/public`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test.each([
    ['school work', { category: 'submission', visibility: 'private' }],
    ['school work marked public', { category: 'submission', visibility: 'public' }],
    ['a private profile upload', { category: 'profile', visibility: 'private' }],
    ['a deleted picture', { category: 'profile', visibility: 'public', isDeleted: true }],
  ])('refuses %s', async (_label, fields) => {
    const asset = await makeAsset(fields);
    objects.set(asset.path, { body: photo });
    expect((await request(app).get(`/api/files/${asset._id}/public`)).status).toBe(404);
  });
});

describe('copying from Cloudinary', () => {
  const docUrl = `${CLOUD}/raw/upload/v1/lms/notes.txt`;
  const picUrl = `${CLOUD}/image/upload/v1/lms/me.jpg`;

  async function seed() {
    const doc = await makeAsset({ provider: 'cloudinary', path: 'lms/notes', size: 5, metadata: { providerUrl: docUrl } });
    const pic = await makeAsset({
      provider: 'cloudinary',
      path: 'lms/me',
      category: 'profile',
      visibility: 'public',
      originalName: 'me.jpg',
      mimeType: 'image/jpeg',
      metadata: { providerUrl: picUrl },
    });
    await PreviewManifest.create({ fileAssetId: doc._id, status: 'ready', previewPath: `${CLOUD}/raw/upload/v1/p` });
    const { insertedId: userId } = await User.collection.insertOne({ email: 'a@b.c', profilePicture: picUrl });
    const { insertedId: brandId } = await AccountBrand.collection.insertOne({ logoUrl: picUrl });
    serveFromCloudinary({ [docUrl]: Buffer.from('hello'), [picUrl]: photo });
    return { doc, pic, userId, brandId };
  }

  test('a dry run changes nothing', async () => {
    const { doc } = await seed();
    expect(await copyCloudinaryToR2()).toMatchObject({ found: 2, copied: 0 });
    expect(objects.size).toBe(0);
    expect((await FileAsset.findById(doc._id)).provider).toBe('cloudinary');
  });

  test('copies files, repoints pictures and previews, and leaves no link behind', async () => {
    const { doc, pic, userId, brandId } = await seed();
    const report = await copyCloudinaryToR2({ apply: true });
    expect(report).toMatchObject({ found: 2, copied: 2, failures: [], previewFailures: [], referencesUpdated: 2 });

    const moved = await FileAsset.findById(doc._id).lean();
    expect(moved).toMatchObject({ provider: 'r2', path: `migrated/${doc._id}.txt`, bucket: 'test-bucket' });
    expect((await readStoredContent(moved)).toString()).toBe('hello');
    const publicUrl = `/api/files/${pic._id}/public`;
    expect((await User.collection.findOne({ _id: userId })).profilePicture).toBe(publicUrl);
    expect((await AccountBrand.collection.findOne({ _id: brandId })).logoUrl).toBe(publicUrl);
    expect(await findRemainingCloudinaryLinks()).toEqual({});
    expect(await copyCloudinaryToR2({ apply: true })).toMatchObject({ found: 0 });
  });

  test('rollback points everything at Cloudinary again', async () => {
    const { doc, userId } = await seed();
    await copyCloudinaryToR2({ apply: true });
    expect(await rollbackToCloudinary({ apply: true })).toMatchObject({ found: 2, restored: 2 });
    expect(await FileAsset.findById(doc._id).lean()).toMatchObject({
      provider: 'cloudinary',
      path: 'lms/notes',
      metadata: { providerUrl: docUrl },
    });
    expect((await User.collection.findOne({ _id: userId })).profilePicture).toBe(picUrl);
  });

  test.each([
    ['the Cloudinary file is gone', () => serveFromCloudinary({})],
    ['the Cloudinary file is the wrong size', () => serveFromCloudinary({ [docUrl]: Buffer.from('hell') })],
    ['the R2 copy is damaged', () => { corruptWrites = true; }],
  ])('a file stays on Cloudinary when %s', async (_label, breakIt) => {
    const { doc } = await seed();
    breakIt();
    const report = await copyCloudinaryToR2({ apply: true });
    expect(report.failures.map((f) => f.fileAssetId)).toContain(String(doc._id));
    expect((await FileAsset.findById(doc._id)).provider).toBe('cloudinary');
  });

  test('a second server copying the same file does not delete the finished copy', async () => {
    const { doc } = await seed();
    const put = r2.putObject;
    // The other server switches the file while this one is still uploading.
    r2.putObject = async (key, ...rest) => {
      await put(key, ...rest);
      if (key === `migrated/${doc._id}.txt`) {
        await FileAsset.updateOne({ _id: doc._id }, { $set: { provider: 'r2', path: key } });
      }
    };
    try {
      expect(await copyCloudinaryToR2({ apply: true })).toMatchObject({ changedDuringCopy: 1, failures: [] });
    } finally {
      r2.putObject = put;
    }
    expect((await readStoredContent(await FileAsset.findById(doc._id))).toString()).toBe('hello');
  });

  test('the server checks R2 on start and copies only when asked', async () => {
    const { runR2StartupTasks, getR2Status } = require('../../services/r2Startup.service');
    await seed();
    expect(getR2Status()).toBeNull();
    r2.verifyAccess = async () => {};
    await runR2StartupTasks();
    expect(getR2Status()).toEqual({ check: 'ok', copy: null });

    process.env.R2_COPY_ON_START = 'true';
    try {
      await runR2StartupTasks();
      expect(getR2Status().copy).toEqual({
        state: 'finished', found: 2, copied: 2, failed: 0, previewsFailed: 0, cloudinaryLinksLeft: 0,
        failureReasons: {}, linksLeftIn: {},
      });
      r2.verifyAccess = async () => {
        throw Object.assign(new Error('secret detail'), { name: 'NoSuchBucket' });
      };
      await runR2StartupTasks();
      expect(getR2Status().check).toBe('failed: NoSuchBucket');
    } finally {
      delete process.env.R2_COPY_ON_START;
    }
  });

  test('the public status explains leftovers without names, ids or addresses', async () => {
    const { runR2StartupTasks, getR2Status } = require('../../services/r2Startup.service');
    const { doc } = await seed();
    serveFromCloudinary({ [picUrl]: photo });
    await mongoose.connection.db
      .collection('pages')
      .insertOne({ content: `<img src="${docUrl}">`, answers: { 'Asha Patel 9': docUrl } });
    r2.verifyAccess = async () => {};
    process.env.R2_COPY_ON_START = 'true';
    try {
      await runR2StartupTasks();
    } finally {
      delete process.env.R2_COPY_ON_START;
    }
    const { copy } = getR2Status();
    expect(copy.failureReasons).toEqual({ 'assignment: Cloudinary returned HTTP 404': 1 });
    expect(copy.linksLeftIn).toMatchObject({ 'pages.content': 1, 'pages.answers.*': 1 });
    const shown = JSON.stringify(copy);
    for (const secret of ['notes', 'Asha', String(doc._id), 'cloudinary.com']) expect(shown).not.toContain(secret);
  });

  test('older links without a file record are copied and repointed', async () => {
    const url = (name) => `${CLOUD}/image/upload/v1/lms/${name}`;
    const db = mongoose.connection.db;
    const ids = Object.fromEntries(
      ['student', 'teacher', 'assignment', 'submission'].map((k) => [k, new mongoose.Types.ObjectId()])
    );
    await User.collection.insertMany([
      { _id: ids.student, email: 's@b.c', profilePicture: url('face.jpg') },
      { _id: ids.teacher, email: 't@b.c', profilePicture: 'https://evil.example/cloudinary.com/x.jpg' },
    ]);
    await db.collection('submissions').insertOne({
      _id: ids.submission,
      student: ids.student,
      assignment: ids.assignment,
      gradedBy: ids.teacher,
      files: ['/api/files/other/download', url('essay.pdf')],
      teacherFeedbackFiles: [{ url: url('marks_x1.pdf'), name: 'marks.pdf' }],
    });
    serveFromCloudinary({
      [url('face.jpg')]: photo,
      [url('essay.pdf')]: Buffer.from('essay'),
      [url('marks_x1.pdf')]: Buffer.from('marks'),
    });

    const report = await copyCloudinaryToR2({ apply: true });
    expect(report).toMatchObject({ found: 4, copied: 3, referencesUpdated: 3 });
    expect(report.failures.map((f) => f.publicReason)).toEqual(['Not a Cloudinary file address']);
    expect(global.fetch.mock.calls.flat().join()).not.toContain('evil.example');

    const face = await FileAsset.findOne({ category: 'profile' }).lean();
    expect((await User.collection.findOne({ _id: ids.student })).profilePicture).toBe(`/api/files/${face._id}/public`);
    expect((await request(app).get(`/api/files/${face._id}/public`)).status).toBe(200);

    const essay = await FileAsset.findOne({ category: 'submission' }).lean();
    const marks = await FileAsset.findOne({ category: 'feedback' }).lean();
    expect(essay).toMatchObject({ uploadedBy: ids.student, submissionId: ids.submission, mimeType: 'application/pdf', visibility: 'course' });
    expect(marks).toMatchObject({ uploadedBy: ids.teacher, submissionId: ids.submission, originalName: 'marks.pdf' });
    expect((await readStoredContent(marks)).toString()).toBe('marks');
    expect(await db.collection('submissions').findOne({ _id: ids.submission })).toMatchObject({
      files: ['/api/files/other/download', `/api/files/${essay._id}/download`],
      fileAssets: [essay._id],
      teacherFeedbackFiles: [`/api/files/${marks._id}/download`],
      teacherFeedbackFileAssets: [marks._id],
    });
    expect(await findRemainingCloudinaryLinks()).toEqual({ 'users.profilePicture': 1 });
  });

  test('a blocked document is fetched through the account download address', async () => {
    const { doc } = await seed();
    global.fetch = jest.fn(async (url) =>
      new URL(url).hostname === 'api.cloudinary.com' || url === picUrl
        ? new Response(url === picUrl ? photo : 'hello')
        : new Response('blocked', { status: 401 })
    );
    const { cloudinary } = require('../../utils/cloudinary');
    const keys = { CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' };
    Object.assign(process.env, keys);
    cloudinary.config({ cloud_name: 'demo', api_key: 'k', api_secret: 's' });
    try {
      expect(await copyCloudinaryToR2({ apply: true })).toMatchObject({ copied: 2, failures: [] });
    } finally {
      Object.keys(keys).forEach((key) => delete process.env[key]);
    }
    const used = new URL(global.fetch.mock.calls.flat().find((u) => u.includes('api.cloudinary.com')));
    expect(used.searchParams.get('public_id')).toBe('lms/notes.txt');
    expect((await FileAsset.findById(doc._id)).provider).toBe('r2');
  });

  test('previews of deleted files are labelled as needing no action', async () => {
    const gone = await makeAsset({ isDeleted: true, metadata: { providerUrl: docUrl } });
    await PreviewManifest.create({ fileAssetId: gone._id, status: 'ready', thumbnailPath: docUrl });
    expect(await findRemainingCloudinaryLinks()).toEqual({
      'fileassets.metadata.providerUrl (deleted file)': 1,
      'previewmanifests.thumbnailPath (deleted file)': 1,
    });
  });

  test('deleting a copied file also deletes the Cloudinary original', async () => {
    const { doc } = await seed();
    await copyCloudinaryToR2({ apply: true });
    const { CloudStorageAdapter } = require('../../adapters/storage/cloudStorageAdapter');
    const remove = jest.spyOn(CloudStorageAdapter.prototype, 'deleteByUrl').mockResolvedValue();
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'x', CLOUDINARY_API_KEY: 'x', CLOUDINARY_API_SECRET: 'x' });
    try {
      await deleteStoredBlob(await FileAsset.findById(doc._id));
    } finally {
      for (const key of ['CLOUD_NAME', 'API_KEY', 'API_SECRET']) delete process.env[`CLOUDINARY_${key}`];
    }
    expect(remove).toHaveBeenCalledWith(docUrl);
    expect(objects.has(`migrated/${doc._id}.txt`)).toBe(false);
  });
});
