-- Durable cleanup jobs for external Liveblocks rooms.
-- Intentionally has no foreign key to Note or NoteCollaborationRoom:
-- cleanup must survive permanent deletion of the associated note.

CREATE TYPE "LiveblocksCleanupStatus" AS ENUM (
    'PENDING',
    'PROCESSING',
    'COMPLETED'
);

CREATE TABLE "LiveblocksRoomCleanup" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "status" "LiveblocksCleanupStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "LiveblocksRoomCleanup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveblocksRoomCleanup_roomId_key"
ON "LiveblocksRoomCleanup"("roomId");

CREATE INDEX "LiveblocksRoomCleanup_status_availableAt_idx"
ON "LiveblocksRoomCleanup"("status", "availableAt");

CREATE INDEX "LiveblocksRoomCleanup_status_lockedAt_idx"
ON "LiveblocksRoomCleanup"("status", "lockedAt");