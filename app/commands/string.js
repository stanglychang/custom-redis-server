const RESP = require("../protocol/respEncoder");
const { storeGet, storeSet } = require("../store/store");
const { markKeyDirty } = require("../store/versionTracker");
const { aofLog } = require("../persistence/aof");
const replication = require("../replication/replication");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole

function parseSetOptions(tokens) {
  const opts = { ttlMs: null, nx: false, xx: false, error: null };
  for (let i = 0; i < tokens.length; i++) {
    const flag = tokens[i].toUpperCase();
    if (flag === "EX") {
      const secs = Number(tokens[++i]);
      if (!Number.isInteger(secs) || secs <= 0)
        return { error: "invalid expire time in 'set'" };
      opts.ttlMs = secs * 1000;
    } else if (flag === "PX") {
      const ms = Number(tokens[++i]);
      if (!Number.isInteger(ms) || ms <= 0)
        return { error: "invalid expire time in 'set'" };
      opts.ttlMs = ms;
    } else if (flag === "NX") opts.nx = true;
    else if (flag === "XX") opts.xx = true;
    else return { error: `syntax error near '${tokens[i]}'` };
  }
  if (opts.nx && opts.xx)
    return { error: "XX and NX options at the same time are not compatible" };
  return opts;
}

const handlers = {
  SET: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'set'");
    const [, key, value] = args;
    const opts = parseSetOptions(args.slice(3));
    if (opts.error) return RESP.error(opts.error);
    const entry = storeGet(key);
    if (entry && entry.type !== "string")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const exists = entry !== null;
    if (opts.nx && exists) return RESP.bulkString(null);
    if (opts.xx && !exists) return RESP.bulkString(null);
    storeSet(key, value, opts.ttlMs);
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.simpleString("OK");
  },
  GET: (args, connection) => {
    if (args.length < 2)
      return RESP.error("wrong number of arguments for 'get'");
    const entry = storeGet(args[1]);
    if (!entry) return RESP.bulkString(null);
    if (entry.type !== "string")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    return RESP.bulkString(entry.value);
  },
  INCR: (args, connection) => {
    if (args.length !== 2)
      return RESP.error("wrong number of arguments for 'incr'");
    const key = args[1];
    let entry = storeGet(key);
    if (entry && entry.type !== "string")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    let num;
    if (!entry) {
      num = 1;
      storeSet(key, "1");
    } else {
      const val = entry.value;
      const parsed = parseInt(val, 10);
      if (isNaN(parsed) || !/^-?\d+$/.test(val))
        return RESP.error("value is not an integer or out of range");
      num = parsed + 1;
      entry.value = num.toString();
    }
    markKeyDirty(key);
    if (!connection.isReplay) {
      aofLog(args);
      if (serverState.serverRole === "master")
        replication.propagateCommand(args);
    }
    return RESP.integer(num);
  },
};

module.exports = handlers;
