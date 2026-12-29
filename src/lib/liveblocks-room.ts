import "server-only";

import { randomUUID } from "node:crypto";
import { getSchema } from "@tiptap/core";
import * as Y from "yjs";
import { prosemirrorToYXmlFragment } from "y-prosemirror";

import { getNoteEditorExtensions } from "@/lib/note-editor-extensions";
import { getLiveblocksClient } from "@/lib/liveblocks";
import { prisma } from "@/lib/prisma";

const REQUEST_TIMEOUT_MS = 10_000;
const LEASE_DURATION_MS = 90_000;
const MAX_WAIT_MS = 35_000;
const POLL_INTERVAL_MS = 500;

type LeaseResult =
  | { status: "initialized" }
  | { status: "acquired"; token: string }
  | { status: "busy" };

export function getNoteRoomId(noteId: string): string {
  return `nwoke-note:${noteId}`;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function acquireInitializationLease(
  noteId: string,
  token: string
): Promise<LeaseResult> {
  return prisma.$transaction(async (tx) => {
    // Use the same Note-first lock order as legacy note mutations.
    // This prevents initialization from reading content while a
    // pre-collaboration content update is still being committed.
    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${noteId}
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) {
      throw new Error("The note is no longer available.");
    }

    await tx.noteCollaborationRoom.upsert({
      where: { noteId },
      create: { noteId },
      update: {},
      select: { id: true },
    });

    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        leaseToken: string | null;
        leaseExpiresAt: Date | null;
        initializedAt: Date | null;
      }>
    >`
      SELECT
        "id",
        "leaseToken",
        "leaseExpiresAt",
        "initializedAt"
      FROM "NoteCollaborationRoom"
      WHERE "noteId" = ${noteId}
      FOR UPDATE
    `;

    const state = rows[0];

    if (!state) {
      throw new Error("Collaboration initialization state was not created.");
    }

    if (state.initializedAt) {
      return { status: "initialized" as const };
    }

    const now = new Date();

    if (
      state.leaseToken &&
      state.leaseExpiresAt &&
      state.leaseExpiresAt > now
    ) {
      return { status: "busy" as const };
    }

    await tx.noteCollaborationRoom.update({
      where: { id: state.id },
      data: {
        leaseToken: token,
        leaseExpiresAt: new Date(now.getTime() + LEASE_DURATION_MS),
      },
    });

    return { status: "acquired" as const, token };
  }, {
    maxWait: 5_000,
    timeout: 10_000,
  });
}

async function releaseInitializationLease(
  noteId: string,
  token: string
): Promise<void> {
  await prisma.noteCollaborationRoom.updateMany({
    where: {
      noteId,
      leaseToken: token,
    },
    data: {
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
}

async function completeInitializationLease(
  noteId: string,
  token: string,
  sourceUpdatedAt: Date
): Promise<void> {
  const result = await prisma.noteCollaborationRoom.updateMany({
    where: {
      noteId,
      leaseToken: token,
      initializedAt: null,
    },
    data: {
      initializedAt: new Date(),
      sourceUpdatedAt,
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });

  if (result.count !== 1) {
    throw new Error("Collaboration initialization lease was lost.");
  }
}

/**
 * Serializes first-time room initialization using a database lease.
 * All Liveblocks network calls happen outside Prisma transactions.
 */
export async function ensureNoteRoomInitialized(
  noteId: string
): Promise<void> {
  const liveblocks = getLiveblocksClient();

  if (!liveblocks) {
    throw new Error("Liveblocks is not configured.");
  }

  const roomId = getNoteRoomId(noteId);
  const startedAt = Date.now();

  while (Date.now() - startedAt < MAX_WAIT_MS) {
    const token = randomUUID();
    const lease = await acquireInitializationLease(noteId, token);

    if (lease.status === "initialized") {
      return;
    }

    if (lease.status === "busy") {
      await delay(POLL_INTERVAL_MS);
      continue;
    }

    try {
      const note = await prisma.note.findUnique({
        where: { id: noteId },
        select: {
          content: true,
          updatedAt: true,
          isDeleted: true,
        },
      });

      if (!note || note.isDeleted) {
        throw new Error("The note is no longer available.");
      }

      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

      await liveblocks.getOrCreateRoom(
        roomId,
        { defaultAccesses: ["*:read"] },
        { signal }
      );

      const binaryUpdate = await liveblocks.getYjsDocumentAsBinaryUpdate(
        roomId,
        {},
        { signal }
      );

      const ydoc = new Y.Doc();

      try {
        Y.applyUpdate(ydoc, new Uint8Array(binaryUpdate));

        const fragment = ydoc.getXmlFragment("default");
        const liveblocksConfig = ydoc.getMap("liveblocks_config");

        if (liveblocksConfig.get("hasContentSet") !== true) {
          if (fragment.length === 0) {
            const schema = getSchema(
              getNoteEditorExtensions({ collaboration: true })
            );

            const serializedContent = JSON.parse(
              JSON.stringify(note.content)
            );

            const document = schema.nodeFromJSON(serializedContent);

            if (document.type !== schema.topNodeType) {
              throw new Error(
                "Stored note content is not a valid Tiptap document."
              );
            }

            prosemirrorToYXmlFragment(document, fragment);
          }

          // If the fragment already contains content, preserve it.
          liveblocksConfig.set("hasContentSet", true);

          const seededUpdate = Y.encodeStateAsUpdate(ydoc);

          await liveblocks.sendYjsBinaryUpdate(
            roomId,
            seededUpdate,
            {},
            { signal }
          );
        }
      } finally {
        ydoc.destroy();
      }

      await completeInitializationLease(
        noteId,
        token,
        note.updatedAt
      );

      return;
    } catch (error) {
      try {
        await releaseInitializationLease(noteId, token);
      } catch {
        // The lease will expire automatically if cleanup also fails.
      }

      throw error;
    }
  }

  throw new Error("Collaboration room initialization is still in progress.");
}