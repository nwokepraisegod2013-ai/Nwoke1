import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { LiveblocksError } from "@liveblocks/node";

import { getLiveblocksClient } from "@/lib/liveblocks";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_SIZE = 5;
const LEASE_TIMEOUT_MINUTES = 10;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

type ClaimedCleanupJob = {
  id: string;
  roomId: string;
  attempts: number;
};

function isAuthorized(request: Request): boolean {
  const expectedSecret = process.env.LIVEBLOCKS_CLEANUP_SECRET;

  if (!expectedSecret || expectedSecret.length < 32) {
    return false;
  }

  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }

  const suppliedSecret = authorization.slice("Bearer ".length);

  if (!suppliedSecret || suppliedSecret.length !== expectedSecret.length) {
    return false;
  }

  const supplied = Buffer.from(suppliedSecret, "utf8");
  const expected = Buffer.from(expectedSecret, "utf8");

  return supplied.length === expected.length &&
    timingSafeEqual(supplied, expected);
}

function getSafeErrorMessage(error: unknown): string {
  if (error instanceof LiveblocksError) {
    return `Liveblocks deletion failed (HTTP ${error.status}).`;
  }

  return "Cleanup failed due to an unexpected internal or network error.";
}

function getRetryDelay(attempts: number): number {
  const exponent = Math.min(Math.max(attempts - 1, 0), 12);
  const delay = 30_000 * (2 ** exponent);

  return Math.min(delay, MAX_RETRY_DELAY_MS);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 },
    );
  }

  const liveblocks = getLiveblocksClient();

  if (!liveblocks) {
    return NextResponse.json(
      { error: "Liveblocks service is not configured." },
      { status: 503 },
    );
  }

  try {
    // Claim jobs atomically. The transaction completes before any
    // external Liveblocks request is made.
    const jobs = await prisma.$queryRaw<ClaimedCleanupJob[]>`
      WITH candidates AS (
        SELECT "id"
        FROM "LiveblocksRoomCleanup"
        WHERE
          (
            "status" = 'PENDING'
            AND "availableAt" <= NOW()
          )
          OR
          (
            "status" = 'PROCESSING'
            AND (
              "lockedAt" IS NULL
              OR "lockedAt" <= NOW() -
                (${LEASE_TIMEOUT_MINUTES} * INTERVAL '1 minute')
            )
          )
        ORDER BY "availableAt" ASC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${BATCH_SIZE}
      )
      UPDATE "LiveblocksRoomCleanup" AS cleanup
      SET
        "status" = 'PROCESSING',
        "attempts" = cleanup."attempts" + 1,
        "lockedAt" = NOW(),
        "updatedAt" = NOW()
      FROM candidates
      WHERE cleanup."id" = candidates."id"
      RETURNING
        cleanup."id",
        cleanup."roomId",
        cleanup."attempts"
    `;

    let completed = 0;
    let retried = 0;

    for (const job of jobs) {
      try {
        await liveblocks.deleteRoom(job.roomId);

        const result = await prisma.liveblocksRoomCleanup.updateMany({
          where: {
            id: job.id,
            status: "PROCESSING",
            attempts: job.attempts,
          },
          data: {
            status: "COMPLETED",
            lockedAt: null,
            lastError: null,
            completedAt: new Date(),
          },
        });

        if (result.count === 1) {
          completed += 1;
        }
      } catch (error) {
        // A missing external room means the desired state is already
        // achieved. This also makes crash-after-delete retries safe.
        if (
          error instanceof LiveblocksError &&
          error.status === 404
        ) {
          const result = await prisma.liveblocksRoomCleanup.updateMany({
            where: {
              id: job.id,
              status: "PROCESSING",
              attempts: job.attempts,
            },
            data: {
              status: "COMPLETED",
              lockedAt: null,
              lastError: null,
              completedAt: new Date(),
            },
          });

          if (result.count === 1) {
            completed += 1;
          }

          continue;
        }

        const retryDelay = getRetryDelay(job.attempts);

        const result = await prisma.liveblocksRoomCleanup.updateMany({
          where: {
            id: job.id,
            status: "PROCESSING",
            attempts: job.attempts,
          },
          data: {
            status: "PENDING",
            lockedAt: null,
            availableAt: new Date(Date.now() + retryDelay),
            lastError: getSafeErrorMessage(error),
          },
        });

        if (result.count === 1) {
          retried += 1;
        }
      }
    }

    return NextResponse.json({
      success: true,
      claimed: jobs.length,
      completed,
      retried,
    });
  } catch {
    // Claimed jobs are recoverable after their processing leases expire.
    return NextResponse.json(
      { error: "Cleanup processing failed. Unfinished jobs will be retried." },
      { status: 500 },
    );
  }
}


