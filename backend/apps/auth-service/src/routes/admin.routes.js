const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { config } = require('../config');
const { verifyAccessToken } = require('../lib/jwt');
const { errorBody } = require('../lib/errors');
const routeSchemas = require('../lib/authRouteSchemas');
const { getAccessTokenFromRequest } = require('../lib/authCookies');
const { syncSubadminRoleForUser } = require('../lib/subscriptions');
const { createUserNotification } = require('../lib/userNotifications');
const { getAdminAccessByUserId, hasAdminAccessConfigured } = require('../lib/adminAccess');

const DAY_PARTS = [
  { label: '00-06', start: 0, end: 6 },
  { label: '06-12', start: 6, end: 12 },
  { label: '12-18', start: 12, end: 18 },
  { label: '18-24', start: 18, end: 24 }
];

async function requireAdmin(request) {
  const token = getAccessTokenFromRequest(request);
  if (!token) throw new Error('UNAUTHORIZED');

  let payload;
  try {
    payload = verifyAccessToken({ tokenSecret: config.JWT_ACCESS_SECRET, token });
  } catch {
    throw new Error('UNAUTHORIZED');
  }

  const adminAccess = await getAdminAccessByUserId(payload.sub);
  if (!adminAccess?.user) throw new Error('UNAUTHORIZED');
  if (adminAccess.isAdmin) return adminAccess.user;
  if (!(await hasAdminAccessConfigured())) throw new Error('ADMIN_NOT_CONFIGURED');
  throw new Error('FORBIDDEN');
}

function shortId(value) {
  if (!value) return 'System';
  const source = String(value);
  return source.length > 12 ? `${source.slice(0, 8)}...` : source;
}

function describeAction(action) {
  const value = String(action || '').toLowerCase();
  if (value.includes('login') || value.includes('register')) return 'Access';
  if (value.includes('reset') || value.includes('password')) return 'Security';
  if (value.includes('subscription') || value.includes('billing')) return 'Billing';
  if (value.includes('refresh')) return 'Session';
  return 'System';
}

function buildAuditWhere(query) {
  return {
    ...(query.action ? { action: query.action } : {}),
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    ...(query.subject ? { subject: query.subject } : {}),
    ...(query.subjectId ? { subjectId: query.subjectId } : {})
  };
}

function buildSubscriptionUserWhere(query) {
  const needle = query.q?.trim();
  return needle
    ? {
        OR: [
          { email: { contains: needle, mode: 'insensitive' } },
          { username: { contains: needle, mode: 'insensitive' } }
        ]
      }
    : {};
}

function buildDistribution(entries, limit = Infinity) {
  const rows = [...entries]
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));

  if (rows.length <= limit) return rows;

  const visible = rows.slice(0, limit - 1);
  const otherValue = rows.slice(limit - 1).reduce((sum, row) => sum + row.value, 0);
  return [...visible, { label: 'Other', value: otherValue }];
}

function buildHourlySeries(logs) {
  const slotCount = 12;
  const slotMs = 2 * 60 * 60 * 1000;
  const now = Date.now();
  const start = now - slotMs * (slotCount - 1);
  const counts = Array.from({ length: slotCount }, () => 0);

  for (const log of logs) {
    const ts = new Date(log?.createdAt).getTime();
    if (Number.isNaN(ts) || ts < start) continue;
    const index = Math.min(slotCount - 1, Math.floor((ts - start) / slotMs));
    if (index >= 0) counts[index] += 1;
  }

  return counts.map((value, index) => ({
    bucketStart: new Date(start + index * slotMs).toISOString(),
    value
  }));
}

function buildHeatmap(logs) {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  const days = Array.from({ length: 7 }, (_, reverseIndex) => {
    const date = new Date(dayStart);
    date.setDate(dayStart.getDate() - (6 - reverseIndex));
    return {
      key: date.toISOString().slice(0, 10),
      date: date.toISOString()
    };
  });

  const dayIndexMap = new Map(days.map((day, index) => [day.key, index]));
  const cells = Array.from({ length: DAY_PARTS.length }, () => Array.from({ length: days.length }, () => 0));

  for (const log of logs) {
    const date = new Date(log?.createdAt);
    if (Number.isNaN(date.getTime())) continue;
    const dayKey = new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString().slice(0, 10);
    const dayIndex = dayIndexMap.get(dayKey);
    if (dayIndex == null) continue;
    const hour = date.getHours();
    const partIndex = DAY_PARTS.findIndex((part) => hour >= part.start && hour < part.end);
    if (partIndex >= 0) cells[partIndex][dayIndex] += 1;
  }

  return {
    days,
    parts: DAY_PARTS.map((part) => part.label),
    cells,
    max: Math.max(...cells.flat(), 0)
  };
}

