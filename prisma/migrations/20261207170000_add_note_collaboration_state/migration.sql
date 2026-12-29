-- Track serialized initialization and snapshot provenance for each
-- Liveblocks collaboration room. Rows are created lazily per note.

CREATE TABLE "NoteCollaborationRoom" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "leaseToken" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "initializedAt" TIMESTAMP(3),
    "sourceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NoteCollaborationRoom_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NoteCollaborationRoom_noteId_key"
ON "NoteCollaborationRoom"("noteId");

CREATE INDEX "NoteCollaborationRoom_leaseExpiresAt_idx"
ON "NoteCollaborationRoom"("leaseExpiresAt");

ALTER TABLE "NoteCollaborationRoom"
ADD CONSTRAINT "NoteCollaborationRoom_noteId_fkey"
FOREIGN KEY ("noteId") REFERENCES "Note"("id")
ON DELETE CASCADE ON UPDATE CASCADE;