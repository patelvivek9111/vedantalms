const r2 = require('../utils/r2');
const { r2PreviewPrefix } = require('./previewStorage.service');

/**
 * Profile pictures and school branding shown in plain <img> tags, including on the login page.
 * R2 has no image resizing, so the first request stores a small copy next to the file's previews
 * and later requests reuse it.
 */
const DISPLAY_WIDTHS = { profile: 320, logo: 512, favicon: 128, loginBackground: 1920 };
const MAX_INPUT_PIXELS = 50 * 1000 * 1000;

function imageKind(asset) {
  if (asset?.category === 'profile') return 'profile';
  return asset?.metadata?.brandingKind || null;
}

/** Only images meant for everyone; every other file needs a signed-in request. */
function isPublicImage(asset) {
  return Boolean(
    asset &&
      !asset.isDeleted &&
      asset.provider === 'r2' &&
      asset.visibility === 'public' &&
      asset.scanStatus !== 'unsafe' &&
      DISPLAY_WIDTHS[imageKind(asset)]
  );
}

function publicImageUrl(asset) {
  return `/api/files/${asset._id}/public`;
}

async function resizeForDisplay(buffer, kind) {
  const sharp = require('sharp');
  const image = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: DISPLAY_WIDTHS[kind], withoutEnlargement: true });
  // Some browsers do not accept WebP favicons.
  return kind === 'favicon'
    ? { body: await image.png().toBuffer(), contentType: 'image/png' }
    : { body: await image.webp({ quality: 82 }).toBuffer(), contentType: 'image/webp' };
}

/** @returns {Promise<{ body: Buffer, contentType: string, resized: boolean }>} */
async function loadPublicImage(asset) {
  const key = `${r2PreviewPrefix(asset._id)}display`;
  try {
    const { stream, contentType } = await r2.getObjectStream(key);
    return { body: Buffer.from(await stream.transformToByteArray()), contentType, resized: true };
  } catch (err) {
    if (err.statusCode !== 404) throw err;
  }

  const original = await r2.getObjectBuffer(asset.path);
  let display;
  try {
    display = await resizeForDisplay(original, imageKind(asset));
  } catch {
    // Formats sharp cannot read, such as .ico.
    return { body: original, contentType: asset.mimeType, resized: false };
  }
  await r2.putObject(key, display.body, { contentType: display.contentType });
  return { ...display, resized: true };
}

module.exports = { isPublicImage, publicImageUrl, loadPublicImage };