function buildAuditMetrics(logs, actorLabelMap) {
  const actionCounts = new Map();
  const subjectCounts = new Map();
  const actorCounts = new Map();
  const familyCounts = new Map();
  const uniqueActors = new Set();

  for (const log of logs) {
    const action = log?.action || 'Unknown';
    const subject = log?.subject || 'Unknown';
    const actorUserId = log?.actorUserId || null;
    const family = describeAction(action);
    const familyKey = family === 'Session' ? 'System' : family;

    actionCounts.set(action, (actionCounts.get(action) || 0) + 1);
    subjectCounts.set(subject, (subjectCounts.get(subject) || 0) + 1);
    familyCounts.set(familyKey, (familyCounts.get(familyKey) || 0) + 1);

    if (actorUserId) {
      uniqueActors.add(actorUserId);
    }

    const actorLabel = actorLabelMap.get(actorUserId) || shortId(actorUserId);
    actorCounts.set(actorLabel, (actorCounts.get(actorLabel) || 0) + 1);
  }

  const topActors = [...actorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], index) => ({
      label,
      value,
      rank: index + 1
    }));

  return {
    totalLogs: logs.length,
    uniqueActors: uniqueActors.size,
    actionTypes: actionCounts.size,
    securityEvents: familyCounts.get('Security') || 0,
    hourlySeries: buildHourlySeries(logs),
    topActions: buildDistribution(actionCounts.entries(), 6),
    subjectMix: buildDistribution(subjectCounts.entries(), 5),
    topActors,
    heatmap: buildHeatmap(logs),
    familyMix: buildDistribution(familyCounts.entries(), 6)
  };
}

function buildUserMetrics(users) {
  const adminUsers = users.filter((user) => (user?.roles || []).includes('admin')).length;
  const subadminUsers = users.filter((user) => !(user?.roles || []).includes('admin') && (user?.roles || []).includes('subadmin')).length;
  const activeSubs = users.filter((user) => user?.subscription?.status === 'active').length;
  const totalUsers = users.length;
  const memberUsers = Math.max(totalUsers - adminUsers - subadminUsers, 0);

  return {
    totalUsers,
    activeSubs,
    adminUsers,
    subadminUsers,
    memberUsers
  };
}

