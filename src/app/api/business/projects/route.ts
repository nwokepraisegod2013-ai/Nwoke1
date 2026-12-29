import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import {
  getBusinessWorkspaceAccessInTransaction,
  withBusinessWorkspaceLock,
} from "@/lib/business-access";

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  workspaceId: z.string().cuid(),
});

export async function GET(request: Request) {
  try {
    const user = await getAppUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const includeTasks = url.searchParams.get("includeTasks") === "true";
    const cursor = url.searchParams.get("cursor");
    const workspaceId = url.searchParams.get("workspaceId");
    if (workspaceId && !z.string().cuid().safeParse(workspaceId).success) {
      return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
    }
    if (cursor && !z.string().cuid().safeParse(cursor).success) {
      return NextResponse.json({ error: "Invalid project page cursor." }, { status: 400 });
    }
    const where = {
      workspace: {
        ...(workspaceId ? { id: workspaceId } : {}),
        OR: [
          { ownerId: user.id },
          { members: { some: { userId: user.id } } },
        ],
      },
    };

    if (cursor) {
      const cursorProject = await prisma.businessProject.findFirst({
        where: { id: cursor, workspace: where.workspace },
        select: { id: true },
      });
      if (!cursorProject) {
        return NextResponse.json({ error: "Project page cursor is unavailable." }, { status: 400 });
      }
    }

    if (!includeTasks) {
      const rows = await prisma.businessProject.findMany({
        where,
        select: { id: true, name: true, status: true, workspaceId: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: 51,
      });
      const hasMore = rows.length > 50;
      const projects = rows.slice(0, 50);
      return NextResponse.json({
        projects,
        pagination: {
          hasMore,
          nextCursor: hasMore ? projects[projects.length - 1]?.id ?? null : null,
        },
      });
    }

    const projectRows = await prisma.businessProject.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: 51,
      include: {
        workspace: { select: { id: true, name: true } },
        _count: { select: { tasks: true } },
        tasks: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
          include: {
            assignee: {
              select: { id: true, name: true, email: true, imageUrl: true },
            },
          },
        },
      },
    });

    const hasMoreProjects = projectRows.length > 50;
    const projects = projectRows.slice(0, 50);
    const projectIds = projects.map((project) => project.id);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [completedGroups, overdueGroups] = projectIds.length
      ? await Promise.all([
          prisma.businessTask.groupBy({
            by: ["projectId"],
            where: { projectId: { in: projectIds }, status: "DONE" },
            _count: { _all: true },
          }),
          prisma.businessTask.groupBy({
            by: ["projectId"],
            where: {
              projectId: { in: projectIds },
              status: { not: "DONE" },
              dueDate: { lt: today },
            },
            _count: { _all: true },
          }),
        ])
      : [[], []];
    const completedByProject = new Map(completedGroups.map((row) => [row.projectId, row._count._all]));
    const overdueByProject = new Map(overdueGroups.map((row) => [row.projectId, row._count._all]));

    return NextResponse.json({
      projects: projects.map(({ _count, ...project }) => ({
        ...project,
        taskCount: _count.tasks,
        completedTaskCount: completedByProject.get(project.id) ?? 0,
        overdueTaskCount: overdueByProject.get(project.id) ?? 0,
        hasMoreTasks: _count.tasks > project.tasks.length,
      })),
      pagination: {
        hasMore: hasMoreProjects,
        nextCursor: hasMoreProjects ? projects[projects.length - 1]?.id ?? null : null,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to retrieve projects." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAppUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid project name and workspace." },
        { status: 400 }
      );
    }

    const { name, workspaceId } = parsed.data;

    const result = await withBusinessWorkspaceLock(
      workspaceId,
      async (tx) => {
        const access = await getBusinessWorkspaceAccessInTransaction(
          tx,
          user.id,
          workspaceId
        );

        if (!access) {
          return { status: "not_found" as const };
        }

        if (!access.canManageProjects) {
          return { status: "forbidden" as const };
        }

        const project = await tx.businessProject.create({
          data: { name, workspaceId },
          include: { tasks: true },
        });

        return { status: "created" as const, project };
      }
    );

    if (!result.locked || result.value.status === "not_found") {
      return NextResponse.json(
        { error: "Workspace not found." },
        { status: 404 }
      );
    }

    if (result.value.status === "forbidden") {
      return NextResponse.json(
        {
          error:
            "You do not have permission to create projects in this workspace.",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { project: result.value.project },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to create project." },
      { status: 500 }
    );
  }
}
