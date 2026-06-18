-- CreateEnum
CREATE TYPE "UserNotificationType" AS ENUM ('incoming_call', 'friend_request', 'new_dm', 'channel_message');

-- CreateTable
CREATE TABLE "UserNotification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "type" "UserNotificationType" NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "sourceKey" VARCHAR(160),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserNotification_userId_createdAt_idx" ON "UserNotification"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "UserNotification_userId_sourceKey_createdAt_idx" ON "UserNotification"("userId", "sourceKey", "createdAt");

-- AddForeignKey
ALTER TABLE "UserNotification" ADD CONSTRAINT "UserNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
