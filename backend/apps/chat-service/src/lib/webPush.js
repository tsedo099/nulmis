const webpush = require('web-push');

let vapidReady = false;

function getPublicKey() {
  return (process.env.VAPID_PUBLIC_KEY || '').trim();
}

function getPrivateKey() {
  return (process.env.VAPID_PRIVATE_KEY || '').trim();
}

function getSubject() {
  const s = (process.env.VAPID_SUBJECT || '').trim();
  return s || 'mailto:web-push@localhost';
}

function isWebPushConfigured() {
  return Boolean(getPublicKey() && getPrivateKey());
}

function ensureVapid() {
  if (vapidReady || !isWebPushConfigured()) return false;
  webpush.setVapidDetails(getSubject(), getPublicKey(), getPrivateKey());
  vapidReady = true;
  return true;
}

function buildNotificationPayload(type, meta, notificationId) {
  const m = meta && typeof meta === 'object' ? meta : {};
  const baseData = { notificationId, type: String(type) };

  switch (type) {
    case 'incoming_call': {
      const mode = m.mode === 'audio' ? 'Audio' : 'Video';
      const room = m.roomName || '';
      const q = new URLSearchParams({
        mode: m.mode === 'audio' ? 'audio' : 'video',
        room,
        join: '1',
      });
      return {
        title: 'Incoming call',
        body: `${mode} · ${room}`.trim(),
        tag: `call-${room || 'invite'}`,
        data: { ...baseData, url: `/calls?${q.toString()}` },
      };
    }
    case 'friend_request':
      return {
        title: 'Friend request',
        body: m.fromUsername || m.fromEmail || 'New request',
        tag: m.friendshipId ? `friend-${m.friendshipId}` : 'friend',
        data: { ...baseData, url: '/friends' },
      };
    case 'group_request':
      return {
        title: 'Group chat request',
        body: [m.channelName || 'Group chat', m.addedByUsername ? `from ${m.addedByUsername}` : ''].filter(Boolean).join(' '),
        tag: m.channelId ? `group-${m.channelId}` : 'group',
        data: { ...baseData, url: '/chat' },
      };
    case 'crew_info':
      return {
        title: m.title || 'Crew update',
        body: m.message || 'Your Crew+ activity changed.',
        tag: m.friendshipId ? `crew-${m.friendshipId}` : 'crew',
        data: { ...baseData, url: '/friends' },
      };
    case 'new_dm':
      return {
        title: 'New chat',
        body: m.peerUsername || 'Channel',
        tag: m.channelId ? `dm-${m.channelId}` : 'dm',
        data: { ...baseData, url: '/chat' },
      };
    case 'channel_message':
      return {
        title: m.channelLabel || 'Message',
        body: [m.authorName, m.preview].filter(Boolean).join(': ').slice(0, 200) || 'New message',
        tag: m.channelId ? `msg-${m.channelId}` : 'msg',
        data: { ...baseData, url: '/chat' },
      };
    case 'live_location_invite': {
      const shareId = typeof m.shareId === 'string' ? m.shareId : '';
      const qs = new URLSearchParams();
      if (shareId) qs.set('invite', shareId);
      qs.set('promptShare', '1');
      return {
        title: 'Live location invite',
        body: `${m.inviterName || 'A friend'} invited you to share your live location`,
        tag: shareId ? `live-location-${shareId}` : 'live-location',
        data: { ...baseData, url: `/map?${qs.toString()}` },
      };
    }
    case 'subscription_info':
      return {
        title: m.title || 'Nitro update',
        body:
          m.message ||
          (m.status === 'active' ? 'Your Nitro subscription is active.' : 'Your Nitro subscription is inactive.'),
        tag: `subscription-${m.status || 'info'}`,
        data: { ...baseData, url: '/subscribe' },
      };
    default:
      return {
        title: 'Notification',
        body: '',
        tag: 'nulmis',
        data: { ...baseData, url: '/chat' },
      };
  }
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 */
async function sendWebPushForNotification(prisma, userId, type, meta, notificationId) {
  if (!ensureVapid()) return;

  const subs = await prisma.pushSubscription.findMany({
    where: { userId },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  if (subs.length === 0) return;

  const { title, body, tag, data } = buildNotificationPayload(type, meta, notificationId);
  const payload = JSON.stringify({ title, body, tag, data });

  const subscription = (s) => ({
    endpoint: s.endpoint,
    keys: { p256dh: s.p256dh, auth: s.auth },
  });

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(subscription(s), payload, {
          TTL: 60 * 60 * 12,
          urgency: 'normal',
        });
      } catch (err) {
        const code = err?.statusCode;
        if (code === 404 || code === 410) {
          await prisma.pushSubscription.deleteMany({ where: { id: s.id } }).catch(() => {});
        }
      }
    }),
  );
}

function scheduleWebPushForNotification(prisma, userId, type, meta, notificationId) {
  if (!isWebPushConfigured()) return;
  setImmediate(() => {
    sendWebPushForNotification(prisma, userId, type, meta, notificationId).catch(() => {});
  });
}

module.exports = {
  getWebPushPublicKey: getPublicKey,
  isWebPushConfigured,
  scheduleWebPushForNotification,
};
