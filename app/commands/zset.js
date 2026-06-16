const RESP = require("../protocol/respEncoder");
const { store, storeGet } = require("../store/store");
const { markKeyDirty } = require("../store/versionTracker");
const { aofLog } = require("../persistence/aof");
const replication = require("../replication/replication");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const {
  createZSet,
  zsetInsert,
  zsetRemove,
  zsetGetScore,
  zsetGetRank,
  zsetRange,
  zsetCard,
} = require("../store/types/zset");

const handlers = {
  ZADD: (args, connection) => {
    if (args.length < 4)
      return RESP.error("wrong number of arguments for 'zadd'");
    const key = args[1];
    const score = parseFloat(args[2]);
    if (isNaN(score)) return RESP.error("value is not a valid float");
    const member = args[3];
    let entry = storeGet(key);
    if (entry && entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    if (!entry) {
      entry = createZSet();
      store.set(key, entry);
    }
    const added = zsetInsert(entry, member, score);
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.integer(added);
  },
  ZRANK: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'zrank'");
    const key = args[1];
    const member = args[2];
    const entry = storeGet(key);
    if (!entry) return RESP.bulkString(null);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const rank = zsetGetRank(entry, member);
    return rank === null ? RESP.bulkString(null) : RESP.integer(rank);
  },
  ZRANGE: (args, connection) => {
    if (args.length !== 4)
      return RESP.error("wrong number of arguments for 'zrange'");
    const key = args[1];
    const start = parseInt(args[2], 10);
    const stop = parseInt(args[3], 10);
    if (isNaN(start) || isNaN(stop))
      return RESP.error("value is not an integer or out of range");
    const entry = storeGet(key);
    if (!entry) return RESP.array([]);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const members = zsetRange(entry, start, stop);
    return RESP.array(members);
  },
  ZCARD: (args, connection) => {
    if (args.length !== 2)
      return RESP.error("wrong number of arguments for 'zcard'");
    const entry = storeGet(args[1]);
    if (!entry) return RESP.integer(0);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    return RESP.integer(zsetCard(entry));
  },
  ZSCORE: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'zscore'");
    const key = args[1];
    const member = args[2];
    const entry = storeGet(key);
    if (!entry) return RESP.bulkString(null);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const score = zsetGetScore(entry, member);
    return score === null
      ? RESP.bulkString(null)
      : RESP.bulkString(score.toString());
  },
  ZREM: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'zrem'");
    const key = args[1];
    const member = args[2];
    const entry = storeGet(key);
    if (!entry) return RESP.integer(0);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const removed = zsetRemove(entry, member);
    if (removed > 0) {
      markKeyDirty(key);
      if (!connection.isReplay) {
        aofLog(args);
        if (serverState.serverRole === "master")
          replication.propagateCommand(args);
      }
    }
    return RESP.integer(removed);
  },
};

module.exports = handlers;
