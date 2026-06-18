const { registerChannelsRoutes } = require('./channels.routes');
const { registerMessagesRoutes } = require('./messages.routes');
const { registerCallsRoutes } = require('./calls.routes');
const { registerGroupInvitesRoutes } = require('./groupInvites.routes');
const { registerVoicemailRoutes } = require('./voicemail.routes');
const { registerPresenceRoutes } = require('./presence.routes');
const { registerFriendsRoutes } = require('./friends.routes');
const { registerLocationsRoutes } = require('./locations.routes');
const { registerUsersRoutes } = require('./users.routes');
const { registerAiRoutes } = require('./ai.routes');
const { registerNotificationsRoutes } = require('./notifications.routes');

async function registerChatRoutes(app, deps = {}) {
  await registerChannelsRoutes(app, deps);
  await registerMessagesRoutes(app, deps);
  await registerCallsRoutes(app);
  await registerGroupInvitesRoutes(app);
  await registerVoicemailRoutes(app, deps);
  await registerPresenceRoutes(app);
  await registerFriendsRoutes(app, deps);
  await registerLocationsRoutes(app, deps);
  await registerUsersRoutes(app);
  await registerAiRoutes(app);
  await registerNotificationsRoutes(app);
}

module.exports = { registerChatRoutes };
