const RESP = require("../protocol/respEncoder");

const channelSubscribers = new Map();

const handlers = {
  SUBSCRIBE: (args, connection) => {
    if (args.length < 2)
      return RESP.error("wrong number of arguments for 'subscribe'");
    if (!connection.subscribedChannels)
      connection.subscribedChannels = new Set();
    connection.subscribedMode = true;
    const responses = [];
    for (let i = 1; i < args.length; i++) {
      const channel = args[i];
      if (!connection.subscribedChannels.has(channel)) {
        connection.subscribedChannels.add(channel);
        if (!channelSubscribers.has(channel))
          channelSubscribers.set(channel, new Set());
        channelSubscribers.get(channel).add(connection);
      }
      responses.push(
        RESP.array(["subscribe", channel, connection.subscribedChannels.size]),
      );
    }
    return responses[0];
  },
  UNSUBSCRIBE: (args, connection) => {
    const channelsToUnsub =
      args.length > 1
        ? args.slice(1)
        : connection.subscribedChannels
          ? Array.from(connection.subscribedChannels)
          : [];
    const responses = [];
    for (const channel of channelsToUnsub) {
      if (
        connection.subscribedChannels &&
        connection.subscribedChannels.has(channel)
      ) {
        connection.subscribedChannels.delete(channel);
        const subs = channelSubscribers.get(channel);
        if (subs) {
          subs.delete(connection);
          if (subs.size === 0) channelSubscribers.delete(channel);
        }
      }
      const remaining = connection.subscribedChannels
        ? connection.subscribedChannels.size
        : 0;
      responses.push(RESP.array(["unsubscribe", channel, remaining]));
    }
    if (responses.length === 0)
      responses.push(RESP.array(["unsubscribe", "", 0]));
    if (
      connection.subscribedChannels &&
      connection.subscribedChannels.size === 0
    ) {
      connection.subscribedMode = false;
    }
    return responses[0];
  },
  PUBLISH: (args, connection) => {
    if (args.length !== 3)
      return RESP.error("wrong number of arguments for 'publish'");
    const channel = args[1];
    const message = args[2];
    const subscribers = channelSubscribers.get(channel);
    const count = subscribers ? subscribers.size : 0;
    if (subscribers) {
      const msgArray = RESP.array(["message", channel, message]);
      for (const client of subscribers) client.write(msgArray);
    }
    return RESP.integer(count);
  },
};

module.exports = { ...handlers, channelSubscribers };
