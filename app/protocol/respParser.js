class RESPParser {
  constructor() {
    this.buffer = Buffer.alloc(0);
  }

  feed(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
  }

  parse() {
    if (this.buffer.length === 0) return null;
    const result = this._parseAt(0);
    if (result === null) return null;
    this.buffer = this.buffer.slice(result.consumed);
    return result.value;
  }

  _parseAt(pos) {
    if (pos >= this.buffer.length) return null;
    const type = String.fromCharCode(this.buffer[pos]);
    switch (type) {
      case "+":
        return this._parseSimpleString(pos);
      case "-":
        return this._parseError(pos);
      case ":":
        return this._parseInteger(pos);
      case "$":
        return this._parseBulkString(pos);
      case "*":
        return this._parseArray(pos);
      default:
        throw new Error(`Unknown RESP type: ${type}`);
    }
  }

  _parseSimpleString(pos) {
    const line = this._readLine(pos + 1);
    if (!line) return null;
    return { value: line.text, consumed: line.end };
  }

  _parseError(pos) {
    const line = this._readLine(pos + 1);
    if (!line) return null;
    return { value: new Error(line.text), consumed: line.end };
  }

  _parseInteger(pos) {
    const line = this._readLine(pos + 1);
    if (!line) return null;
    return { value: parseInt(line.text, 10), consumed: line.end };
  }

  _parseBulkString(pos) {
    const lenLine = this._readLine(pos + 1);
    if (!lenLine) return null;
    const len = parseInt(lenLine.text, 10);
    if (len === -1) return { value: null, consumed: lenLine.end };
    const dataStart = lenLine.end;
    if (this.buffer.length < dataStart + len + 2) return null;
    const data = this.buffer.slice(dataStart, dataStart + len).toString("utf8");
    return { value: data, consumed: dataStart + len + 2 };
  }

  _parseArray(pos) {
    const countLine = this._readLine(pos + 1);
    if (!countLine) return null;
    const count = parseInt(countLine.text, 10);
    if (count === -1) return { value: null, consumed: countLine.end };
    const items = [];
    let cursor = countLine.end;
    for (let i = 0; i < count; i++) {
      const item = this._parseAt(cursor);
      if (!item) return null;
      items.push(item.value);
      cursor = item.consumed;
    }
    return { value: items, consumed: cursor };
  }

  _readLine(pos) {
    for (let i = pos; i < this.buffer.length - 1; i++) {
      if (this.buffer[i] === 0x0d && this.buffer[i + 1] === 0x0a) {
        return {
          text: this.buffer.slice(pos, i).toString("utf8"),
          end: i + 2,
        };
      }
    }
    return null;
  }
}

module.exports = RESPParser;
