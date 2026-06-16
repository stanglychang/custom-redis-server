const net = require("net");
const RESP = require("../protocol/respEncoder");
const RESPParser = require("../protocol/respParser");
const { executeCommand } = require("../commands");

function startReplicaHandshake(masterHost, masterPort, replicaPort) {
  const masterConnection = net.createConnection(
    { host: masterHost, port: masterPort },
    () => {
      masterConnection.write("*1\r\n$4\r\nPING\r\n");
    },
  );
  let handshakeState = "PING";
  let buffer = Buffer.alloc(0);
  const handshakeListener = (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length > 0) {
      const crlfIndex = buffer.indexOf("\r\n");
      if (crlfIndex === -1) break;
      const line = buffer.slice(0, crlfIndex).toString();
      buffer = buffer.slice(crlfIndex + 2);
      if (handshakeState === "PING" && line === "+PONG") {
        masterConnection.write(
          `*3\r\n$8\r\nREPLCONF\r\n$14\r\nlistening-port\r\n$${replicaPort.toString().length}\r\n${replicaPort}\r\n`,
        );
        handshakeState = "REPLCONF_LISTENING";
      } else if (handshakeState === "REPLCONF_LISTENING" && line === "+OK") {
        masterConnection.write(
          "*3\r\n$8\r\nREPLCONF\r\n$4\r\ncapa\r\n$6\r\npsync2\r\n",
        );
        handshakeState = "REPLCONF_CAPA";
      } else if (handshakeState === "REPLCONF_CAPA" && line === "+OK") {
        masterConnection.write("*3\r\n$5\r\nPSYNC\r\n$1\r\n?\r\n$2\r\n-1\r\n");
        handshakeState = "PSYNC";
      } else if (handshakeState === "PSYNC" && line.startsWith("+FULLRESYNC")) {
        handshakeState = "WAITING_RDB";
      } else if (handshakeState === "WAITING_RDB" && line.startsWith("$")) {
        const rdbLength = parseInt(line.slice(1), 10);
        if (buffer.length >= rdbLength) {
          buffer = buffer.slice(rdbLength);
          masterConnection.removeListener("data", handshakeListener);
          masterConnection.handshakeComplete = true;
          masterConnection.isReplicaConnection = true;
          setupReplicaCommandHandler(masterConnection, buffer);
          return;
        } else break;
      }
    }
  };
  masterConnection.on("data", handshakeListener);
  masterConnection.on("error", (err) =>
    console.error("Master connection error:", err.message),
  );
}

function setupReplicaCommandHandler(connection, initialBuffer) {
  const parser = new RESPParser();
  connection.replOffset = 0;
  function processCommands() {
    let parsed;
    while ((parsed = parser.parse()) !== null) {
      const args = parsed;
      const cmdLength = Buffer.from(RESP.array(args)).length;
      if (
        args[0].toUpperCase() === "REPLCONF" &&
        args[1].toUpperCase() === "GETACK" &&
        args[2] === "*"
      ) {
        connection.write(
          RESP.array(["REPLCONF", "ACK", connection.replOffset.toString()]),
        );
        connection.replOffset += cmdLength;
      } else {
        connection.replOffset += cmdLength;
        executeCommand(args, connection);
      }
    }
  }
  if (initialBuffer && initialBuffer.length > 0) {
    parser.feed(initialBuffer);
    processCommands();
  }
  connection.on("data", (chunk) => {
    parser.feed(chunk);
    processCommands();
  });
}

module.exports = { startReplicaHandshake };
