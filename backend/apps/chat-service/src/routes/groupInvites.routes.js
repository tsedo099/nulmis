const { requireUserId } = require('../lib/auth');
const { errorBody } = require('../lib/errors');

/**
 * NOTE:
 * Frontend нь group invite API-ийг дуудагч боловч энэ репод group invite model/flow одоогоор байхгүй.
 * Иймээс 404 алдаа гарахаас сэргийлж stub endpoints нэмэв.
 */
async function registerGroupInvitesRoutes(app) {
  app.get('/group-invites', async (request, reply) => {
    await requireUserId(app, request);
    return reply.send({ invites: [] });
  });

  app.post('/group-invites/:inviteId/accept', async (request, reply) => {
    await requireUserId(app, request);
    return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Invite not found' }));
  });

  app.post('/group-invites/:inviteId/reject', async (request, reply) => {
    await requireUserId(app, request);
    return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Invite not found' }));
  });

  app.post('/group-invites/:inviteId/cancel', async (request, reply) => {
    await requireUserId(app, request);
    return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Invite not found' }));
  });
}

module.exports = { registerGroupInvitesRoutes };

