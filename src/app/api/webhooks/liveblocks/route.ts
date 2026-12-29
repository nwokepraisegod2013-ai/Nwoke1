import { NextResponse } from "next/server";
import { getSchema } from "@tiptap/core";
import {
  WebhookHandler,
  type WebhookEvent,
} from "@liveblocks/node";
import { withProsemirrorDocument } from "@liveblocks/node-prosemirror";
import { Prisma } from "@prisma/client";

import { getLiveblocksClient } from "@/lib/liveblocks";
import { getNoteEditorExtensions } from "@/lib/note-editor-extensions";
import { getNoteRoomId } from "@/lib/liveblocks-room";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROOM_PREFIX = "nwoke-note:";

type PersistResult =
  | "persisted"
  | "stale"
  | "missing_note"
  | "missing_room";

export async function POST(request: Request) {
  const webhookSecret = process.env.LIVEBLOCKS_WEBHOOK_SECRET;

  if (!webhookSecret || !webhookSecret.startsWith("whsec_")) {
    return NextResponse.json(
      { error: "Webhook verification is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();

  let event: WebhookEvent;

  try {
    const handler = new WebhookHandler(webhookSecret);

    event = handler.verifyRequest({
      headers: request.headers,
      rawBody,
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid webhook request." },
      { status: 400 }
    );
  }

  if (event.type !== "ydocUpdated") {
    return NextResponse.json({ received: true, ignored: true });
  }

  const { roomId, updatedAt } = event.data;

  if (
    typeof roomId !== "string" ||
    !roomId.startsWith(ROOM_PREFIX)
  ) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const noteId = roomId.slice(ROOM_PREFIX.length);

  if (!noteId || getNoteRoomId(noteId) !== roomId) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const eventUpdatedAt = new Date(updatedAt);

  if (Number.isNaN(eventUpdatedAt.getTime())) {
    return NextResponse.json(
      { error: "Invalid event timestamp." },
      { status: 400 }
    );
  }

  try {
    // Avoid a remote document request for notes whose collaboration
    // state has already been removed by permanent deletion.
    const roomRecord = await prisma.noteCollaborationRoom.findUnique({
      where: { noteId },
      select: { id: true },
    });

    if (!roomRecord) {
      return NextResponse.json({
        received: true,
        ignored: true,
      });
    }

    const liveblocks = getLiveblocksClient();

    if (!liveblocks) {
      return NextResponse.json(
        { error: "Liveblocks is not configured." },
        { status: 503 }
      );
    }

    const schema = getSchema(
      getNoteEditorExtensions({ collaboration: true })
    );

    // Read the latest Yjs document before acquiring database locks.
    const snapshot = await withProsemirrorDocument(
      {
        client: liveblocks,
        roomId,
        schema,
      },
      async (api) => ({
        content: api.toJSON(),
        plainText: api.getText(),
      })
    );

    const result = await prisma.$transaction(
      async (tx): Promise<PersistResult> => {
        // Maintain the Note -> NoteCollaborationRoom lock order.
        const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "Note"
          WHERE "id" = ${noteId}
          FOR UPDATE
        `;

        if (lockedNotes.length === 0) {
          return "missing_note";
        }

        const lockedRooms = await tx.$queryRaw<
          Array<{
            id: string;
            lastPersistedLiveblocksAt: Date | null;
          }>
        >`
          SELECT "id", "lastPersistedLiveblocksAt"
          FROM "NoteCollaborationRoom"
          WHERE "noteId" = ${noteId}
          FOR UPDATE
        `;

        const lockedRoom = lockedRooms[0];

        if (!lockedRoom) {
          return "missing_room";
        }

        const checkpoint = lockedRoom.lastPersistedLiveblocksAt;

        if (
          checkpoint &&
          checkpoint.getTime() >= eventUpdatedAt.getTime()
        ) {
          return "stale";
        }

        const checkpointUpdate =
          await tx.noteCollaborationRoom.updateMany({
            where: {
              id: lockedRoom.id,
              OR: [
                { lastPersistedLiveblocksAt: null },
                { lastPersistedLiveblocksAt: { lt: eventUpdatedAt } },
              ],
            },
            data: {
              lastPersistedLiveblocksAt: eventUpdatedAt,
            },
          });

        if (checkpointUpdate.count !== 1) {
          return "stale";
        }

        const noteUpdate = await tx.note.updateMany({
          where: { id: noteId },
          data: {
            content: snapshot.content as Prisma.InputJsonValue,
            plainText: snapshot.plainText,
          },
        });

        if (noteUpdate.count !== 1) {
          throw new Error("The note snapshot could not be persisted.");
        }

        return "persisted";
      },
      {
        maxWait: 5_000,
        timeout: 15_000,
      }
    );

    return NextResponse.json({
      received: true,
      persisted: result === "persisted",
      ignored: result !== "persisted",
    });
  } catch {
    // Return a retryable response without exposing internal errors.
    return NextResponse.json(
      { error: "Document persistence failed." },
      { status: 500 }
    );
  }
}
