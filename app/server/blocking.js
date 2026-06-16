const RESP = require("../protocol/respEncoder");
const { storeGet } = require("../store/store");
const { parseStreamId, compareIds } = require("../store/types/stream");

// Blocking for lists
const blockedQueues = new Map();

class BlockedClient {
  constructor(connection, keys, timeoutSeconds) {
    this.connection = connection;
    this.keys = keys;
    this.timeoutId = null;
    this.cleanedUp = false;
    if (timeoutSeconds > 0) {
      this.timeoutId = setTimeout(
        () => this.handleTimeout(),
        timeoutSeconds * 1000,
      );
    }
  }
  handleTimeout() {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.cleanup();
    this.connection.write(RESP.array(null));
  }
  cleanup() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    for (const key of this.keys) {
      const queue = blockedQueues.get(key);
      if (queue) {
        const idx = queue.indexOf(this);
        if (idx !== -1) queue.splice(idx, 1);
        if (queue.length === 0) blockedQueues.delete(key);
      }
    }
  }
  unblock(key, value) {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.cleanup();
    this.connection.write(RESP.array([key, value]));
  }
}

function tryUnblock(key) {
  const queue = blockedQueues.get(key);
  if (!queue || queue.length === 0) return;
  const entry = storeGet(key);
  if (!entry || entry.type !== "list" || entry.value.length === 0) return;
  const client = queue.shift();
  if (queue.length === 0) blockedQueues.delete(key);
  const value = entry.value.shift();
  client.unblock(key, value);
}

// Blocking for XREAD
const blockedXreadQueues = new Map();

class BlockedXreadClient {
  constructor(connection, keys, startIds, timeoutMs) {
    this.connection = connection;
    this.keys = keys;
    this.startIds = startIds;
    this.timeoutId = null;
    this.cleanedUp = false;
    if (timeoutMs > 0) {
      this.timeoutId = setTimeout(() => this.handleTimeout(), timeoutMs);
    }
  }
  handleTimeout() {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.cleanup();
    this.connection.write(RESP.array(null));
  }
  cleanup() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    for (const key of this.keys) {
      const queue = blockedXreadQueues.get(key);
      if (queue) {
        const idx = queue.indexOf(this);
        if (idx !== -1) queue.splice(idx, 1);
        if (queue.length === 0) blockedXreadQueues.delete(key);
      }
    }
  }
  getResponse() {
    const result = [];
    for (const key of this.keys) {
      const entry = storeGet(key);
      if (!entry || entry.type !== "stream") continue;
      const stream = entry.value;
      const startId = this.startIds.get(key);
      const entries = [];
      for (const streamEntry of stream) {
        const id = parseStreamId(streamEntry.id);
        if (compareIds(id, startId) > 0) {
          const fieldsArray = [];
          for (const [field, value] of Object.entries(streamEntry.fields)) {
            fieldsArray.push(field, value);
          }
          entries.push([streamEntry.id, fieldsArray]);
        }
      }
      if (entries.length > 0) result.push([key, entries]);
    }
    return result.length > 0 ? RESP.array(result) : RESP.array(null);
  }
  unblock() {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.cleanup();
    this.connection.write(this.getResponse());
  }
}

function tryUnblockXread(key) {
  const queue = blockedXreadQueues.get(key);
  if (!queue || queue.length === 0) return;
  for (let i = 0; i < queue.length; i++) {
    const client = queue[i];
    const startId = client.startIds.get(key);
    const entry = storeGet(key);
    if (!entry || entry.type !== "stream") continue;
    const stream = entry.value;
    for (const streamEntry of stream) {
      const id = parseStreamId(streamEntry.id);
      if (compareIds(id, startId) > 0) {
        client.unblock();
        return;
      }
    }
  }
}

module.exports = {
  blockedQueues,
  BlockedClient,
  tryUnblock,
  blockedXreadQueues,
  BlockedXreadClient,
  tryUnblockXread,
};
