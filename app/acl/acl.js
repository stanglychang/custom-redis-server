const { sha256 } = require("../utils/hash");

const aclUsers = new Map();
aclUsers.set("default", {
  flags: new Set(["nopass"]),
  passwords: [],
});

module.exports = { aclUsers, sha256 };
