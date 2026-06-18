const { roomForUser } = require('./socketRooms');
const { scheduleWebPushForNotification } = require('./webPush');

const MAX_PER_USER = 280;
const DEFAULT_MESSAGE_THROTTLE_MS = 22_000;

function serializeUserNotification(row) {
  return {
    id: row.id,
    type: row.type,
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
    read: row.readAt != null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 */
async function trimNotificationsForUser(prisma, userId) {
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
    where: { id: { in: oldest.map((r) => r.id) } },
  });
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {import('socket.io').Server | null} io
 */
async function createAndEmitUserNotification(prisma, io, { userId, type, meta, sourceKey, throttleMs }) {
  if (throttleMs && sourceKey) {
    const since = new Date(Date.now() - throttleMs);
    const existing = await prisma.userNotification.findFirst({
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

  const row = await prisma.userNotification.create({
    data: {
      userId,
      type,
      meta: meta && typeof meta === 'object' ? meta : {},
      sourceKey: sourceKey || null,
    },
  });

  await trimNotificationsForUser(prisma, userId);

  if (io) {
    io.to(roomForUser(userId)).emit('notificationCreated', serializeUserNotification(row));
  }

  scheduleWebPushForNotification(prisma, userId, type, row.meta, row.id);

  return row;
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 */
async function getChannelDisplayLabel(prisma, channelId) {
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: {
      name: true,
      type: true,
      members: {
        select: {
          user: { select: { username: true, email: true } },
        },
      },
    },
  });
  if (!channel) return 'Chat';
  if (channel.name) return channel.name;
  if (channel.type === 'dm' && channel.members?.length) {
    const u = channel.members.map((m) => m.user?.username).find(Boolean);
    if (u) return u;
    const e = channel.members.map((m) => m.user?.email).find(Boolean);
    if (e) return e;
  }
  return 'Chat';
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {import('socket.io').Server | null} io
 */
async function notifyChannelMembersNewMessage(prisma, io, { channelId, authorUserId, content, author, messageId = null }) {
  const members = await prisma.channelMember.findMany({
    where: { channelId },
    select: { userId: true },
  });
  const channelLabel = await getChannelDisplayLabel(prisma, channelId);
  const authorName = author?.username || author?.email || 'Member';
  const preview = typeof content === 'string' ? content.slice(0, 200) : '';

  for (const m of members) {
    if (m.userId === authorUserId) continue;
    await createAndEmitUserNotification(prisma, io, {
      userId: m.userId,
      type: 'channel_message',
      meta: {
        channelId,
        channelLabel,
        preview,
        authorName,
        authorProfileImageUrl: author?.profileImageUrl || null,
        ...(messageId ? { messageId } : {}),
      },
      sourceKey: `channel_message:${channelId}`,
      throttleMs: DEFAULT_MESSAGE_THROTTLE_MS,
    });
  }
}

module.exports = {
  serializeUserNotification,
  createAndEmitUserNotification,
  notifyChannelMembersNewMessage,
  getChannelDisplayLabel,
};
