import { NextResponse } from "next/server";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { folderInput } from "@/lib/validation";

export async function GET() {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const noteWhere = {
    ownerId: user.id,
    isDeleted: false,
    isArchived: false,
    projectLinks: { none: {} },
  };

  const folders = await prisma.$transaction(async (tx) => {
    const records = await tx.folder.findMany({
      where: { ownerId: user.id },
      select: {
        id: true,
        name: true,
        _count: {
          select: {
            notes: {
              where: noteWhere,
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    if (records.length === 0) {
      return [];
    }

    const latestNotes = await tx.note.groupBy({
      by: ["folderId"],
      where: {
        ...noteWhere,
        folderId: { in: records.map((folder) => folder.id) },
      },
      _max: {
        updatedAt: true,
      },
    });

    const latestByFolder = new Map<string, Date>();

    for (const group of latestNotes) {
      if (group.folderId && group._max.updatedAt) {
        latestByFolder.set(group.folderId, group._max.updatedAt);
      }
    }

    return records.map((folder) => ({
      id: folder.id,
      name: folder.name,
      noteCount: folder._count.notes,
      latestUpdatedAt: latestByFolder.get(folder.id)?.toISOString() ?? null,
    }));
  });

  return NextResponse.json({ folders });
}

export async function POST(req: Request) {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = folderInput.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const folder = await prisma.folder.create({
      data: {
        name: parsed.data.name,
        ownerId: user.id,
      },
    });

    return NextResponse.json({ folder }, { status: 201 });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "You already have a folder with that name." },
        { status: 409 }
      );
    }

    throw error;
  }
}
