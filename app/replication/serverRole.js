// app/replication/serverRole.js
let _serverRole = "master";
function setServerRole(role) {
  _serverRole = role;
}

module.exports = {
  get serverRole() {
    return _serverRole;
  },
  setServerRole,
};
