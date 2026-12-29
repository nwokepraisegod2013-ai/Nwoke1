import { NextResponse } from "next/server";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { getNoteRoomId } from "@/lib/liveblocks-room";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(_: Request, { params }: Context) {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const restored = await prisma.$transaction(async (tx) => {
    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${id}
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) {
      return false;
    }

    const existing = await tx.note.findFirst({
      where: {
        id,
        ownerId: user.id,
        isDeleted: true,
      },
      select: {
        id: true,
      },
    });

    if (!existing) {
      return false;
    }

    const result = await tx.note.updateMany({
      where: {
        id: existing.id,
        ownerId: user.id,
        isDeleted: true,
      },
      data: {
        isDeleted: false,
        deletedAt: null,
      },
    });

    if (result.count !== 1) {
      throw new Error("Note restore state changed while locked.");
    }

    await tx.activity.create({
      data: {
        userId: user.id,
        type: "NOTE_UPDATED",
        metadata: {
          noteId: id,
          action: "restored_from_trash",
        },
      },
    });

    return true;
  });

  if (!restored) {
    return NextResponse.json(
      { error: "Deleted note not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Context) {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const deleted = await prisma.$transaction(async (tx) => {
    // Lock the owned trashed note before inspecting its collaboration state.
    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${id}
        AND "ownerId" = ${user.id}
        AND "isDeleted" = true
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) {
      return false;
    }

    // Preserve the external room cleanup request before the Note cascade.
    const collaborationRoom = await tx.noteCollaborationRoom.findUnique({
      where: { noteId: id },
      select: { noteId: true },
    });

    if (collaborationRoom) {
      await tx.liveblocksRoomCleanup.createMany({
        data: [
          {
            roomId: getNoteRoomId(collaborationRoom.noteId),
          },
        ],
        skipDuplicates: true,
      });
    }

    const result = await tx.note.deleteMany({
      where: {
        id,
        ownerId: user.id,
        isDeleted: true,
      },
    });

    if (result.count !== 1) {
      throw new Error("Permanent trash deletion count changed while locked.");
    }

    await tx.activity.create({
      data: {
        userId: user.id,
        type: "NOTE_DELETED",
        metadata: {
          noteId: id,
          action: "permanently_deleted_from_trash",
        },
      },
    });

    return true;
  });

  if (!deleted) {
    return NextResponse.json(
      { error: "Deleted note not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}