const mongoose = require('mongoose');

/** Per-school running numbers (application numbers, admission numbers). */
const sisCounterSchema = new mongoose.Schema(
  {
    rootAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
    key: { type: String, required: true, maxlength: 120 },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true }
);
sisCounterSchema.index({ rootAccountId: 1, key: 1 }, { unique: true });

sisCounterSchema.statics.next = async function next(rootAccountId, key, { session = null } = {}) {
  const doc = await this.findOneAndUpdate(
    { rootAccountId, key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session }
  ).setOptions({ skipTenantScope: true });
  return doc.seq;
};

module.exports = mongoose.model('SisCounter', sisCounterSchema);
