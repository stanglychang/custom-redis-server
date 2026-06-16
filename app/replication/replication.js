const RESP = require("../protocol/respEncoder");

const replicationId = "8371b4fb1155b71f4a04d3e1bc3e18c4a990aeeb";
let masterOffset = 0;
const replicas = [];
const EMPTY_RDB_BASE64 =
  "UkVESVMwMDEx+glyZWRpcy12ZXIFNy4yLjD6CnJlZGlzLWJpdHPAQPoFY3RpbWXCbQi8ZfoIdXNlZC1tZW3CsMQQAPoIYW9mLWJhc2XAAP/wbjv+wP9aog==";
const EMPTY_RDB_BUFFER = Buffer.from(EMPTY_RDB_BASE64, "base64");

function propagateCommand(args) {
  const respArray = RESP.array(args);
  const buffer = Buffer.from(respArray);
  masterOffset += buffer.length;
  for (const replica of replicas) replica.connection.write(respArray);
}

module.exports = {
  replicationId,
  get masterOffset() {
    return masterOffset;
  },
  set masterOffset(val) {
    masterOffset = val;
  },
  replicas,
  EMPTY_RDB_BUFFER,
  propagateCommand,
};
