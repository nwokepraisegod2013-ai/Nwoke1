import { NextResponse } from "next/server";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import {
  buildPaginationMetadata,
  parsePaginationParams,
} from "@/lib/pagination";

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(req: Request, { params }: Context) {
  const user = await getAppUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const searchParams = new URL(req.url).searchParams;
  const pagination = parsePaginationParams(searchParams);
  const query = (searchParams.get("q") ?? "").trim().slice(0, 200);

  const noteWhere = {
    folderId: id,
    ownerId: user.id,
    isDeleted: false,
    isArchived: false,
    projectLinks: { none: {} },
    ...(query
      ? {
          OR: [
            { title: { contains: query, mode: "insensitive" as const } },
            { plainText: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const result = await prisma.$transaction(async (tx) => {
    const folder = await tx.folder.findFirst({
      where: {
        id,
        ownerId: user.id,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!folder) {
      return null;
    }

    const [totalItems, notes] = await Promise.all([
      tx.note.count({ where: noteWhere }),
      tx.note.findMany({
        where: noteWhere,
        select: {
          id: true,
          title: true,
          plainText: true,
          updatedAt: true,
        },
        orderBy: [
          { updatedAt: "desc" },
          { id: "desc" },
        ],
        skip: pagination.skip,
        take: pagination.take,
      }),
    ]);

    return {
      folder,
      notes,
      pagination: buildPaginationMetadata(
        pagination.page,
        pagination.pageSize,
        totalItems
      ),
    };
  });

  if (!result) {
    return NextResponse.json({ error: "Folder not found" }, { status: 404 });
  }

  return NextResponse.json(result);
}
