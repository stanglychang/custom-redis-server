function parseStreamId(idStr) {
  const parts = idStr.split("-");
  if (parts.length !== 2) return null;
  const ms = parseInt(parts[0], 10);
  const seq = parseInt(parts[1], 10);
  if (isNaN(ms) || isNaN(seq) || ms < 0 || seq < 0) return null;
  return { ms, seq };
}

function compareIds(a, b) {
  if (a.ms !== b.ms) return a.ms < b.ms ? -1 : 1;
  if (a.seq !== b.seq) return a.seq < b.seq ? -1 : 1;
  return 0;
}

function isValidStreamId(newId, lastId) {
  const minId = lastId || { ms: 0, seq: 0 };
  return compareIds(newId, minId) > 0;
}

function generateSequenceNumber(stream, msPart) {
  if (stream.length === 0) return msPart === 0 ? 1 : 0;
  let lastSeqForMs = -1;
  for (let i = stream.length - 1; i >= 0; i--) {
    const entryId = parseStreamId(stream[i].id);
    if (entryId.ms === msPart) {
      lastSeqForMs = entryId.seq;
      break;
    }
  }
  return lastSeqForMs === -1 ? (msPart === 0 ? 1 : 0) : lastSeqForMs + 1;
}

function generateFullId(stream) {
  const now = Date.now();
  let ms = now,
    seq = 0;
  if (stream.length === 0) {
    if (ms === 0) seq = 1;
    return { ms, seq };
  }
  const lastEntry = stream[stream.length - 1];
  const lastId = parseStreamId(lastEntry.id);
  if (ms < lastId.ms) {
    ms = lastId.ms;
    seq = lastId.seq + 1;
  } else if (ms === lastId.ms) {
    seq = lastId.seq + 1;
  } else {
    if (ms === 0) seq = 1;
  }
  return { ms, seq };
}

function parseRangeId(idStr, isStart) {
  if (idStr === "-") return { ms: 0, seq: 0 };
  if (idStr === "+") return { ms: Infinity, seq: Infinity };
  const dashIndex = idStr.indexOf("-");
  if (dashIndex === -1) {
    const ms = parseInt(idStr, 10);
    if (isNaN(ms) || ms < 0) return null;
    return { ms, seq: isStart ? 0 : Infinity };
  }
  return parseStreamId(idStr);
}

module.exports = {
  parseStreamId,
  compareIds,
  isValidStreamId,
  generateSequenceNumber,
  generateFullId,
  parseRangeId,
};
