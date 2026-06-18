ALTER TYPE "UserNotificationType" ADD VALUE 'live_location_invite';

CREATE TYPE "LiveLocationShareStatus" AS ENUM ('pending', 'active');

CREATE TABLE "LiveLocationPresence" (
    "userId" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveLocationPresence_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "LiveLocationShare" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "inviterId" UUID NOT NULL,
    "inviteeId" UUID NOT NULL,
    "status" "LiveLocationShareStatus" NOT NULL DEFAULT 'pending',
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveLocationShare_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LiveLocationPresence_updatedAt_idx" ON "LiveLocationPresence"("updatedAt" DESC);
CREATE UNIQUE INDEX "LiveLocationShare_inviterId_inviteeId_key" ON "LiveLocationShare"("inviterId", "inviteeId");
CREATE INDEX "LiveLocationShare_inviteeId_status_updatedAt_idx" ON "LiveLocationShare"("inviteeId", "status", "updatedAt" DESC);
CREATE INDEX "LiveLocationShare_inviterId_status_updatedAt_idx" ON "LiveLocationShare"("inviterId", "status", "updatedAt" DESC);

ALTER TABLE "LiveLocationPresence"
ADD CONSTRAINT "LiveLocationPresence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveLocationShare"
ADD CONSTRAINT "LiveLocationShare_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveLocationShare"
ADD CONSTRAINT "LiveLocationShare_inviteeId_fkey" FOREIGN KEY ("inviteeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
