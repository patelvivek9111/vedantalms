#!/usr/bin/env node
/** Checks the R2_* settings by writing, reading and deleting one small test file. */
require('dotenv').config();
const r2 = require('../utils/r2');

async function main() {
  await r2.verifyAccess();
  console.log(`R2 works: wrote, read and deleted a test file in "${r2.r2Bucket()}".`);
}

main().catch((err) => {
  console.error('R2 check failed:', err.message || err.name);
  process.exit(1);
});
