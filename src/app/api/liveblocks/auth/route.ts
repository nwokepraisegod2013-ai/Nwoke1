import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getAppUser } from "@/lib/current-user";
import {
  getBusinessWorkspaceAccessInTransaction,
  lockBusinessWorkspace,
} from "@/lib/business-access";
import { buildProjectNoteAccess } from "@/lib/project-notes-access";
import { prisma } from "@/lib/prisma";
import { getLiveblocksClient } from "@/lib/liveblocks";
import {
  ensureNoteRoomInitialized,
  getNoteRoomId,
} from "@/lib/liveblocks-room";

export const runtime = "nodejs";

const TRANSACTION_OPTIONS = {
  maxWait: 5_000,
  timeout: 20_000,
};

const authInput = z.object({
  room: z.string().min(1).max(200),
  noteId: z.string().min(1).max(100),
  context: z.enum(["personal", "project", "share"]),
  projectId: z.string().min(1).max(100).optional(),
  shareToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.context === "project" && !value.projectId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["projectId"],
      message: "A project ID is required.",
    });
  }

  if (value.context !== "project" && value.projectId !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["projectId"],
      message: "Project ID is not valid for this context.",
    });
  }

  if (value.context === "share" && !value.shareToken) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["shareToken"],
      message: "A share token is required.",
    });
  }

  if (value.context !== "share" && value.shareToken !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["shareToken"],
      message: "Share token is not valid for this context.",
    });
  }
}).refine(
  (value) => value.room === getNoteRoomId(value.noteId),
  {
    message: "Room does not match the requested note.",
    path: ["room"],
  }
);

type AuthorizationResult =
  | {
      allowed: true;
      userId: string;
      canWrite: boolean;
      shareId?: string;
    }
  | { allowed: false };

const denied: AuthorizationResult = { allowed: false };

async function authorizePersonalNote(
  noteId: string
): Promise<AuthorizationResult> {
  const user = await getAppUser();

  if (!user) return denied;

  return prisma.$transaction(async (tx) => {
    // Personal note initialization follows the Note lock convention.
    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${noteId}
        AND "ownerId" = ${user.id}
        AND "isDeleted" = false
        AND NOT EXISTS (
          SELECT 1
          FROM "BusinessProjectNote"
          WHERE "BusinessProjectNote"."noteId" = "Note"."id"
        )
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) return denied;



    return {
      allowed: true as const,
      userId: user.id,
      canWrite: true,
    };
  }, TRANSACTION_OPTIONS);
}

async function authorizeProjectNote(
  noteId: string,
  projectId: string
): Promise<AuthorizationResult> {
  const user = await getAppUser();

  if (!user) return denied;

  const project = await prisma.businessProject.findUnique({
    where: { id: projectId },
    select: { workspaceId: true },
  });

  if (!project) return denied;

  return prisma.$transaction(async (tx) => {
    // Preserve the established workspace -> Note lock order.
    const workspaceLocked = await lockBusinessWorkspace(
      tx,
      project.workspaceId
    );

    if (!workspaceLocked) return denied;

    const currentProject = await tx.businessProject.findFirst({
      where: {
        id: projectId,
        workspaceId: project.workspaceId,
      },
      select: { id: true },
    });

    if (!currentProject) return denied;

    const workspaceAccess =
      await getBusinessWorkspaceAccessInTransaction(
        tx,
        user.id,
        project.workspaceId
      );

    const noteAccess = buildProjectNoteAccess(workspaceAccess);

    if (!noteAccess?.canView) return denied;

    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${noteId}
        AND "isDeleted" = false
        AND EXISTS (
          SELECT 1
          FROM "BusinessProjectNote"
          WHERE "BusinessProjectNote"."noteId" = "Note"."id"
            AND "BusinessProjectNote"."projectId" = ${projectId}
        )
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) return denied;



    return {
      allowed: true as const,
      userId: user.id,
      canWrite: noteAccess.canManage,
    };
  }, TRANSACTION_OPTIONS);
}