async function registerAdminRoutes(app) {
  const logsQuery = z.object({
    limit: z.coerce.number().min(1).max(100).default(50),
    cursor: z.string().optional(),
    action: z.string().min(1).max(128).optional(),
    actorUserId: z.string().uuid().optional(),
    subject: z.string().min(1).max(128).optional(),
    subjectId: z.string().min(1).max(256).optional()
  });

  const subscriptionUsersQuery = z.object({
    limit: z.coerce.number().min(1).max(100).default(25),
    page: z.coerce.number().min(1).default(1),
    q: z.string().min(1).max(128).optional()
  });

  const dashboardMetricsQuery = z.object({
    action: z.string().min(1).max(128).optional(),
    actorUserId: z.string().uuid().optional(),
    subject: z.string().min(1).max(128).optional(),
    subjectId: z.string().min(1).max(256).optional(),
    q: z.string().min(1).max(128).optional()
  });

  const subscriptionSetBody = z.object({
    userId: z.string().uuid(),
    status: z.enum(['active', 'inactive']),
    expiresAt: z.string().datetime().optional().nullable()
  });

  app.get('/admin/audit-logs', { schema: routeSchemas.adminAuditLogsGet }, async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const q = logsQuery.parse(request.query ?? {});
    const where = {
      ...(q.action ? { action: q.action } : {}),
      ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
      ...(q.subject ? { subject: q.subject } : {}),
      ...(q.subjectId ? { subjectId: q.subjectId } : {})
    };

    let cursorDate = null;
    if (q.cursor) {
      const parsed = new Date(q.cursor);
      if (Number.isNaN(parsed.getTime())) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_CURSOR', message: 'Invalid cursor' }));
      }
      cursorDate = parsed;
    }

    const rows = await prisma.auditLog.findMany({
      where: {
        ...where,
        ...(cursorDate ? { createdAt: { lt: cursorDate } } : {})
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit + 1,
      select: {
        id: true,
        actorUserId: true,
        action: true,
        subject: true,
        subjectId: true,
        metadata: true,
        createdAt: true
      }
    });

    const hasMore = rows.length > q.limit;
    const logs = hasMore ? rows.slice(0, q.limit) : rows;
    const nextCursor = hasMore ? logs[logs.length - 1].createdAt.toISOString() : null;
    return reply.send({ logs, nextCursor });
  });

  app.get('/admin/audit-logs/:id', async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const id = String(request.params?.id || '');
    if (!id) return reply.status(400).send(errorBody({ request, code: 'INVALID_ID', message: 'Invalid id' }));

    const row = await prisma.auditLog.findUnique({
      where: { id },
      select: {
        id: true,
        actorUserId: true,
        action: true,
        subject: true,
        subjectId: true,
        metadata: true,
        createdAt: true
      }
    });
    if (!row) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    }
    return reply.send({ log: row });
  });

  app.get('/admin/dashboard-metrics', async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const q = dashboardMetricsQuery.parse(request.query ?? {});
    const auditWhere = buildAuditWhere(q);
    const userWhere = buildSubscriptionUserWhere(q);

    const [auditLogs, matchingUsers] = await Promise.all([
      prisma.auditLog.findMany({
        where: auditWhere,
        select: {
          actorUserId: true,
          action: true,
          subject: true,
          createdAt: true
        }
      }),
      prisma.user.findMany({
        where: userWhere,
        select: {
          id: true,
          username: true,
          email: true,
          subscription: { select: { status: true } },
          userRoles: { include: { role: true } }
        }
      })
    ]);

    const actorIds = [...new Set(auditLogs.map((log) => log?.actorUserId).filter(Boolean))];
    const actorUsers =
      actorIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, username: true, email: true }
          })
        : [];

    const actorLabelMap = new Map(actorUsers.map((user) => [user.id, user.username || user.email || shortId(user.id)]));
    const users = matchingUsers.map((user) => ({
      id: user.id,
      roles: (user.userRoles ?? []).map((row) => row.role.roleName),
      subscription: user.subscription ? { status: user.subscription.status } : { status: 'inactive' }
    }));

    return reply.send({
      audit: buildAuditMetrics(auditLogs, actorLabelMap),
      users: buildUserMetrics(users)
    });
  });

  app.get('/admin/subscriptions/users', async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const q = subscriptionUsersQuery.parse(request.query ?? {});
    const where = buildSubscriptionUserWhere(q);

    const total = await prisma.user.count({ where });
    const skip = (q.page - 1) * q.limit;

    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: q.limit,
      select: {
        id: true,
        username: true,
        email: true,
        createdAt: true,
        subscription: { select: { status: true, expiresAt: true, updatedAt: true } },
        userRoles: { include: { role: true } }
      }
    });

    return reply.send({
      total,
      page: q.page,
      pageSize: q.limit,
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        createdAt: u.createdAt,
        roles: (u.userRoles ?? []).map((r) => r.role.roleName),
        subscription: u.subscription
          ? { status: u.subscription.status, expiresAt: u.subscription.expiresAt, updatedAt: u.subscription.updatedAt }
          : { status: 'inactive', expiresAt: null, updatedAt: null }
      }))
    });
  });

  app.post('/admin/subscriptions/set', async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const body = subscriptionSetBody.parse(request.body ?? {});
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_EXPIRES_AT', message: 'Invalid expiresAt' }));
    }

    const subscription = await prisma.subscription.upsert({
      where: { userId: body.userId },
      update: { status: body.status, expiresAt },
      create: { userId: body.userId, status: body.status, expiresAt }
    });

    await syncSubadminRoleForUser({ userId: body.userId });
    await createUserNotification({
      userId: body.userId,
      type: 'subscription_info',
      meta: {
        status: body.status,
        source: 'admin_set',
        planName: 'Subscription',
        title: body.status === 'active' ? 'Subscription active' : 'Subscription update',
        message:
          body.status === 'active'
            ? 'Your subscription was activated by an administrator.'
            : 'Your subscription was updated by an administrator.',
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      },
      sourceKey: `subscription_info:${body.userId}:${body.status}:admin_set`,
      throttleMs: 60 * 1000,
    }).catch(() => {});

    return reply.send({ ok: true, subscription });
  });

  app.post('/admin/password-reset-tokens/cleanup', { schema: routeSchemas.adminPasswordResetCleanupPost }, async (request, reply) => {
    try {
      await requireAdmin(request);
    } catch (err) {
      const code = String(err?.message);
      if (code === 'ADMIN_NOT_CONFIGURED') {
        return reply
          .status(503)
          .send(errorBody({ request, code: 'ADMIN_NOT_CONFIGURED', message: 'Admin is not configured (set ADMIN_EMAIL or create admin role)' }));
      }
      if (code === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const now = new Date();
    const result = await prisma.passwordResetToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: now } },
          { usedAt: { not: null } }
        ]
      }
    });

    return reply.send({ ok: true, deletedCount: result.count });
  });
}

module.exports = { registerAdminRoutes };

