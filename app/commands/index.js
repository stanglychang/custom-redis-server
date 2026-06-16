const RESP = require("../protocol/respEncoder");

// We no longer import transactionCommands at the top – instead lazy‑load
const stringCommands = require("./string");
const listCommands = require("./list");
const zsetCommands = require("./zset");
const streamCommands = require("./stream");
const pubsubCommands = require("./pubsub");
const adminCommands = require("./admin");
const geoCommands = require("./geo");

const allCommands = {
  ...stringCommands,
  ...listCommands,
  ...zsetCommands,
  ...streamCommands,
  ...pubsubCommands,
  ...adminCommands,
  ...geoCommands,
};

function executeCommand(args, connection) {
  const cmd = args[0].toUpperCase();
  const handler = allCommands[cmd];
  if (!handler) return RESP.error(`unknown command '${cmd}'`);
  return handler(args, connection);
}

// Transaction wrapper uses lazy require to avoid circular dependency
function handleCommand(args, connection) {
  const { handleCommand: txHandler } = require("./transaction");
  return txHandler(args, connection);
}

module.exports = { executeCommand, handleCommand };
