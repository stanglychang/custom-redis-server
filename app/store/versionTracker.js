const keyVersions = new Map();

function markKeyDirty(key) {
  const current = keyVersions.get(key) || 0;
  keyVersions.set(key, current + 1);
}

function getKeyVersion(key) {
  return keyVersions.get(key) || 0;
}

module.exports = { keyVersions, markKeyDirty, getKeyVersion };
