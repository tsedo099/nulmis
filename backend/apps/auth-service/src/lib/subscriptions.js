const { prisma } = require('./prisma');

async function ensureRole({ userId, roleName }) {
  const role = await prisma.role.upsert({
    where: { roleName },
    update: {},
    create: { roleName }
  });
  const existing = await prisma.userRole.findUnique({
    where: { userId_roleId: { userId, roleId: role.id } }
  });
  if (existing) return;
  await prisma.userRole.create({ data: { userId, roleId: role.id } });
}

async function revokeRole({ userId, roleName }) {
  const role = await prisma.role.findUnique({ where: { roleName } });
  if (!role) return;
  await prisma.userRole.deleteMany({ where: { userId, roleId: role.id } });
}

async function syncSubadminRoleForUser({ userId }) {
  const subscription = await prisma.subscription.findUnique({ where: { userId } });
  const isActive =
    subscription?.status === 'active' && (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now());

  if (isActive) {
    await ensureRole({ userId, roleName: 'subadmin' });
  } else {
    await revokeRole({ userId, roleName: 'subadmin' });
  }
}

module.exports = { syncSubadminRoleForUser };

