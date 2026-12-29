import { NextResponse } from "next/server";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { getNoteRoomId } from "@/lib/liveblocks-room";
import {
  buildPaginationMetadata,
  parsePaginationParams,
} from "@/lib/pagination";

export async function GET(request: Request) {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;
  const requested = parsePaginationParams(searchParams);

  const result = await prisma.$transaction(async (tx) => {
    const totalItems = await tx.note.count({
      where: {
        ownerId: user.id,
        isDeleted: true,
      },
    });

    const totalPages = Math.ceil(totalItems / requested.pageSize);
    const page = Math.min(requested.page, Math.max(1, totalPages));
    const skip = (page - 1) * requested.pageSize;

    const notes = await tx.note.findMany({
      where: {
        ownerId: user.id,
        isDeleted: true,
      },
      select: {
        id: true,
        title: true,
        plainText: true,
        updatedAt: true,
        createdAt: true,
        isFavorite: true,
        folder: {
          select: { name: true },
        },
      },
      orderBy: [
        { updatedAt: "desc" },
        { id: "desc" },
      ],
      skip,
      take: requested.pageSize,
    });

    return {
      notes,
      pagination: buildPaginationMetadata(
        page,
        requested.pageSize,
        totalItems
      ),
    };
  });

  return NextResponse.json(result);
}

export async function DELETE() {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const deletedCount = await prisma.$transaction(async (tx) => {
    // Lock trashed notes in a stable order before inspecting their rooms.
    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "ownerId" = ${user.id}
        AND "isDeleted" = true
      ORDER BY "id"
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) {
      return 0;
    }

    const noteIds = lockedNotes.map((note) => note.id);

    // Capture room IDs before deleting Notes and cascading their room records.
    const collaborationRooms = await tx.noteCollaborationRoom.findMany({
      where: {
        noteId: { in: noteIds },
      },
      select: {
        noteId: true,
      },
    });

    if (collaborationRooms.length > 0) {
      await tx.liveblocksRoomCleanup.createMany({
        data: collaborationRooms.map((room) => ({
          roomId: getNoteRoomId(room.noteId),
        })),
        skipDuplicates: true,
      });
    }

    const result = await tx.note.deleteMany({
      where: {
        id: { in: noteIds },
        ownerId: user.id,
        isDeleted: true,
      },
    });

    if (result.count !== lockedNotes.length) {
      throw new Error("Bulk trash deletion count changed while locked.");
    }

    await tx.activity.createMany({
      data: lockedNotes.map((note) => ({
        userId: user.id,
        type: "NOTE_DELETED",
        metadata: {
          noteId: note.id,
          action: "permanently_deleted_from_trash",
        },
      })),
    });

    return result.count;
  });

  return NextResponse.json({
    ok: true,
    deletedCount,
  });
}