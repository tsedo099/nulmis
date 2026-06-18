const { prisma } = require('./prisma');

async function writeAuditLog(entry) {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        subject: entry.subject,
        subjectId: entry.subjectId ?? null,
        metadata: entry.metadata ?? null
      }
    });
  } catch {
    // Non-fatal by design.
  }
}

module.exports = { writeAuditLog };

