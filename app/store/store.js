const store = new Map();

function storeGet(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry;
}

function storeSet(key, value, ttlMs = null) {
  store.set(key, {
    type: "string",
    value,
    expiresAt: ttlMs ? Date.now() + ttlMs : null,
  });
}

module.exports = { store, storeGet, storeSet };
