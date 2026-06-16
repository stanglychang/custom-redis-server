const path = require("path");

const config = {
  dir: process.cwd(),
  dbfilename: "dump.rdb",
  appendonly: "no",
  appenddirname: "appendonlydir",
  appendfilename: "appendonly.aof",
  appendfsync: "everysec",
};

function parseArgs() {
  const args = process.argv.slice(2);
  let port = 6379;
  let replicaof = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && i + 1 < args.length) {
      port = parseInt(args[i + 1], 10);
      if (isNaN(port) || port <= 0 || port > 65535) port = 6379;
      i++;
    } else if (args[i] === "--replicaof" && i + 1 < args.length) {
      replicaof = args[i + 1];
      i++;
    } else if (args[i] === "--dir" && i + 1 < args.length) {
      config.dir = args[i + 1];
      i++;
    } else if (args[i] === "--dbfilename" && i + 1 < args.length) {
      config.dbfilename = args[i + 1];
      i++;
    } else if (args[i] === "--appendonly" && i + 1 < args.length) {
      config.appendonly = args[i + 1];
      i++;
    } else if (args[i] === "--appenddirname" && i + 1 < args.length) {
      config.appenddirname = args[i + 1];
      i++;
    } else if (args[i] === "--appendfilename" && i + 1 < args.length) {
      config.appendfilename = args[i + 1];
      i++;
    } else if (args[i] === "--appendfsync" && i + 1 < args.length) {
      config.appendfsync = args[i + 1];
      i++;
    }
  }
  return { port, replicaof };
}

module.exports = { config, parseArgs };
