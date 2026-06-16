const RESP = require("../protocol/respEncoder");
const { config } = require("../utils/config");
const replication = require("../replication/replication");
const { aclUsers, sha256 } = require("../acl/acl");
const serverState = require("../replication/serverRole");
// ... use serverState.serverRole
const { store } = require("../store/store");

const handlers = {
  PING: (args, connection) => {
    if (connection.subscribedMode) return RESP.array(["pong", ""]);
    return args[1] ? RESP.bulkString(args[1]) : RESP.simpleString("PONG");
  },
  ECHO: (args, connection) => {
    if (args.length < 2)
      return RESP.error("wrong number of arguments for 'echo'");
    return RESP.bulkString(args[1]);
  },
  TYPE: (args, connection) => {
    if (args.length !== 2)
      return RESP.error("wrong number of arguments for 'type'");
    const entry = store.get(args[1]); // direct store access to avoid expiry check
    if (!entry) return RESP.simpleString("none");
    return RESP.simpleString(entry.type);
  },
  INFO: (args, connection) => {
    const section = args.length > 1 ? args[1].toLowerCase() : "default";
    if (section === "replication") {
      const role = serverState.serverRole === "master" ? "master" : "slave";
      let info = `# Replication\r\nrole:${role}\r\n`;
      if (role === "master") {
        info += `connected_slaves:${replication.replicas.length}\r\n`;
        info += `master_replid:${replication.replicationId}\r\n`;
        info += `master_repl_offset:${replication.masterOffset}\r\n`;
      }
      return RESP.bulkString(info);
    }
    return RESP.bulkString("");
  },
  CONFIG: (args, connection) => {
    if (args.length < 3)
      return RESP.error("wrong number of arguments for 'config'");
    if (args[1].toUpperCase() === "GET") {
      const param = args[2];
      if (param === "dir") return RESP.array(["dir", config.dir]);
      if (param === "dbfilename")
        return RESP.array(["dbfilename", config.dbfilename]);
      if (param === "appendonly")
        return RESP.array(["appendonly", config.appendonly]);
      if (param === "appenddirname")
        return RESP.array(["appenddirname", config.appenddirname]);
      if (param === "appendfilename")
        return RESP.array(["appendfilename", config.appendfilename]);
      if (param === "appendfsync")
        return RESP.array(["appendfsync", config.appendfsync]);
      return RESP.array([]);
    }
    return RESP.error("unsupported CONFIG subcommand");
  },
  KEYS: (args, connection) => {
    if (args.length !== 2)
      return RESP.error("wrong number of arguments for 'keys'");
    if (args[1] === "*") {
      const keys = [];
      for (const [key, entry] of store.entries()) {
        if (!entry.expiresAt || entry.expiresAt > Date.now()) keys.push(key);
      }
      return RESP.array(keys);
    }
    return RESP.array([]);
  },
  AUTH: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'auth'");
    const username = args[1];
    const password = args[2];
    const user = aclUsers.get(username);
    if (!user)
      return `-WRONGPASS invalid username-password pair or user is disabled.\r\n`;
    if (user.flags.has("nopass")) {
      connection.authenticated = true;
      connection.username = username;
      return RESP.simpleString("OK");
    }
    const hash = sha256(password);
    if (user.passwords.includes(hash)) {
      connection.authenticated = true;
      connection.username = username;
      return RESP.simpleString("OK");
    }
    return `-WRONGPASS invalid username-password pair or user is disabled.\r\n`;
  },
  ACL: (args, connection) => {
    if (args.length < 2)
      return RESP.error("wrong number of arguments for 'acl'");
    const sub = args[1].toUpperCase();
    if (sub === "WHOAMI") {
      return RESP.bulkString(connection.username || "default");
    }
    if (sub === "GETUSER") {
      if (args.length < 3)
        return RESP.error("wrong number of arguments for 'acl|getuser'");
      const username = args[2];
      const user = aclUsers.get(username);
      if (!user) return RESP.bulkString(null);
      return RESP.array([
        "flags",
        user.flags.size > 0 ? Array.from(user.flags) : [],
        "passwords",
        user.passwords,
      ]);
    }
    if (sub === "SETUSER") {
      if (args.length < 3)
        return RESP.error("wrong number of arguments for 'acl|setuser'");
      const username = args[2];
      if (!aclUsers.has(username)) {
        aclUsers.set(username, { flags: new Set(["nopass"]), passwords: [] });
      }
      const user = aclUsers.get(username);
      for (let i = 3; i < args.length; i++) {
        const rule = args[i];
        if (rule.startsWith(">")) {
          const password = rule.slice(1);
          const hash = sha256(password);
          if (!user.passwords.includes(hash)) user.passwords.push(hash);
          user.flags.delete("nopass");
        } else if (rule.startsWith("<")) {
          const password = rule.slice(1);
          const hash = sha256(password);
          const idx = user.passwords.indexOf(hash);
          if (idx !== -1) user.passwords.splice(idx, 1);
        } else if (rule === "nopass") {
          user.flags.add("nopass");
          user.passwords = [];
        } else if (rule === "on") {
          user.flags.add("on");
        } else if (rule === "off") {
          user.flags.add("off");
        }
      }
      return RESP.simpleString("OK");
    }
    return RESP.error(`unknown subcommand '${args[1]}' for 'acl'`);
  },
  WAIT: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'wait'");
    const numreplicas = parseInt(args[1], 10);
    const timeout = parseInt(args[2], 10);
    if (isNaN(numreplicas) || isNaN(timeout))
      return RESP.error("value is not an integer or out of range");
    if (numreplicas === 0 || replication.replicas.length === 0)
      return RESP.integer(replication.replicas.length);
    const getackCommand = "*3\r\n$8\r\nREPLCONF\r\n$6\r\nGETACK\r\n$1\r\n*\r\n";
    for (const replica of replication.replicas)
      replica.connection.write(getackCommand);
    const startTime = Date.now();
    const checkAcks = () => {
      const ackedCount = replication.replicas.filter(
        (r) => r.offset >= replication.masterOffset,
      ).length;
      if (ackedCount >= numreplicas || Date.now() - startTime >= timeout) {
        clearInterval(interval);
        connection.write(RESP.integer(ackedCount));
      }
    };
    const interval = setInterval(checkAcks, 10);
    return null;
  },
};

module.exports = handlers;
