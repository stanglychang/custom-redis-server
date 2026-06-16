const RESP = require("../protocol/respEncoder");
const { store, storeGet } = require("../store/store");
const { markKeyDirty } = require("../store/versionTracker");
const { aofLog } = require("../persistence/aof");
const replication = require("../replication/replication");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const {
  BlockedClient,
  blockedQueues,
  tryUnblock,
} = require("../server/blocking");

const handlers = {
  RPUSH: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'rpush'");
    const key = args[1];
    const elements = args.slice(2);
    let entry = storeGet(key);
    if (entry && entry.type !== "list")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    let list;
    if (!entry) {
      list = [];
      store.set(key, { type: "list", value: list, expiresAt: null });
    } else {
      list = entry.value;
    }
    list.push(...elements);
    const newLength = list.length;
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      tryUnblock(key);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.integer(newLength);
  },
  LPUSH: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'lpush'");
    const key = args[1];
    const elements = args.slice(2);
    let entry = storeGet(key);
    if (entry && entry.type !== "list")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    let list;
    if (!entry) {
      list = [];
      store.set(key, { type: "list", value: list, expiresAt: null });
    } else {
      list = entry.value;
    }
    for (const elem of elements) list.unshift(elem);
    const newLength = list.length;
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      tryUnblock(key);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.integer(newLength);
  },
  LRANGE: (args, connection) => {
    if (args.length !== 4)
      return RESP.error("wrong number of arguments for 'lrange'");
    const key = args[1];
    let start = parseInt(args[2], 10),
      stop = parseInt(args[3], 10);
    if (isNaN(start) || isNaN(stop))
      return RESP.error("value is not an integer or out of range");
    const entry = storeGet(key);
    if (!entry) return RESP.array([]);
    if (entry.type !== "list")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const list = entry.value;
    const len = list.length;
    if (start < 0) start = len + start;
    if (stop < 0) stop = len + stop;
    start = Math.max(start, 0);
    stop = Math.max(stop, 0);
    if (start > stop || start >= len) return RESP.array([]);
    const end = Math.min(stop, len - 1);
    return RESP.array(list.slice(start, end + 1));
  },
  LLEN: (args, connection) => {
    if (args.length !== 2)
      return RESP.error("wrong number of arguments for 'llen'");
    const entry = storeGet(args[1]);
    if (!entry) return RESP.integer(0);
    if (entry.type !== "list")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    return RESP.integer(entry.value.length);
  },
  LPOP: (args, connection) => {
    if (args.length < 2 || args.length > 3)
      return RESP.error("wrong number of arguments for 'lpop'");
    const key = args[1];
    let count = 1;
    if (args.length === 3) {
      count = parseInt(args[2], 10);
      if (isNaN(count) || count <= 0)
        return RESP.error("value is not an integer or out of range");
    }
    const entry = storeGet(key);
    if (!entry) return count === 1 ? RESP.bulkString(null) : RESP.array(null);
    if (entry.type !== "list")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const list = entry.value;
    if (list.length === 0)
      return count === 1 ? RESP.bulkString(null) : RESP.array(null);
    const popCount = Math.min(count, list.length);
    const popped = list.splice(0, popCount);
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return count === 1 ? RESP.bulkString(popped[0]) : RESP.array(popped);
  },
  BLPOP: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'blpop'");
    const timeout = parseFloat(args[args.length - 1]);
    if (isNaN(timeout) || timeout < 0)
      return RESP.error("timeout is not a float or out of range");
    const keys = args.slice(1, -1);
    for (const key of keys) {
      const entry = storeGet(key);
      if (entry && entry.type === "list" && entry.value.length > 0) {
        const value = entry.value.shift();
        markKeyDirty(key);
        if (!connection.isReplay) {
          aofLog(["LPOP", key]);
          if (serverState.serverRole === "master")
            replication.propagateCommand(["LPOP", key]);
        }
        return RESP.array([key, value]);
      }
    }
    const client = new BlockedClient(connection, keys, timeout);
    for (const key of keys) {
      if (!blockedQueues.has(key)) blockedQueues.set(key, []);
      blockedQueues.get(key).push(client);
    }
    return null;
  },
};

module.exports = handlers;
