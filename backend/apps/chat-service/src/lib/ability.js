const { AbilityBuilder, Ability } = require('@casl/ability');
const { prisma } = require('./prisma');

async function buildAbilityForUser(user) {
  const userRoles = await prisma.userRole.findMany({
    where: { userId: user.userId },
    include: {
      role: {
        include: {
          rolePermissions: { include: { permission: true } }
        }
      }
    }
  });

  const permissions = userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission));
  const { can, build } = new AbilityBuilder(Ability);

  for (const p of permissions) {
    if (p.scope === 'own' && p.subject === 'Message') {
      can(p.action, p.subject, { userId: user.userId });
    } else if (p.scope === 'own' && p.subject === 'Voicemail') {
      can(p.action, p.subject, { fromUserId: user.userId });
    } else {
      can(p.action, p.subject);
    }
  }

  return build({
    detectSubjectType: (item) => item?.type ?? item?.subject ?? 'unknown'
  });
}

module.exports = { buildAbilityForUser };

