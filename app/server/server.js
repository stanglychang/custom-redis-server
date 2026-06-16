const net = require("net");
const { createConnectionHandler } = require("./connectionHandler");
const { loadRdbFile } = require("../persistence/rdbLoader");
const { initAof, setExecuteCommand } = require("../persistence/aof");
const { setServerRole } = require("../replication/serverRole"); // ✅ correct import
const { executeCommand, handleCommand } = require("../commands");
const { startReplicaHandshake } = require("../replication/handshake");

function createServer(port, replicaof) {
  const serverRole = replicaof ? "slave" : "master";
  setServerRole(serverRole);
  setExecuteCommand(executeCommand);

  loadRdbFile();
  initAof();

  const server = net.createServer(createConnectionHandler());

  server.listen(port, "127.0.0.1", () => {
    console.log(`Redis server listening on 127.0.0.1:${port} (${serverRole})`);
    if (replicaof) {
      const [masterHost, masterPortStr] = replicaof.split(" ");
      const masterPort = parseInt(masterPortStr, 10);
      if (!isNaN(masterPort)) {
        startReplicaHandshake(masterHost, masterPort, port);
      } else {
        console.error("Invalid --replicaof format. Expected 'host port'");
      }
    }
  });
}

module.exports = { createServer };
