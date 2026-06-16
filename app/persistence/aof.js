const fs = require("fs");
const path = require("path");
const RESPParser = require("../protocol/respParser");
const RESP = require("../protocol/respEncoder");
const { config } = require("../utils/config");

let aofFd = null;
let aofFilePath = null;
let executeCommandRef = null;

function setExecuteCommand(fn) {
  executeCommandRef = fn;
}

function replayAof(filePath) {
  if (!executeCommandRef)
    throw new Error("executeCommand not set for AOF replay");
  const parser = new RESPParser();
  const buffer = fs.readFileSync(filePath);
  parser.feed(buffer);
  let parsed;
  const dummyConn = {
    isReplay: true,
    subscribedMode: false,
    authenticated: true,
    username: "default",
    inMulti: false,
    queue: [],
    watchVersions: new Map(),
  };
  while ((parsed = parser.parse()) !== null) {
    executeCommandRef(parsed, dummyConn);
  }
}

function initAof() {
  if (config.appendonly !== "yes") return;

  const aofDir = path.join(config.dir, config.appenddirname);
  if (!fs.existsSync(aofDir)) {
    fs.mkdirSync(aofDir, { recursive: true });
  }

  const manifestPath = path.join(aofDir, `${config.appendfilename}.manifest`);

  if (fs.existsSync(manifestPath)) {
    const manifestContent = fs.readFileSync(manifestPath, "utf8").trim();
    const parts = manifestContent.split(" ");
    if (parts.length >= 2 && parts[0] === "file") {
      aofFilePath = path.join(aofDir, parts[1]);
    } else {
      aofFilePath = path.join(aofDir, `${config.appendfilename}.1.incr.aof`);
    }
  } else {
    const seq = 1;
    const aofFileName = `${config.appendfilename}.${seq}.incr.aof`;
    aofFilePath = path.join(aofDir, aofFileName);
    fs.writeFileSync(aofFilePath, "");
    const manifestContent = `file ${aofFileName} seq ${seq} type i\n`;
    fs.writeFileSync(manifestPath, manifestContent);
  }

  if (fs.existsSync(aofFilePath)) {
    const stats = fs.statSync(aofFilePath);
    if (stats.size > 0) {
      replayAof(aofFilePath);
    }
  }

  aofFd = fs.openSync(aofFilePath, "a");
}

function aofLog(args) {
  if (config.appendonly !== "yes" || !aofFd) return;
  const resp = RESP.array(args);
  fs.writeSync(aofFd, resp);
  if (config.appendfsync === "always") {
    fs.fsyncSync(aofFd);
  }
}

module.exports = { initAof, aofLog, setExecuteCommand };
