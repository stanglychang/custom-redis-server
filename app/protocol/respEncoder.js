const RESP = {
  simpleString: (s) => `+${s}\r\n`,
  error: (msg) => `-ERR ${msg}\r\n`,
  integer: (n) => `:${n}\r\n`,
  bulkString: (s) => {
    if (s === null) return "$-1\r\n";
    const buf = Buffer.from(s, "utf8");
    return `$${buf.length}\r\n${s}\r\n`;
  },
  array: (items) => {
    if (items === null) return "*-1\r\n";
    let str = `*${items.length}\r\n`;
    for (const item of items) {
      if (item === null) str += "$-1\r\n";
      else if (typeof item === "string") str += RESP.bulkString(item);
      else if (typeof item === "number") str += RESP.integer(item);
      else if (Array.isArray(item)) str += RESP.array(item);
      else str += RESP.bulkString(String(item));
    }
    return str;
  },
};

module.exports = RESP;
