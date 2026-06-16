const RESPParser = require("../protocol/respParser");
const RESP = require("../protocol/respEncoder");
const { handleCommand } = require("../commands");
const { aclUsers } = require("../acl/acl");
const { replicas } = require("../replication/replication");
const { blockedQueues, blockedXreadQueues } = require("./blocking");
const { channelSubscribers } = require("../commands/pubsub");

function createConnectionHandler() {
  return (connection) => {
    const parser = new RESPParser();
    connection.inMulti = false;
    connection.queue = [];
    connection.handshakeState = "pending";
    connection.isReplica = false;
    connection.replOffset = 0;
    connection.subscribedMode = false;
    connection.subscribedChannels = new Set();
    connection.watchVersions = new Map();

    const defaultUser = aclUsers.get("default");
    const hasNopass = defaultUser.flags.has("nopass");
    connection.authenticated = hasNopass;
    connection.username = hasNopass ? "default" : null;

    connection.on("data", (chunk) => {
      parser.feed(chunk);
      let parsed;
      while ((parsed = parser.parse()) !== null) {
        try {
          if (
            !connection.isReplicaConnection &&
            !connection.isReplica &&
            !connection.authenticated &&
            parsed[0].toUpperCase() !== "AUTH"
          ) {
            connection.write(`-NOAUTH Authentication required.\r\n`);
            continue;
          }
          const response = handleCommand(parsed, connection);
          if (response !== null) connection.write(response);
        } catch (err) {
          console.error("Command error:", err);
          connection.write(RESP.error("Internal server error"));
        }
      }
    });

    connection.on("error", (err) =>
      console.error("Connection error:", err.message),
    );

    connection.on("close", () => {
      const idx = replicas.findIndex((r) => r.connection === connection);
      if (idx !== -1) replicas.splice(idx, 1);
      for (const [key, queue] of blockedQueues) {
        const filtered = queue.filter((c) => c.connection !== connection);
        if (filtered.length !== queue.length) {
          blockedQueues.set(key, filtered);
          if (filtered.length === 0) blockedQueues.delete(key);
        }
      }
      for (const [key, queue] of blockedXreadQueues) {
        const filtered = queue.filter((c) => c.connection !== connection);
        if (filtered.length !== queue.length) {
          blockedXreadQueues.set(key, filtered);
          if (filtered.length === 0) blockedXreadQueues.delete(key);
        }
      }
      if (connection.subscribedChannels) {
        for (const channel of connection.subscribedChannels) {
          const subs = channelSubscribers.get(channel);
          if (subs) {
            subs.delete(connection);
            if (subs.size === 0) channelSubscribers.delete(channel);
          }
        }
      }
    });
  };
}

module.exports = { createConnectionHandler };
