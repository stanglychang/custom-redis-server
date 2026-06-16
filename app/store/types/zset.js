function createZSet() {
  return {
    type: "zset",
    value: {
      map: new Map(),
      array: [],
    },
  };
}

function zsetInsert(zset, member, score) {
  const { map, array } = zset.value;
  const existingScore = map.get(member);
  let added = 0;

  if (existingScore !== undefined) {
    const idx = array.findIndex(
      (e) => e.member === member && e.score === existingScore,
    );
    if (idx !== -1) array.splice(idx, 1);
  } else {
    added = 1;
  }

  map.set(member, score);

  const newEntry = { member, score };
  let insertIdx = array.findIndex(
    (e) => e.score > score || (e.score === score && e.member > member),
  );
  if (insertIdx === -1) insertIdx = array.length;
  array.splice(insertIdx, 0, newEntry);

  return added;
}

function zsetRemove(zset, member) {
  const { map, array } = zset.value;
  if (!map.has(member)) return 0;
  const score = map.get(member);
  map.delete(member);
  const idx = array.findIndex((e) => e.member === member && e.score === score);
  if (idx !== -1) array.splice(idx, 1);
  return 1;
}

function zsetGetScore(zset, member) {
  const score = zset.value.map.get(member);
  return score !== undefined ? score : null;
}

function zsetGetRank(zset, member) {
  const { map, array } = zset.value;
  if (!map.has(member)) return null;
  const score = map.get(member);
  const rank = array.findIndex((e) => e.member === member && e.score === score);
  return rank;
}

function zsetRange(zset, start, stop) {
  const array = zset.value.array;
  const len = array.length;
  if (len === 0) return [];
  let s = start < 0 ? Math.max(len + start, 0) : start;
  let e = stop < 0 ? Math.max(len + stop, 0) : stop;
  if (s > e || s >= len) return [];
  e = Math.min(e, len - 1);
  return array.slice(s, e + 1).map((entry) => entry.member);
}

function zsetCard(zset) {
  return zset.value.map.size;
}

module.exports = {
  createZSet,
  zsetInsert,
  zsetRemove,
  zsetGetScore,
  zsetGetRank,
  zsetRange,
  zsetCard,
};
