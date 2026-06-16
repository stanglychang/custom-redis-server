const RESP = require("../protocol/respEncoder");
const { getKeyVersion } = require("../store/versionTracker");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const replication = require("../replication/replication");

// Lazy‑loaded to avoid circular dependency with index.js
function getExecuteCommand() {
  return require("./index").executeCommand;
}

function handleCommand(args, connection) {
  if (!Array.isArray(args) || args.length === 0)
    return RESP.error("empty command");
  const command = args[0].toUpperCase();

  // Authentication already checked in connectionHandler

  if (connection.subscribedMode) {
    const allowed = new Set([
      "SUBSCRIBE",
      "UNSUBSCRIBE",
      "PSUBSCRIBE",
      "PUNSUBSCRIBE",
      "PING",
      "QUIT",
      "RESET",
    ]);
    if (!allowed.has(command)) {
      return RESP.error(
        `Can't execute '${command.toLowerCase()}': only (P|S)SUBSCRIBE / (P|S)UNSUBSCRIBE / PING / QUIT / RESET are allowed in this context`,
      );
    }
    return getExecuteCommand()(args, connection);
  }

  // Master handshake
  if (
    serverState.serverRole === "master" &&
    connection.handshakeState !== "complete"
  ) {
    if (command === "PING") return RESP.simpleString("PONG");
    if (command === "REPLCONF") return RESP.simpleString("OK");
    if (command === "PSYNC" && args[1] === "?" && args[2] === "-1") {
      connection.handshakeState = "complete";
      connection.isReplica = true;
      replication.replicas.push({ connection, offset: 0 });
      connection.write(`+FULLRESYNC ${replication.replicationId} 0\r\n`);
      connection.write(`$${replication.EMPTY_RDB_BUFFER.length}\r\n`);
      connection.write(replication.EMPTY_RDB_BUFFER);
      return null;
    }
  }

  // Master ACKs
  if (serverState.serverRole === "master" && connection.isReplica) {
    if (command === "REPLCONF" && args[1].toUpperCase() === "ACK") {
      const offset = parseInt(args[2], 10);
      if (!isNaN(offset)) {
        const replica = replication.replicas.find(
          (r) => r.connection === connection,
        );
        if (replica) replica.offset = offset;
      }
      return null;
    }
    return null;
  }

  // Slave processing
  if (serverState.serverRole === "slave" && connection.isReplicaConnection) {
    if (
      command === "REPLCONF" &&
      args[1].toUpperCase() === "GETACK" &&
      args[2] === "*"
    ) {
      connection.write(
        RESP.array(["REPLCONF", "ACK", connection.replOffset.toString()]),
      );
      connection.replOffset += Buffer.from(RESP.array(args)).length;
      return null;
    } else {
      connection.replOffset += Buffer.from(RESP.array(args)).length;
      getExecuteCommand()(args, connection);
      return null;
    }
  }

  // WATCH
  if (command === "WATCH") {
    if (args.length < 2)
      return RESP.error("wrong number of arguments for 'watch'");
    if (connection.inMulti)
      return RESP.error("ERR WATCH inside MULTI is not allowed");
    if (!connection.watchVersions) connection.watchVersions = new Map();
    for (let i = 1; i < args.length; i++) {
      const key = args[i];
      const version = getKeyVersion(key);
      connection.watchVersions.set(key, version);
    }
    return RESP.simpleString("OK");
  }

  // UNWATCH
  if (command === "UNWATCH") {
    connection.watchVersions = new Map();
    return RESP.simpleString("OK");
  }

  // MULTI
  if (command === "MULTI") {
    if (connection.inMulti) return RESP.error("MULTI calls can not be nested");
    connection.inMulti = true;
    connection.queue = [];
    return RESP.simpleString("OK");
  }

  // EXEC
  if (command === "EXEC") {
    if (!connection.inMulti) return RESP.error("EXEC without MULTI");
    const queue = connection.queue;
    connection.inMulti = false;
    connection.queue = [];
    let aborted = false;
    if (connection.watchVersions && connection.watchVersions.size > 0) {
      for (const [key, watchedVersion] of connection.watchVersions) {
        if (getKeyVersion(key) > watchedVersion) {
          aborted = true;
          break;
        }
      }
    }
    connection.watchVersions = new Map();
    if (aborted) return "*-1\r\n";
    const responses = [];
    const exec = getExecuteCommand();
    for (const cmdArgs of queue) {
      try {
        responses.push(exec(cmdArgs, connection));
      } catch (err) {
        responses.push(RESP.error(err.message));
      }
    }
    let response = `*${responses.length}\r\n`;
    for (const res of responses) response += res;
    return response;
  }

  // DISCARD
  if (command === "DISCARD") {
    if (!connection.inMulti) return RESP.error("DISCARD without MULTI");
    connection.inMulti = false;
    connection.queue = [];
    connection.watchVersions = new Map();
    return RESP.simpleString("OK");
  }

  // Inside MULTI: queue commands
  if (connection.inMulti) {
    connection.queue.push(args);
    return RESP.simpleString("QUEUED");
  }

  return getExecuteCommand()(args, connection);
}

module.exports = {
  handleCommand,
  WATCH: () => {},
  UNWATCH: () => {},
  MULTI: () => {},
  EXEC: () => {},
  DISCARD: () => {},
};
