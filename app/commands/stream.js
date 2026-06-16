const RESP = require("../protocol/respEncoder");
const { store, storeGet } = require("../store/store");
const { markKeyDirty } = require("../store/versionTracker");
const { aofLog } = require("../persistence/aof");
const replication = require("../replication/replication");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const {
  parseStreamId,
  compareIds,
  isValidStreamId,
  generateSequenceNumber,
  generateFullId,
  parseRangeId,
} = require("../store/types/stream");
const {
  BlockedXreadClient,
  blockedXreadQueues,
  tryUnblockXread,
} = require("../server/blocking");

const handlers = {
  XADD: (args, connection) => {
    if (args.length < 5 || (args.length - 3) % 2 !== 0)
      return RESP.error("wrong number of arguments for 'xadd'");
    const key = args[1];
    let idStr = args[2];
    const fields = args.slice(3);
    let entry = storeGet(key);
    if (entry && entry.type !== "stream")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const stream = entry ? entry.value : [];
    if (idStr === "*") {
      const newId = generateFullId(stream);
      idStr = `${newId.ms}-${newId.seq}`;
    } else {
      const starMatch = idStr.match(/^(\d+)-\*$/);
      if (starMatch) {
        const msPart = parseInt(starMatch[1], 10);
        if (isNaN(msPart) || msPart < 0)
          return RESP.error(
            "Invalid stream ID specified as stream command argument",
          );
        const seq = generateSequenceNumber(stream, msPart);
        idStr = `${msPart}-${seq}`;
      }
    }
    const newId = parseStreamId(idStr);
    if (!newId)
      return RESP.error(
        "Invalid stream ID specified as stream command argument",
      );
    if (compareIds(newId, { ms: 0, seq: 0 }) <= 0)
      return RESP.error("The ID specified in XADD must be greater than 0-0");
    if (stream.length > 0) {
      const lastId = parseStreamId(stream[stream.length - 1].id);
      if (!isValidStreamId(newId, lastId))
        return RESP.error(
          "The ID specified in XADD is equal or smaller than the target stream top item",
        );
    }
    if (!entry) {
      entry = { type: "stream", value: stream, expiresAt: null };
      store.set(key, entry);
    }
    const fieldsObj = {};
    for (let i = 0; i < fields.length; i += 2)
      fieldsObj[fields[i]] = fields[i + 1];
    stream.push({ id: idStr, fields: fieldsObj });
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      tryUnblockXread(key);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.bulkString(idStr);
  },
  XRANGE: (args, connection) => {
    if (args.length !== 4)
      return RESP.error("wrong number of arguments for 'xrange'");
    const key = args[1];
    const entry = storeGet(key);
    if (!entry) return RESP.array([]);
    if (entry.type !== "stream")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const stream = entry.value;
    if (stream.length === 0) return RESP.array([]);
    const startId = parseRangeId(args[2], true);
    const endId = parseRangeId(args[3], false);
    if (!startId || !endId)
      return RESP.error(
        "Invalid stream ID specified as stream command argument",
      );
    if (compareIds(startId, endId) > 0) return RESP.array([]);
    const result = [];
    for (const e of stream) {
      const id = parseStreamId(e.id);
      if (compareIds(id, startId) >= 0 && compareIds(id, endId) <= 0) {
        const fieldsArray = [];
        for (const [f, v] of Object.entries(e.fields)) fieldsArray.push(f, v);
        result.push([e.id, fieldsArray]);
      }
    }
    return RESP.array(result);
  },
  XREAD: (args, connection) => {
    let blockTimeout = null;
    let streamsIndex = args.findIndex((arg) => arg.toUpperCase() === "STREAMS");
    if (streamsIndex === -1) return RESP.error("syntax error");
    const blockIndex = args.findIndex((arg) => arg.toUpperCase() === "BLOCK");
    if (blockIndex !== -1 && blockIndex < streamsIndex) {
      if (args.length <= blockIndex + 1) return RESP.error("syntax error");
      blockTimeout = parseInt(args[blockIndex + 1], 10);
      if (isNaN(blockTimeout) || blockTimeout < 0)
        return RESP.error("timeout is not an integer or out of range");
    }
    const afterStreams = args.slice(streamsIndex + 1);
    if (afterStreams.length % 2 !== 0) return RESP.error("syntax error");
    const half = afterStreams.length / 2;
    const keys = afterStreams.slice(0, half);
    const ids = afterStreams.slice(half);
    const startIds = new Map();
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      let startId;
      if (ids[i] === "$") {
        const entry = storeGet(key);
        if (!entry || entry.type !== "stream" || entry.value.length === 0) {
          startId = { ms: 0, seq: 0 };
        } else {
          const lastEntry = entry.value[entry.value.length - 1];
          startId = parseStreamId(lastEntry.id);
        }
      } else {
        startId = parseRangeId(ids[i], true);
        if (!startId)
          return RESP.error(
            "Invalid stream ID specified as stream command argument",
          );
      }
      startIds.set(key, startId);
    }
    let hasData = false;
    const tempResult = [];
    for (const key of keys) {
      const entry = storeGet(key);
      if (!entry || entry.type !== "stream") continue;
      const stream = entry.value;
      const startId = startIds.get(key);
      const entries = [];
      for (const e of stream) {
        if (compareIds(parseStreamId(e.id), startId) > 0) {
          const fieldsArray = [];
          for (const [f, v] of Object.entries(e.fields)) fieldsArray.push(f, v);
          entries.push([e.id, fieldsArray]);
        }
      }
      if (entries.length > 0) {
        hasData = true;
        tempResult.push([key, entries]);
      }
    }
    if (hasData || blockTimeout === null) {
      return tempResult.length > 0 ? RESP.array(tempResult) : RESP.array(null);
    }
    const client = new BlockedXreadClient(
      connection,
      keys,
      startIds,
      blockTimeout,
    );
    for (const key of keys) {
      if (!blockedXreadQueues.has(key)) blockedXreadQueues.set(key, []);
      blockedXreadQueues.get(key).push(client);
    }
    return null;
  },
};

module.exports = handlers;
