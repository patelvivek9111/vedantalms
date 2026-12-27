/**
 * Cloudflare R2 object storage (S3-compatible API).
 *
 * The bucket stays private: every read goes through the API, which checks access first.
 */
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');

let client = null;

function r2Endpoint() {
  if (process.env.R2_ENDPOINT) return process.env.R2_ENDPOINT;
  return process.env.R2_ACCOUNT_ID
    ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : '';
}

function r2Bucket() {
  return process.env.R2_BUCKET || '';
}

function isR2Configured() {
  return Boolean(
    r2Endpoint() &&
      r2Bucket() &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY
  );
}

function getClient() {
  if (!isR2Configured()) {
    throw new Error('R2 storage is not configured (R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)');
  }
  if (!client) {
    client = new S3Client({
      region: 'auto',
      endpoint: r2Endpoint(),
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
      // The SDK's default extra checksums are not supported by every S3-compatible service.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return client;
}

function isNotFound(err) {
  return err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey' || err?.name === 'NotFound';
}

async function putObject(key, body, { contentType } = {}) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: r2Bucket(),
      Key: key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
    })
  );
}

/** @returns {Promise<{ stream: import('stream').Readable, contentType?: string, size?: number }>} */
async function getObjectStream(key) {
  try {
    const res = await getClient().send(new GetObjectCommand({ Bucket: r2Bucket(), Key: key }));
    return { stream: res.Body, contentType: res.ContentType, size: res.ContentLength };
  } catch (err) {
    if (!isNotFound(err)) throw err;
    const missing = new Error('File not found in storage');
    missing.statusCode = 404;
    throw missing;
  }
}

async function getObjectBuffer(key) {
  const { stream } = await getObjectStream(key);
  return Buffer.from(await stream.transformToByteArray());
}

async function objectExists(key) {
  try {
    await getClient().send(new HeadObjectCommand({ Bucket: r2Bucket(), Key: key }));
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

async function deleteObject(key) {
  await getClient().send(new DeleteObjectCommand({ Bucket: r2Bucket(), Key: key }));
}

async function deletePrefix(prefix) {
  let token;
  do {
    const page = await getClient().send(
      new ListObjectsV2Command({ Bucket: r2Bucket(), Prefix: prefix, ContinuationToken: token })
    );
    for (const item of page.Contents || []) await deleteObject(item.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

/** Writes, reads and deletes one small test file. Throws when any step fails. */
async function verifyAccess() {
  const key = `setup-check/${Date.now()}.txt`;
  const text = 'MySl8te R2 check';
  await putObject(key, Buffer.from(text), { contentType: 'text/plain' });
  const read = (await getObjectBuffer(key)).toString();
  await deleteObject(key);
  if (read !== text) throw new Error('The test file came back different');
  if (await objectExists(key)) throw new Error('The test file could not be deleted');
}

module.exports = {
  verifyAccess,
  isR2Configured,
  r2Bucket,
  putObject,
  getObjectStream,
  getObjectBuffer,
  objectExists,
  deleteObject,
  deletePrefix,
};
