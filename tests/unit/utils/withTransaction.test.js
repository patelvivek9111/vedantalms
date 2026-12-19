// withTransaction: all-or-nothing on a replica set (as in production), plain run on a single server.
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { withTransaction, transactionsSupported, resetTransactionSupportCache } = require('../../../utils/withTransaction');

const Thing = mongoose.models.TxThing || mongoose.model('TxThing', new mongoose.Schema({ name: String }, { autoCreate: false, autoIndex: false }));

let replSet;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ launchTimeout: 120000 }] });
  await mongoose.disconnect().catch(() => {});
  await mongoose.connect(replSet.getUri('txtest'));
  await Thing.createCollection();
  resetTransactionSupportCache();
}, 180000);

afterAll(async () => {
  await mongoose.disconnect().catch(() => {});
  if (replSet) await replSet.stop();
  resetTransactionSupportCache();
});

beforeEach(() => Thing.deleteMany({}));

describe('withTransaction', () => {
  it('uses transactions on a replica set', async () => {
    expect(await transactionsSupported()).toBe(true);
  });

  it('keeps every write when the work succeeds', async () => {
    const out = await withTransaction(async (session) => {
      expect(session).toBeTruthy();
      await Thing.create([{ name: 'a' }, { name: 'b' }], { session, ordered: true });
      return 'done';
    });
    expect(out).toBe('done');
    expect(await Thing.countDocuments()).toBe(2);
  });

  it('undoes every write when a later step fails', async () => {
    await expect(
      withTransaction(async (session) => {
        await Thing.create([{ name: 'paid' }], { session });
        throw new Error('receipt failed');
      })
    ).rejects.toThrow('receipt failed');
    expect(await Thing.countDocuments()).toBe(0);
  });

  it('runs without a session when transactions are switched off', async () => {
    resetTransactionSupportCache();
    process.env.MONGO_TRANSACTIONS = 'off';
    try {
      const seen = await withTransaction(async (session) => session);
      expect(seen).toBeNull();
    } finally {
      delete process.env.MONGO_TRANSACTIONS;
      resetTransactionSupportCache();
    }
  });
});
