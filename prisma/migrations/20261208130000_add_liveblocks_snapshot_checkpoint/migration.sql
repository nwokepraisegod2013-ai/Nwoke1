-- Track the latest successfully persisted Liveblocks Yjs update event.
-- Nullable for existing collaboration rooms that have not persisted a snapshot.

ALTER TABLE "NoteCollaborationRoom"
ADD COLUMN "lastPersistedLiveblocksAt" TIMESTAMP(3);