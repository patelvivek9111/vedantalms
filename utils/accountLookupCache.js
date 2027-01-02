/**
 * Every API request starts by finding its school, and a school's own record changes very rarely.
 * This keeps the answers for a short while, so that the lookup costs no database trip.
 *
 * Any save or update through the Account or AccountDomain model empties it at once (see those
 * models), so suspending a school takes effect right away. Another server process would notice
 * within ACCOUNT_LOOKUP_CACHE_MS. Off in tests, which change records behind the models' back.
 */
const ttlMs = () =>
  parseInt(process.env.ACCOUNT_LOOKUP_CACHE_MS || (process.env.NODE_ENV === 'test' ? '0' : '30000'), 10);
const MAX_ENTRIES = 1000;

let entries = new Map();

/** Requests that ask at the same time share one lookup. Empty answers and failures are not kept. */
async function remember(key, load) {
  const ttl = ttlMs();
  if (!(ttl > 0)) return load();
  const hit = entries.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;

  const store = entries;
  if (store.size >= MAX_ENTRIES) store.clear();
  const value = Promise.resolve().then(load);
  const entry = { at: Date.now(), value };
  store.set(key, entry);
  const forget = () => {
    if (store.get(key) === entry) store.delete(key);
  };
  value.then((found) => {
    if (!found) forget();
  }, forget);
  return value;
}

/** A lookup that started before the change keeps its own (old) map, so it can't put an old answer back. */
function clearAccountLookups() {
  entries = new Map();
}

/** Mongoose plugin: empty the cache after any write through the model. */
function clearsAccountLookups(schema) {
  const clear = () => clearAccountLookups();
  schema.post('save', clear);
  schema.post(
    ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'findOneAndDelete', 'deleteOne', 'deleteMany'],
    clear
  );
  schema.post('insertMany', clear);
}

module.exports = { remember, clearAccountLookups, clearsAccountLookups };