function getShareSession(
  request: Request,
  shareId: string
): { userId: string; setCookie?: string } {
  const secret = process.env.LIVEBLOCKS_SECRET_KEY;

  if (!secret || !secret.startsWith("sk_")) {
    throw new Error("Liveblocks signing secret is unavailable.");
  }

  const cookieName = `nwoke_share_${shareId}`;
  const cookiePrefix = `${cookieName}=`;
  const cookieHeader = request.headers.get("cookie") ?? "";

  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookiePrefix));

  const value = cookie?.slice(cookiePrefix.length);
  const separator = value?.lastIndexOf(".") ?? -1;

  if (value && separator > 0) {
    const sessionId = value.slice(0, separator);
    const signature = value.slice(separator + 1);

    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        sessionId
      ) &&
      /^[A-Za-z0-9_-]{40,50}$/.test(signature)
    ) {
      const expected = createHmac("sha256", secret)
        .update(`nwoke-share-session:v1:${shareId}:${sessionId}`)
        .digest();

      const supplied = Buffer.from(signature, "base64url");

      if (
        supplied.length === expected.length &&
        timingSafeEqual(supplied, expected)
      ) {
        return {
          userId: `share-${shareId}-${sessionId}`,
        };
      }
    }
  }

  const sessionId = randomUUID();

  const signature = createHmac("sha256", secret)
    .update(`nwoke-share-session:v1:${shareId}:${sessionId}`)
    .digest("base64url");

  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  return {
    userId: `share-${shareId}-${sessionId}`,
    setCookie:
      `${cookieName}=${sessionId}.${signature}` +
      `; Path=/api/liveblocks/auth` +
      `; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`,
  };
}
async function authorizeSharedNote(
  noteId: string,
  shareToken: string
): Promise<AuthorizationResult> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // Discover the share first. Locks always follow Note -> NoteShare.
    const candidate = await tx.noteShare.findUnique({
      where: { token: shareToken },
      select: {
        id: true,
        noteId: true,
      },
    });

    if (!candidate || candidate.noteId !== noteId) {
      return denied;
    }

    const lockedNotes = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Note"
      WHERE "id" = ${noteId}
        AND "isDeleted" = false
        AND NOT EXISTS (
          SELECT 1
          FROM "BusinessProjectNote"
          WHERE "BusinessProjectNote"."noteId" = "Note"."id"
        )
      FOR UPDATE
    `;

    if (lockedNotes.length === 0) return denied;

    const lockedShares = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "NoteShare"
      WHERE "id" = ${candidate.id}
        AND "noteId" = ${noteId}
      FOR UPDATE
    `;

    if (lockedShares.length === 0) return denied;

    const share = await tx.noteShare.findFirst({
      where: {
        id: candidate.id,
        token: shareToken,
        noteId,
        revokedAt: null,
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: now } },
        ],
        note: {
          isDeleted: false,
          projectLinks: { none: {} },
        },
      },
      select: {
        id: true,
        permission: true,
      },
    });

    if (!share) return denied;



    return {
      allowed: true as const,
      // The stable anonymous session identity is assigned after
      // authorization, using a signed HTTP-only cookie.
      userId: `share-${share.id}`,
      shareId: share.id,
      canWrite: share.permission === "EDIT",
    };
  }, TRANSACTION_OPTIONS);
}

async function authorizeRequest(
  noteId: string,
  context: "personal" | "project" | "share",
  projectId?: string,
  shareToken?: string
): Promise<AuthorizationResult> {
  if (context === "personal") {
    return authorizePersonalNote(noteId);
  }

  if (context === "project" && projectId) {
    return authorizeProjectNote(noteId, projectId);
  }

  if (context === "share" && shareToken) {
    return authorizeSharedNote(noteId, shareToken);
  }

  return denied;
}
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = authInput.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid collaboration authorization request." },
        { status: 400 }
      );
    }

    const { noteId, context, projectId, shareToken, room } = parsed.data;

    const liveblocks = getLiveblocksClient();

    if (!liveblocks) {
      return NextResponse.json(
        { error: "Collaboration service is not configured." },
        { status: 503 }
      );
    }

    let authorization = await authorizeRequest(
      noteId,
      context,
      projectId,
      shareToken
    );

    if (!authorization.allowed) {
      return NextResponse.json(
        { error: "Collaboration access denied." },
        { status: 403 }
      );
    }

    // This performs Liveblocks network operations only after the
    // authorization transaction has committed and released its locks.
    await ensureNoteRoomInitialized(noteId);

    // Recheck access after initialization so revoked permissions or
    // expired shares cannot receive a Liveblocks authorization token.
    authorization = await authorizeRequest(
      noteId,
      context,
      projectId,
      shareToken
    );

    if (!authorization.allowed) {
      return NextResponse.json(
        { error: "Collaboration access denied." },
        { status: 403 }
      );
    }

    let userId = authorization.userId;
    let shareSessionCookie: string | undefined;

    if (context === "share") {
      if (!authorization.shareId) {
        throw new Error("Shared collaboration session is missing its share ID.");
      }

      const shareSession = getShareSession(request, authorization.shareId);
      userId = shareSession.userId;
      shareSessionCookie = shareSession.setCookie;
    }

    const session = liveblocks.prepareSession(userId);

    session.allow(
      room,
      authorization.canWrite ? ["*:write"] : ["*:read"]
    );

    const response = await session.authorize();

    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });

    if (shareSessionCookie) {
      headers.set("Set-Cookie", shareSessionCookie);
    }

    return new NextResponse(response.body, {
      status: response.status,
      headers,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to authorize collaboration access." },
      { status: 500 }
    );
  }
}