function roomForChannel(channelId) {
  return `channel:${channelId}`;
}

function roomForUser(userId) {
  return `user:${userId}`;
}

module.exports = { roomForChannel, roomForUser };
