const path = require('node:path');
const dotenv = require('dotenv');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

// Ensure backend/.env is applied (Prisma CLI loads .env next to schema by default,
// but our env file lives in backend/.env). Force-override to avoid Windows/system
// env shadowing (e.g. empty DATABASE_URL).
const envPath = path.resolve(__dirname, '../.env');
const dotenvResult = dotenv.config({ path: envPath });
if (dotenvResult.parsed) {
  for (const [key, value] of Object.entries(dotenvResult.parsed)) {
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

const prisma = new PrismaClient();

async function main() {
  const basePermissionsToEnsure = [
    { action: 'send', subject: 'Message', scope: 'own' },
    { action: 'create', subject: 'Message', scope: 'own' },
    { action: 'send', subject: 'Voicemail', scope: 'own' },
    { action: 'create', subject: 'Voicemail', scope: 'own' }
  ];
  const adminPermissionToEnsure = { action: 'manage', subject: 'all', scope: 'any' };

  const permissionRecords = [];
  for (const p of basePermissionsToEnsure) {
    const rec = await prisma.permission.upsert({
      where: { action_subject_scope: { action: p.action, subject: p.subject, scope: p.scope } },
      update: {},
      create: p
    });
    permissionRecords.push(rec);
  }
  const adminPermission = await prisma.permission.upsert({
    where: {
      action_subject_scope: {
        action: adminPermissionToEnsure.action,
        subject: adminPermissionToEnsure.subject,
        scope: adminPermissionToEnsure.scope
      }
    },
    update: {},
    create: adminPermissionToEnsure
  });

  const userRole = await prisma.role.upsert({
    where: { roleName: 'user' },
    update: {},
    create: { roleName: 'user' }
  });
  const testerRole = await prisma.role.upsert({
    where: { roleName: 'tester' },
    update: {},
    create: { roleName: 'tester' }
  });
  const adminRole = await prisma.role.upsert({
    where: { roleName: 'admin' },
    update: {},
    create: { roleName: 'admin' }
  });
  await prisma.role.upsert({
    where: { roleName: 'subadmin' },
    update: {},
    create: { roleName: 'subadmin' }
  });

  for (const perm of permissionRecords) {
    for (const roleId of [userRole.id, testerRole.id]) {
      const existing = await prisma.rolePermission.findUnique({
        where: { roleId_permissionId: { roleId, permissionId: perm.id } }
      });
      if (!existing) {
        await prisma.rolePermission.create({ data: { roleId, permissionId: perm.id } });
      }
    }
  }
  const adminRolePermission = await prisma.rolePermission.findUnique({
    where: {
      roleId_permissionId: {
        roleId: adminRole.id,
        permissionId: adminPermission.id
      }
    }
  });
  if (!adminRolePermission) {
    await prisma.rolePermission.create({
      data: {
        roleId: adminRole.id,
        permissionId: adminPermission.id
      }
    });
  }

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const adminUsername = process.env.ADMIN_USERNAME ?? 'admin';
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    let admin = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!admin) {
      admin = await prisma.user.create({
        data: { username: adminUsername, email: adminEmail, passwordHash }
      });
    }

    const existing = await prisma.userRole.findFirst({
      where: { userId: admin.id, roleId: userRole.id }
    });
    if (!existing) {
      await prisma.userRole.create({ data: { userId: admin.id, roleId: userRole.id } });
    }
    const existingAdminRole = await prisma.userRole.findFirst({
      where: { userId: admin.id, roleId: adminRole.id }
    });
    if (!existingAdminRole) {
      await prisma.userRole.create({ data: { userId: admin.id, roleId: adminRole.id } });
    }
  }

  // Test accounts for quick QA / demo flow.
  const testAccounts = [
    {
      username: process.env.TEST_USER1_USERNAME ?? 'tester_one',
      email: process.env.TEST_USER1_EMAIL ?? 'tester1@test.local',
      password: process.env.TEST_USER1_PASSWORD ?? 'Password123!'
    },
    {
      username: process.env.TEST_USER2_USERNAME ?? 'tester_two',
      email: process.env.TEST_USER2_EMAIL ?? 'tester2@test.local',
      password: process.env.TEST_USER2_PASSWORD ?? 'Password123!'
    }
  ];

  for (const t of testAccounts) {
    const passwordHash = await bcrypt.hash(t.password, 12);
    let user = await prisma.user.findUnique({ where: { email: t.email } });
    if (!user) {
      user = await prisma.user.create({
        data: { username: t.username, email: t.email, passwordHash }
      });
    }

    const roleLink = await prisma.userRole.findFirst({
      where: { userId: user.id, roleId: testerRole.id }
    });
    if (!roleLink) {
      await prisma.userRole.create({ data: { userId: user.id, roleId: testerRole.id } });
    }
  }

  const usersWithoutBaseRole = await prisma.user.findMany({
    where: {
      userRoles: {
        none: {
          roleId: userRole.id
        }
      }
    },
    select: { id: true }
  });

  for (const user of usersWithoutBaseRole) {
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: userRole.id
      }
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

