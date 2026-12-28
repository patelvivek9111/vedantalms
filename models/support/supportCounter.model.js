const mongoose = require('mongoose');

/** Hands out request numbers, so a person can quote a short one over the phone. */
const supportCounterSchema = new mongoose.Schema({ _id: String, value: { type: Number, default: 1000 } });

supportCounterSchema.statics.next = async function next() {
  const bump = () =>
    this.findOneAndUpdate({ _id: 'request' }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false }).lean();
  let row;
  try {
    row = await bump();
  } catch (err) {
    // Two first-ever requests can race to create the counter; the second try finds it.
    if (err.code !== 11000) throw err;
    row = await bump();
  }
  return 1000 + row.value;
};

module.exports = mongoose.model('SupportCounter', supportCounterSchema);
