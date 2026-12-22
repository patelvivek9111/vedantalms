/**
 * Run several writes as one: either all of them happen or none do.
 *
 * MongoDB only offers transactions on a replica set (Atlas always is one). On a single
 * local server the work runs with session = null, and callers keep their own undo
 * steps for that case, so nothing breaks in development or tests.
 *
 * The work may run more than once when MongoDB asks for a retry (a write conflict),
 * so keep e-mails, webhooks and other side effects outside it.
 */
const mongoose = require('mongoose');

let supported = null;

async function transactionsSupported() {
  if (supported !== null) return supported;
  if (process.env.MONGO_TRANSACTIONS === 'off') return (supported = false);
  try {
    const db = mongoose.connection.db;
    if (!db) return false;
    const hello = await db.admin().command({ hello: 1 });
    supported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    supported = false;
  }
  return supported;
}

async function withTransaction(work) {
  if (!(await transactionsSupported())) return work(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** For tests. */
function resetTransactionSupportCache() {
  supported = null;
}

module.exports = { withTransaction, transactionsSupported, resetTransactionSupportCache };
