const { parseArgs } = require("./utils/config");
const { createServer } = require("./server/server");

const { port, replicaof } = parseArgs();
createServer(port, replicaof);
