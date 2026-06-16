const fs = require("fs");
const path = require("path");
const { config } = require("../utils/config");
const { storeSet, storeGet } = require("../store/store");

function loadRdbFile() {
  const filePath = path.join(config.dir, config.dbfilename);
  if (!fs.existsSync(filePath)) return;

  const buffer = fs.readFileSync(filePath);
  let offset = 0;
  const now = Date.now();

  function readLength() {
    const first = buffer[offset++];
    const type = (first & 0xc0) >> 6;
    if (type === 0) return first & 0x3f;
    if (type === 1) return ((first & 0x3f) << 8) | buffer[offset++];
    if (type === 2) {
      const len = buffer.readUInt32BE(offset);
      offset += 4;
      return len;
    }
    return null;
  }

  function readString() {
    const first = buffer[offset++];
    const type = (first & 0xc0) >> 6;
    if (type === 0) {
      const len = first & 0x3f;
      const str = buffer.slice(offset, offset + len).toString();
      offset += len;
      return str;
    } else if (type === 1) {
      const len = ((first & 0x3f) << 8) | buffer[offset++];
      const str = buffer.slice(offset, offset + len).toString();
      offset += len;
      return str;
    } else if (type === 2) {
      const len = buffer.readUInt32BE(offset);
      offset += 4;
      const str = buffer.slice(offset, offset + len).toString();
      offset += len;
      return str;
    } else {
      const subtype = first & 0x3f;
      if (subtype === 0) {
        const val = buffer.readInt8(offset);
        offset += 1;
        return val.toString();
      } else if (subtype === 1) {
        const val = buffer.readInt16LE(offset);
        offset += 2;
        return val.toString();
      } else if (subtype === 2) {
        const val = buffer.readInt32LE(offset);
        offset += 4;
        return val.toString();
      }
      return null;
    }
  }

  if (buffer.slice(0, 5).toString() !== "REDIS") {
    console.error("Invalid RDB file: missing REDIS header");
    return;
  }
  offset = 9;

  while (offset < buffer.length) {
    const opcode = buffer[offset++];
    if (opcode === 0xff) break;
    if (opcode === 0xfe) {
      buffer[offset++];
      continue;
    }
    if (opcode === 0xfb) {
      readLength();
      readLength();
      continue;
    }

    let expiryMs = null;
    if (opcode === 0xfd) {
      expiryMs = buffer.readUInt32LE(offset) * 1000;
      offset += 4;
    } else if (opcode === 0xfc) {
      expiryMs = Number(buffer.readBigUInt64LE(offset));
      offset += 8;
    }

    const valueType = expiryMs !== null ? buffer[offset++] : opcode;
    if (valueType !== 0) {
      readString();
      readString();
      continue;
    }

    const key = readString();
    const value = readString();
    if (key !== null && value !== null) {
      if (expiryMs === null || expiryMs > now) {
        storeSet(key, value);
        if (expiryMs !== null) {
          const entry = storeGet(key);
          entry.expiresAt = expiryMs;
        }
      }
    }
  }
}

module.exports = { loadRdbFile };
