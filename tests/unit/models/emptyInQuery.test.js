/** Looking up an empty list of ids is answered without a database trip, with the same answer. */
const { waitForMongoConnection } = require('../../helpers');
const Course = require('../../../models/course.model');

describe('queries for an empty list', () => {
  let find;
  let count;
  beforeAll(async () => {
    await waitForMongoConnection();
  });
  beforeEach(() => {
    find = jest.spyOn(Course.collection, 'find');
    count = jest.spyOn(Course.collection, 'countDocuments');
  });
  afterEach(() => jest.restoreAllMocks());

  test('are answered at once', async () => {
    expect(await Course.find({ _id: { $in: [] }, published: true })).toEqual([]);
    expect(await Course.find({ _id: { $in: [] } }).populate('instructor').sort('title').lean()).toEqual([]);
    expect(await Course.countDocuments({ _id: { $in: [] } })).toBe(0);
    expect(find).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  test('other queries, $or and cursors still reach the database', async () => {
    await Course.find({ $or: [{ _id: { $in: [] } }, { title: 'no such course' }] });
    await Course.find({ _id: { $nin: [] }, title: 'no such course' });
    expect(find).toHaveBeenCalledTimes(2);
    const rows = [];
    for await (const row of Course.find({ _id: { $in: [] } }).cursor()) rows.push(row);
    expect(rows).toEqual([]);
  });
});
