const { prisma } = require('./prisma');

const MAX_PER_USER = 280;

async function trimNotificationsForUser(userId) {
  const count = await prisma.userNotification.count({ where: { userId } });
  if (count <= MAX_PER_USER) return;

  const removeCount = count - MAX_PER_USER;
  const oldest = await prisma.userNotification.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    take: removeCount,
    select: { id: true },
  });

  if (oldest.length === 0) return;

  await prisma.userNotification.deleteMany({
    where: { id: { in: oldest.map((row) => row.id) } },
  });
}

async function createUserNotification(arg1, arg2) {
  const options = arg2 ?? arg1;
  const client = arg2 ? arg1 : prisma;
  const { userId, type, meta, sourceKey, throttleMs = null } = options || {};

  if (!userId) return null;

  if (throttleMs && sourceKey) {
    const since = new Date(Date.now() - throttleMs);
    const existing = await client.userNotification.findFirst({
      where: {
        userId,
        type,
        sourceKey,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (existing) return null;
  }

  const row = await client.userNotification.create({
    data: {
      userId,
      type,
      meta: meta && typeof meta === 'object' ? meta : {},
      sourceKey: sourceKey || null,
    },
  });

  await trimNotificationsForUser(userId);
  return row;
}

module.exports = {
  createUserNotification,
};
