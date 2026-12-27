#!/usr/bin/env node
/** Checks the R2_* settings by writing, reading and deleting one small test file. */
require('dotenv').config();
const r2 = require('../utils/r2');

async function main() {
  const key = `setup-check/${Date.now()}.txt`;
  const text = 'MySl8te R2 check';
  await r2.putObject(key, Buffer.from(text), { contentType: 'text/plain' });
  const read = (await r2.getObjectBuffer(key)).toString();
  await r2.deleteObject(key);
  if (read !== text) throw new Error('The test file came back different');
  if (await r2.objectExists(key)) throw new Error('The test file could not be deleted');
  console.log(`R2 works: wrote, read and deleted a test file in "${r2.r2Bucket()}".`);
}

main().catch((err) => {
  console.error('R2 check failed:', err.message || err.name);
  process.exit(1);
});
