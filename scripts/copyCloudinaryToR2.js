#!/usr/bin/env node
/**
 * Copy files from Cloudinary to Cloudflare R2. Cloudinary files are never deleted.
 * Usage:
 *   node scripts/copyCloudinaryToR2.js             list what would be copied
 *   node scripts/copyCloudinaryToR2.js --apply     copy, check, and switch each file (safe to re-run)
 *   node scripts/copyCloudinaryToR2.js --scan      list database records that still point at Cloudinary
 *   node scripts/copyCloudinaryToR2.js --rollback [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { resolveMongoDbName } = require('./resolveMongoDbName');
const {
  copyCloudinaryToR2,
  rollbackToCloudinary,
  findRemainingCloudinaryLinks,
} = require('../services/r2Migration.service');

const args = process.argv.slice(2);
const apply = args.includes('--apply');

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(uri, { dbName: resolveMongoDbName(uri) });

  if (args.includes('--scan')) {
    const remaining = await findRemainingCloudinaryLinks();
    console.log(
      Object.keys(remaining).length ? 'Records that still point at Cloudinary:' : 'Nothing points at Cloudinary any more.'
    );
    console.log(JSON.stringify(remaining, null, 2));
  } else if (args.includes('--rollback')) {
    console.log(JSON.stringify(await rollbackToCloudinary({ apply }), null, 2));
  } else {
    const report = await copyCloudinaryToR2({
      apply,
      onProgress: (r) => {
        if (r.found % 25 === 0) console.log(`${r.found} checked, ${r.copied} copied, ${r.failures.length} failed`);
      },
    });
    console.log(JSON.stringify(report, null, 2));
    if (!apply) console.log('Nothing was changed. Run again with --apply to copy.');
    if (report.failures.length) process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
    process.exit();
  });
