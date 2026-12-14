/**
 * Deleting a discussion reply clamps the thread counters with an update pipeline.
 * Mongoose 9 refuses pipeline updates unless `updatePipeline: true` is passed, which
 * made every reply delete fail with a 500. This runs against a real database (not mocks).
 */
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const Thread = require('../../../models/thread.model');
const { incrementReplyDeleted } = require('../../../services/discussionCounter.service');

describe('incrementReplyDeleted on a real database', () => {
  beforeAll(async () => {
    await waitForMongoConnection();
  });

  const insertThread = async (counters) => {
    const _id = new mongoose.Types.ObjectId();
    await Thread.collection.insertOne({ _id, title: 'Counter pipeline', counters });
    return _id;
  };

  it('runs without a pipeline error and clamps negative counters to 0', async () => {
    const threadId = await insertThread({ replyCount: -2, participantCount: -1, likeCount: 0 });
    await expect(
      incrementReplyDeleted(threadId, new mongoose.Types.ObjectId())
    ).resolves.toBeUndefined();
    const doc = await Thread.collection.findOne({ _id: threadId });
    expect(doc.counters.replyCount).toBe(0);
    expect(doc.counters.participantCount).toBe(0);
  });

  it('keeps positive counters unchanged when the author has no active replies', async () => {
    const threadId = await insertThread({ replyCount: 3, participantCount: 2, likeCount: 0 });
    await incrementReplyDeleted(threadId, new mongoose.Types.ObjectId());
    const doc = await Thread.collection.findOne({ _id: threadId });
    expect(doc.counters.replyCount).toBe(3);
    expect(doc.counters.participantCount).toBe(2);
  });

  it('fills missing counters with 0', async () => {
    const threadId = await insertThread(undefined);
    await incrementReplyDeleted(threadId, new mongoose.Types.ObjectId());
    const doc = await Thread.collection.findOne({ _id: threadId });
    expect(doc.counters.replyCount).toBe(0);
    expect(doc.counters.participantCount).toBe(0);
  });
});
