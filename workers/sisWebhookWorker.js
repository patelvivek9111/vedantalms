#!/usr/bin/env node
/**
 * Retry school webhooks whose first send failed (backoff up to a day, 8 tries).
 * Cron: */5 * * * * node workers/sisWebhookWorker.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { retryDue } = require('../services/sis/webhooks.service');

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }
  await mongoose.connect(uri);
  const report = await retryDue({ limit: 200 });
  console.log(JSON.stringify({ tried: report.tried, failed: report.results.filter((r) => !r.ok).length }));
  await mongoose.disconnect();
  process.exit(0);
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
