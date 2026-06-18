const { config } = require('../config');
const { prisma } = require('./prisma');

async function getAdminAccessByUserId(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      userRoles: {
        select: {
          role: {
            select: {
              roleName: true
            }
          }
        }
      }
    }
  });

  if (!user) return null;

  const roleNames = (user.userRoles ?? []).map((item) => item.role.roleName);
  const viaRole = roleNames.includes('admin');
  const viaEmail = Boolean(config.ADMIN_EMAIL) && user.email === config.ADMIN_EMAIL;

  return {
    user,
    roleNames,
    viaRole,
    viaEmail,
    isAdmin: viaRole || viaEmail
  };
}

async function hasAdminAccessConfigured() {
  if (config.ADMIN_EMAIL) return true;

  const adminRole = await prisma.role.findUnique({
    where: { roleName: 'admin' },
    select: { id: true }
  });

  return Boolean(adminRole);
}

function ensureAdminPermissions(permissions, adminAccess) {
  if (!adminAccess?.isAdmin) return permissions;

  const hasManageAll = permissions.some((permission) => permission.action === 'manage' && permission.subject === 'all');
  if (hasManageAll) return permissions;

  return [...permissions, { action: 'manage', subject: 'all', scope: 'any' }];
}

module.exports = {
  ensureAdminPermissions,
  getAdminAccessByUserId,
  hasAdminAccessConfigured
};
