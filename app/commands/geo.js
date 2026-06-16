const RESP = require("../protocol/respEncoder");
const { store, storeGet } = require("../store/store");
const { markKeyDirty } = require("../store/versionTracker");
const { aofLog } = require("../persistence/aof");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const replication = require("../replication/replication");
const { createZSet, zsetInsert, zsetGetScore } = require("../store/types/zset");
const {
  GEO_LAT_MIN,
  GEO_LAT_MAX,
  GEO_LON_MIN,
  GEO_LON_MAX,
  geoEncode,
  geoDecode,
  geoDistance,
} = require("../store/types/geo");

const handlers = {
  GEOADD: (args, connection) => {
    if (args.length < 4 || (args.length - 2) % 3 !== 0) {
      return RESP.error("wrong number of arguments for 'geoadd'");
    }
    const key = args[1];
    let entry = storeGet(key);
    if (entry && entry.type !== "zset") {
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    }
    if (!entry) {
      entry = createZSet();
      store.set(key, entry);
    }
    let added = 0;
    for (let i = 2; i < args.length; i += 3) {
      const lon = parseFloat(args[i]);
      const lat = parseFloat(args[i + 1]);
      const member = args[i + 2];
      if (isNaN(lon) || isNaN(lat))
        return RESP.error("value is not a valid float");
      if (
        lon < GEO_LON_MIN ||
        lon > GEO_LON_MAX ||
        lat < GEO_LAT_MIN ||
        lat > GEO_LAT_MAX
      ) {
        return RESP.error(`invalid longitude,latitude pair ${lon},${lat}`);
      }
      try {
        const score = geoEncode(lon, lat);
        const a = zsetInsert(entry, member, score);
        added += a;
      } catch (e) {
        return RESP.error(e.message);
      }
    }
    if (added > 0) {
      markKeyDirty(key);
      if (!connection.isReplay) {
        aofLog(args);
        if (serverState.serverRole === "master")
          replication.propagateCommand(args);
      }
    }
    return RESP.integer(added);
  },

  GEOPOS: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'geopos'");
    const key = args[1];
    const members = args.slice(2);
    const entry = storeGet(key);
    let resultStr = `*${members.length}\r\n`;
    if (!entry) {
      for (let i = 0; i < members.length; i++) resultStr += "*-1\r\n";
      return resultStr;
    }
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    for (const member of members) {
      const score = zsetGetScore(entry, member);
      if (score === null) {
        resultStr += "*-1\r\n";
      } else {
        const [lon, lat] = geoDecode(score);
        resultStr += RESP.array([lon.toString(), lat.toString()]);
      }
    }
    return resultStr;
  },

  GEODIST: (args, connection) => {
    if (args.length !== 4)
      return RESP.error("wrong number of arguments for 'geodist'");
    const key = args[1];
    const member1 = args[2];
    const member2 = args[3];
    const entry = storeGet(key);
    if (!entry) return RESP.bulkString(null);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const score1 = zsetGetScore(entry, member1);
    const score2 = zsetGetScore(entry, member2);
    if (score1 === null || score2 === null) return RESP.bulkString(null);
    const [lon1, lat1] = geoDecode(score1);
    const [lon2, lat2] = geoDecode(score2);
    const dist = geoDistance(lon1, lat1, lon2, lat2);
    return RESP.bulkString(dist.toString());
  },

  GEOSEARCH: (args, connection) => {
    if (args.length < 8)
      return RESP.error("wrong number of arguments for 'geosearch'");
    const key = args[1];
    let idx = 2;
    if (args[idx].toUpperCase() !== "FROMLONLAT")
      return RESP.error("syntax error");
    idx++;
    const lon = parseFloat(args[idx++]);
    const lat = parseFloat(args[idx++]);
    if (isNaN(lon) || isNaN(lat))
      return RESP.error("value is not a valid float");
    if (args[idx].toUpperCase() !== "BYRADIUS")
      return RESP.error("syntax error");
    idx++;
    const radius = parseFloat(args[idx++]);
    const unit = args[idx++].toLowerCase();
    if (isNaN(radius) || radius < 0) return RESP.error("invalid radius");
    let radiusMeters;
    switch (unit) {
      case "m":
        radiusMeters = radius;
        break;
      case "km":
        radiusMeters = radius * 1000;
        break;
      case "mi":
        radiusMeters = radius * 1609.34;
        break;
      case "ft":
        radiusMeters = radius * 0.3048;
        break;
      default:
        return RESP.error("unsupported unit");
    }
    let order = null;
    while (idx < args.length) {
      const opt = args[idx].toUpperCase();
      if (opt === "ASC" || opt === "DESC") {
        order = opt;
        idx++;
      } else {
        idx++;
      }
    }
    const entry = storeGet(key);
    if (!entry) return RESP.array([]);
    if (entry.type !== "zset")
      return RESP.error(
        "WRONGTYPE Operation against a key holding the wrong kind of value",
      );
    const results = [];
    for (const { member, score } of entry.value.array) {
      const [mLon, mLat] = geoDecode(score);
      const dist = geoDistance(lon, lat, mLon, mLat);
      if (dist <= radiusMeters) results.push({ member, dist });
    }
    if (order === "DESC") {
      results.sort((a, b) => b.dist - a.dist);
    } else {
      results.sort((a, b) => a.dist - b.dist);
    }
    return RESP.array(results.map((r) => r.member));
  },
};

module.exports = handlers;
